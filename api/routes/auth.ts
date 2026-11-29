/** Sign-in routes: Spotify OAuth (Authorization Code with PKCE), logout, and the TEST-stage login. */

import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createPkcePair, randomToken, signToken, verifyToken } from '@api/crypto';
import { apiError, readJson } from '@api/http';
import { log } from '@api/log';
import { isTestStage, requireOrigin } from '@api/middleware';
import { usersRepo } from '@api/repos/users';
import { roomStub } from '@api/room/stub';
import { saveGrant } from '@api/services/tokens';
import { SESSION_COOKIE, readSession, startSession } from '@api/session';
import { createFakeSpotify, fakeAccessToken } from '@api/spotify/fake';
import type { AppDeps } from '@api/app';
import type { AppEnv } from '@api/types';

const OAUTH_COOKIE = 'rb_oauth';
const OAUTH_PATH = '/api/auth';
const OAUTH_TTL_MS = 10 * 60_000;
const SCOPES = [
    'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state',
    // Ratos Bar Queue and Favorites playlists, and the Recent tab.
    'playlist-modify-private user-read-recently-played',
].join(' ');
const TEST_NAME_MAX = 40;

type OauthState = { state: string; verifier: string };

function isOauthState(value: unknown): value is OauthState {
    const v = value as (Partial<OauthState> & { typ?: unknown }) | undefined;

    return v?.typ === 'oauth' && typeof v.state === 'string' && typeof v.verifier === 'string';
}

/** Routes for signing in and out (mounted under `/api`). */
export function authRoutes(deps: AppDeps): Hono<AppEnv> {
    const routes = new Hono<AppEnv>();

    routes.get('/auth/login', async (c) => {
        const { verifier, challenge } = await createPkcePair();
        const state = randomToken();
        const cookie = await signToken(
            { typ: 'oauth', state, verifier, exp: deps.now() + OAUTH_TTL_MS },
            c.env.SESSION_SECRET,
        );
        setCookie(c, OAUTH_COOKIE, cookie, {
            httpOnly: true,
            secure: true,
            sameSite: 'Lax',
            path: OAUTH_PATH,
            maxAge: OAUTH_TTL_MS / 1000,
        });
        const params = new URLSearchParams({
            client_id: c.env.SPOTIFY_CLIENT_ID,
            response_type: 'code',
            redirect_uri: c.env.SPOTIFY_REDIRECT_URI,
            scope: SCOPES,
            state,
            code_challenge_method: 'S256',
            code_challenge: challenge,
        });

        return c.redirect(`https://accounts.spotify.com/authorize?${params}`);
    });

    routes.get('/auth/callback', async (c) => {
        if (c.req.query('error')) {
            return c.redirect('/?auth=denied');
        }

        const code = c.req.query('code');
        const state = c.req.query('state');
        const cookie = getCookie(c, OAUTH_COOKIE);
        deleteCookie(c, OAUTH_COOKIE, { path: OAUTH_PATH, secure: true });
        const saved = cookie ? await verifyToken(cookie, c.env.SESSION_SECRET, deps.now()) : undefined;

        if (!code || !state || !isOauthState(saved) || saved.state !== state) {
            return c.redirect('/?auth=failed');
        }

        try {
            const spotify = deps.spotify(c.env);
            const grant = await spotify.exchangeCode(code, saved.verifier);
            const profile = await spotify.getMe(grant.accessToken);
            const user = await usersRepo.upsertBySpotifyId(c.env.DB, profile, deps.now());
            await saveGrant(c.env.DB, c.env.TOKEN_ENC_KEY, user.id, grant, deps.now());
            await startSession(c, user, deps.now());
            log.info('signed in', { userId: user.id });
        } catch (error) {
            log.warn('sign-in failed', { err: (error as Error).message });

            return c.redirect('/?auth=failed');
        }

        return c.redirect('/');
    });

    // Logging out revokes every session the user holds and drops their open sockets.
    routes.post('/auth/logout', requireOrigin, async (c) => {
        const session = await readSession(c, deps.now());
        const user = session ? await usersRepo.findById(c.env.DB, session.uid) : undefined;

        if (user && user.sessionVersion === session?.sv) {
            await usersRepo.bumpSessionVersion(c.env.DB, user.id);
            await roomStub(c.env).fetch('https://room/kick', {
                method: 'POST',
                body: JSON.stringify({ userId: user.id }),
            });
        }

        deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });

        return c.body(null, 204);
    });

    // TEST stage only: signs in a fake Spotify identity so E2E specs skip the real OAuth dance.
    routes.post('/test/login', requireOrigin, async (c) => {
        if (!isTestStage(c)) {
            return c.notFound();
        }

        const body = await readJson(c);
        const name = typeof body?.name === 'string' ? body.name.trim() : '';

        if (name.length === 0 || name.length > TEST_NAME_MAX) {
            return apiError(c, 400, 'VALIDATION', `name must be 1 to ${TEST_NAME_MAX} characters`);
        }

        const token = fakeAccessToken(name);
        const profile = await createFakeSpotify().getMe(token);
        const user = await usersRepo.upsertBySpotifyId(c.env.DB, profile, deps.now());
        await saveGrant(
            c.env.DB,
            c.env.TOKEN_ENC_KEY,
            user.id,
            { accessToken: token, refreshToken: token, expiresInSec: 3600 },
            deps.now(),
        );
        await startSession(c, user, deps.now());

        return c.body(null, 204);
    });

    // TEST stage only: wipes the room and all tables so each E2E spec starts from nothing.
    routes.post('/test/reset', requireOrigin, async (c) => {
        if (!isTestStage(c)) {
            return c.notFound();
        }

        await roomStub(c.env).fetch('https://room/reset', { method: 'POST' });

        for (const table of ['plays', 'starred', 'user_playlists', 'spotify_tokens', 'users']) {
            await c.env.DB.prepare(`DELETE FROM ${table}`).run();
        }

        return c.body(null, 204);
    });

    return routes;
}
