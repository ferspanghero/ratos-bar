/** Signed-in routes: profile, SDK token, search, queue add, leaderboard, and the room socket. */

import { Hono } from 'hono';
import { apiError, readJson, spotifyFailure } from '@api/http';
import { isSameOrigin, requireOrigin, requireUser } from '@api/middleware';
import { playsRepo } from '@api/repos/plays';
import { roomStub } from '@api/room/stub';
import { getAccessToken } from '@api/services/tokens';
import type { AppDeps } from '@api/app';
import type { AppEnv, Bindings } from '@api/types';

const QUERY_MIN = 2;
const QUERY_MAX = 100;
const TRACK_ID = /^[A-Za-z0-9]{1,64}$/;

/** Routes for signed-in users (mounted under `/api`); every route requires a session. */
export function roomRoutes(deps: AppDeps): Hono<AppEnv> {
    const routes = new Hono<AppEnv>();
    const accessToken = (env: Bindings, userId: number) =>
        getAccessToken({ db: env.DB, encKey: env.TOKEN_ENC_KEY, spotify: deps.spotify(env), userId, now: deps.now() });

    routes.use('*', requireUser(deps.now));

    routes.get('/me', (c) => {
        const { id, displayName, avatarUrl } = c.var.user;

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

        try {
            const { accessToken: token } = await accessToken(c.env, c.var.user.id);
            track = await deps.spotify(c.env).getTrack(token, trackId);
        } catch (error) {
            return spotifyFailure(c, error);
        }

        if (!track) {
            return apiError(c, 404, 'NOT_FOUND', 'no such Spotify track');
        }

        // Metadata (notably duration, which times the room) comes from Spotify, never the client.
        return roomStub(c.env).fetch('https://room/queue', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ userId: c.var.user.id, track }),
        });
    });

    routes.get('/leaderboard', async (c) => c.json({ rows: await playsRepo.leaderboard(c.env.DB) }));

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
        const { avatarUrl } = c.var.user;

        if (avatarUrl?.startsWith('https://')) {
            headers.set('x-room-user-avatar', encodeURIComponent(avatarUrl));
        }

        return roomStub(c.env).fetch('https://room/ws', { headers });
    });

    return routes;
}
