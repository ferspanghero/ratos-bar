/** Signed-in routes: profile, SDK token, search, queue add, starred, recent, history, leaderboard, and the room socket. */

import { safeAvatarUrl } from '@api/avatar';
import { Hono } from 'hono';
import { apiError, readJson, spotifyFailure } from '@api/http';
import { log } from '@api/log';
import { isSameOrigin, requireOrigin, requireUser } from '@api/middleware';
import { playsRepo } from '@api/repos/plays';
import { starredRepo } from '@api/repos/starred';
import { roomStub } from '@api/room/stub';
import { SpotifyError } from '@api/spotify/provider';
import { appendToPlaylist, removeFromPlaylist } from '@api/services/playlists';
import { AuthRequiredError, getAccessToken } from '@api/services/tokens';
import type { AppDeps } from '@api/app';
import type { AppEnv, Bindings } from '@api/types';

const QUERY_MIN = 2;
const QUERY_MAX = 100;
/** Plays the history list returns. */
const HISTORY_LIMIT = 50;
const TRACK_ID = /^[A-Za-z0-9]{1,64}$/;

/** Routes for signed-in users (mounted under `/api`); every route requires a session. */
export function roomRoutes(deps: AppDeps): Hono<AppEnv> {
    const routes = new Hono<AppEnv>();
    const accessToken = (env: Bindings, userId: number) =>
        getAccessToken({ db: env.DB, encKey: env.TOKEN_ENC_KEY, spotify: deps.spotify(env), userId, now: deps.now() });

    routes.use('*', requireUser(deps.now));

    routes.get('/me', (c) => {
        const { id, displayName } = c.var.user;
        const avatarUrl = safeAvatarUrl(c.var.user.avatarUrl);

        return c.json({
            id,
            displayName,
            ...(avatarUrl && { avatarUrl }),
            ...(c.env.DEPLOYMENT_STAGE === 'TEST' && { testStage: true }),
        });
    });

    routes.get('/spotify/token', async (c) => {
        try {
            const token = await accessToken(c.env, c.var.user.id);
            c.header('cache-control', 'no-store');

            return c.json(token);
        } catch (error) {
            return spotifyFailure(c, error);
        }
    });

    routes.get('/search', async (c) => {
        const q = (c.req.query('q') ?? '').trim();

        if (q.length < QUERY_MIN || q.length > QUERY_MAX) {
            return apiError(c, 400, 'VALIDATION', `query must be ${QUERY_MIN} to ${QUERY_MAX} characters`);
        }

        try {
            const { accessToken: token } = await accessToken(c.env, c.var.user.id);

            return c.json({ tracks: await deps.spotify(c.env).searchTracks(token, q) });
        } catch (error) {
            return spotifyFailure(c, error);
        }
    });

    routes.post('/queue', requireOrigin, async (c) => {
        const trackId = (await readJson(c))?.trackId;

        if (typeof trackId !== 'string' || !TRACK_ID.test(trackId)) {
            return apiError(c, 400, 'VALIDATION', 'trackId must be a Spotify track id');
        }

        let track;
        let token: string;

        try {
            ({ accessToken: token } = await accessToken(c.env, c.var.user.id));
            track = await deps.spotify(c.env).getTrack(token, trackId);
        } catch (error) {
            return spotifyFailure(c, error);
        }

        if (!track) {
            return apiError(c, 404, 'NOT_FOUND', 'no such Spotify track');
        }

        // Metadata (notably duration, which times the room) comes from Spotify, never the client.
        const res = await roomStub(c.env).fetch('https://room/queue', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ userId: c.var.user.id, track }),
        });

        if (res.ok) {
            // The user's "Ratos Bar Queue" playlist is a courtesy copy: it runs after the response
            // where the runtime allows, and nothing it throws may fail the add.
            const sync = appendToPlaylist(
                c.env.DB,
                deps.spotify(c.env),
                token,
                c.var.user.id,
                'queue',
                track.uri,
            ).catch((error: unknown) => log.warn('queue playlist sync crashed', { err: (error as Error).message }));

            try {
                c.executionCtx.waitUntil(sync);
            } catch {
                await sync;
            }
        }

        return res;
    });

    routes.get('/starred', async (c) => c.json({ tracks: await starredRepo.list(c.env.DB, c.var.user.id) }));

    routes.put('/starred/:trackId', requireOrigin, async (c) => {
        const trackId = c.req.param('trackId');

        if (!TRACK_ID.test(trackId)) {
            return apiError(c, 400, 'VALIDATION', 'trackId must be a Spotify track id');
        }

        try {
            const { accessToken: token } = await accessToken(c.env, c.var.user.id);
            const spotify = deps.spotify(c.env);
            const track = await spotify.getTrack(token, trackId);

            if (!track) {
                return apiError(c, 404, 'NOT_FOUND', 'no such Spotify track');
            }

            if (await starredRepo.add(c.env.DB, c.var.user.id, track, deps.now())) {
                // The star is already saved: the Favorites playlist is a courtesy copy.
                await appendToPlaylist(c.env.DB, spotify, token, c.var.user.id, 'favorites', track.uri).catch(
                    (error: unknown) => log.warn('favorites playlist sync crashed', { err: (error as Error).message }),
                );
            }

            return c.json({ track });
        } catch (error) {
            return spotifyFailure(c, error);
        }
    });

    routes.delete('/starred/:trackId', requireOrigin, async (c) => {
        const trackId = c.req.param('trackId');

        if (!TRACK_ID.test(trackId)) {
            return apiError(c, 400, 'VALIDATION', 'trackId must be a Spotify track id');
        }

        if (await starredRepo.remove(c.env.DB, c.var.user.id, trackId)) {
            // Unstarring is local and always succeeds; the Favorites playlist is tidied best-effort.
            try {
                const { accessToken: token } = await accessToken(c.env, c.var.user.id);
                await removeFromPlaylist(
                    c.env.DB,
                    deps.spotify(c.env),
                    token,
                    c.var.user.id,
                    'favorites',
                    `spotify:track:${trackId}`,
                );
            } catch (error) {
                if (!(error instanceof AuthRequiredError || error instanceof SpotifyError)) {
                    throw error;
                }

                log.warn('favorites playlist not updated', { path: c.req.path });
            }
        }

        return c.body(null, 204);
    });

    routes.get('/recent', async (c) => {
        try {
            const { accessToken: token } = await accessToken(c.env, c.var.user.id);

            return c.json({ tracks: await deps.spotify(c.env).recentlyPlayed(token) });
        } catch (error) {
            return spotifyFailure(c, error);
        }
    });

    routes.get('/leaderboard', async (c) => c.json({ rows: await playsRepo.leaderboard(c.env.DB) }));

    routes.get('/history', async (c) => c.json({ rows: await playsRepo.recent(c.env.DB, HISTORY_LIMIT) }));

    routes.get('/room/ws', (c) => {
        if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') {
            return apiError(c, 426, 'VALIDATION', 'expected a WebSocket upgrade');
        }

        if (!isSameOrigin(c)) {
            return apiError(c, 403, 'FORBIDDEN', 'cross-origin request rejected');
        }

        // The room trusts these headers: only this Worker can reach it, after verifying the session.
        const headers = new Headers(c.req.raw.headers);
        headers.delete('cookie');
        headers.delete('x-room-user-avatar');
        headers.set('x-room-user-id', String(c.var.user.id));
        headers.set('x-room-user-name', encodeURIComponent(c.var.user.displayName));

        // Members' browsers load this image, so only an https URL is passed along.
        const avatarUrl = safeAvatarUrl(c.var.user.avatarUrl);

        if (avatarUrl) {
            headers.set('x-room-user-avatar', encodeURIComponent(avatarUrl));
        }

        return roomStub(c.env).fetch('https://room/ws', { headers });
    });

    return routes;
}
