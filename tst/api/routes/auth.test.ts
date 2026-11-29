import { describe, expect, test } from 'vitest';
import { buildApp } from '@api/app';
import { signToken } from '@api/crypto';
import { usersRepo } from '@api/repos/users';
import { tokensRepo } from '@api/repos/tokens';
import { SpotifyError, type SpotifyProvider } from '@api/spotify/provider';
import { createFakeSpotify } from '@api/spotify/fake';
import { ORIGIN, errorCode, makeEnv, sessionCookie, setCookie, signIn } from '../app-harness';

const NOW = 1_700_000_000_000;

/** A provider that accepts one code and returns a fixed profile. */
function oauthProvider(overrides: Partial<SpotifyProvider> = {}): SpotifyProvider {
    return {
        ...createFakeSpotify(),
        exchangeCode: async (code, verifier) => {
            if (code !== 'good-code' || !verifier) throw new SpotifyError('upstream', 'bad code');

            return { accessToken: 'at', refreshToken: 'rt', expiresInSec: 3600 };
        },
        getMe: async () => ({ spotifyId: 'sp-ana', displayName: 'Ana', avatarUrl: 'https://i.scdn.co/ana' }),
        ...overrides,
    };
}

async function startLogin(app: ReturnType<typeof buildApp>, env: ReturnType<typeof makeEnv>) {
    const res = await app.request('/api/auth/login', {}, env);
    const location = new URL(res.headers.get('location') ?? '');

    return { res, location, oauthCookie: setCookie(res, 'rb_oauth') as string };
}

describe('GET /api/auth/login', () => {
    test('redirectsToSpotifyAuthorizeWithPkce', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider() });

        // Act
        const { res, location, oauthCookie } = await startLogin(app, env);

        // Assert
        expect(res.status).toBe(302);
        expect(location.origin + location.pathname).toBe('https://accounts.spotify.com/authorize');
        expect(Object.fromEntries(location.searchParams)).toEqual({
            client_id: 'cid',
            response_type: 'code',
            redirect_uri: `${ORIGIN}/api/auth/callback`,
            scope: [
                'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state',
                'playlist-modify-private user-read-recently-played',
            ].join(' '),
            state: expect.stringMatching(/^[A-Za-z0-9_-]+$/),
            code_challenge_method: 'S256',
            code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        });
        expect(oauthCookie).toBeDefined();
        const raw = res.headers.getSetCookie().join(';');
        expect(raw).toContain('HttpOnly');
        expect(raw).toContain('Secure');
        expect(raw).toContain('Path=/api/auth');
    });
});

describe('GET /api/auth/callback', () => {
    test('signsInNewUserAndStoresEncryptedTokens', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider() });
        const { location, oauthCookie } = await startLogin(app, env);
        const state = location.searchParams.get('state');

        // Act
        const res = await app.request(
            `/api/auth/callback?code=good-code&state=${state}`,
            { headers: { cookie: oauthCookie } },
            env,
        );

        // Assert
        expect(res.status).toBe(302);
        expect(res.headers.get('location')).toBe('/');
        const session = setCookie(res, 'rb_session');
        expect(session).toBeDefined();
        const me = await app.request('/api/me', { headers: { cookie: session ?? '' } }, env);
        expect(await me.json()).toEqual({
            id: expect.any(Number),
            displayName: 'Ana',
            avatarUrl: 'https://i.scdn.co/ana',
        });
        const user = await usersRepo.findById(env.DB, 1);
        const stored = await tokensRepo.findByUserId(env.DB, user?.id ?? 0);
        expect(stored?.refreshTokenEnc).not.toContain('rt');
    });

    test('clearsOauthCookieAfterUse', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider() });
        const { location, oauthCookie } = await startLogin(app, env);

        // Act
        const res = await app.request(
            `/api/auth/callback?code=good-code&state=${location.searchParams.get('state')}`,
            { headers: { cookie: oauthCookie } },
            env,
        );

        // Assert
        expect(res.headers.getSetCookie().some((c) => c.startsWith('rb_oauth=;'))).toBe(true);
    });

    test.each([
        ['mismatched state', (state: string) => `code=good-code&state=${state}x`, true],
        ['missing code', (state: string) => `state=${state}`, true],
        ['missing oauth cookie', (state: string) => `code=good-code&state=${state}`, false],
        ['failed exchange', (state: string) => `code=bad-code&state=${state}`, true],
    ])('redirectsWithFailureOn %s', async (_label, query, sendCookie) => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider() });
        const { location, oauthCookie } = await startLogin(app, env);
        const state = location.searchParams.get('state') ?? '';

        // Act
        const res = await app.request(
            `/api/auth/callback?${query(state)}`,
            { headers: sendCookie ? { cookie: oauthCookie } : {} },
            env,
        );

        // Assert
        expect(res.headers.get('location')).toBe('/?auth=failed');
        expect(setCookie(res, 'rb_session')).toBeUndefined();
    });

    test('redirectsWithDeniedWhenUserCancels', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider() });

        // Act
        const res = await app.request('/api/auth/callback?error=access_denied&state=x', {}, env);

        // Assert
        expect(res.headers.get('location')).toBe('/?auth=denied');
    });

    test('redirectsWithFailureWhenProfileLookupFails', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const getMe = async () => {
            throw new SpotifyError('upstream', 'not allowlisted');
        };
        const app = buildApp({ now: () => NOW, spotify: () => oauthProvider({ getMe }) });
        const { location, oauthCookie } = await startLogin(app, env);

        // Act
        const res = await app.request(
            `/api/auth/callback?code=good-code&state=${location.searchParams.get('state')}`,
            { headers: { cookie: oauthCookie } },
            env,
        );

        // Assert
        expect(res.headers.get('location')).toBe('/?auth=failed');
    });

    test('rejectsExpiredOauthCookie', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        let now = NOW;
        const app = buildApp({ now: () => now, spotify: () => oauthProvider() });
        const { location, oauthCookie } = await startLogin(app, env);
        now += 10 * 60_000;

        // Act
        const res = await app.request(
            `/api/auth/callback?code=good-code&state=${location.searchParams.get('state')}`,
            { headers: { cookie: oauthCookie } },
            env,
        );

        // Assert
        expect(res.headers.get('location')).toBe('/?auth=failed');
    });
});

describe('session', () => {
    test('rejectsRequestWithoutSession', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/me', {}, env);

        // Assert
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('UNAUTHENTICATED');
    });

    test('rejectsExpiredSession', async () => {
        // Arrange
        const env = makeEnv();
        let now = NOW;
        const app = buildApp({ now: () => now });
        const cookie = await signIn(app, env);
        now += 31 * 24 * 3_600_000;

        // Act
        const res = await app.request('/api/me', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(401);
    });

    test('rejectsSessionForDeletedUser', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await sessionCookie(env, 999, NOW + 1000);

        // Act
        const res = await app.request('/api/me', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(401);
    });

    test('rejectsSessionWithMalformedPayload', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const token = await signToken({ typ: 'session', uid: 'one', sv: 0, exp: NOW + 1000 }, env.SESSION_SECRET);

        // Act
        const res = await app.request('/api/me', { headers: { cookie: `rb_session=${token}` } }, env);

        // Assert
        expect(res.status).toBe(401);
    });

    test('rejectsSignedTokenOfAnotherType', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        await signIn(app, env, 'Ana');
        const oauthLike = await signToken({ typ: 'oauth', uid: 1, sv: 0, exp: NOW + 1000 }, env.SESSION_SECRET);

        // Act
        const res = await app.request('/api/me', { headers: { cookie: `rb_session=${oauthLike}` } }, env);

        // Assert
        expect(res.status).toBe(401);
    });

    test('rejectsSessionFromBeforeLastLogout', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        await signIn(app, env, 'Ana');
        const stale = await sessionCookie(env, 1, NOW + 1000, 0);
        await env.DB.prepare('UPDATE users SET session_version = 1 WHERE id = 1').run();

        // Act
        const res = await app.request('/api/me', { headers: { cookie: stale } }, env);

        // Assert
        expect(res.status).toBe(401);
    });

    test('setsSessionCookieAttributes', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request(
            '/api/test/login',
            { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ name: 'Ana' }) },
            env,
        );

        // Assert
        const raw = res.headers.getSetCookie().find((c) => c.startsWith('rb_session=')) ?? '';
        expect(raw).toContain('HttpOnly');
        expect(raw).toContain('Secure');
        expect(raw).toContain('SameSite=Lax');
        expect(raw).toContain('Path=/');
    });
});

describe('POST /api/auth/logout', () => {
    test('revokesEverySessionOfTheUserAndKicksTheirSockets', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const laptop = await signIn(app, env, 'Ana');
        const desktop = await signIn(app, env, 'Ana');

        // Act
        await app.request('/api/auth/logout', { method: 'POST', headers: { cookie: laptop, origin: ORIGIN } }, env);

        // Assert
        const res = await app.request('/api/me', { headers: { cookie: desktop } }, env);
        expect(res.status).toBe(401);
        const kick = env.ROOM.requests.find((r) => new URL(r.url).pathname === '/kick');
        expect(await kick?.json()).toEqual({ userId: 1 });
    });

    test('clearsCookieEvenWithoutValidSession', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/auth/logout', { method: 'POST', headers: { origin: ORIGIN } }, env);

        // Assert
        expect(res.status).toBe(204);
        expect(env.ROOM.requests).toEqual([]);
    });

    test('clearsSessionCookie', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/auth/logout', { method: 'POST', headers: { cookie, origin: ORIGIN } }, env);

        // Assert
        expect(res.status).toBe(204);
        expect(res.headers.getSetCookie().some((c) => c.startsWith('rb_session=;'))).toBe(true);
    });

    test('rejectsCrossOriginLogout', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request(
            '/api/auth/logout',
            { method: 'POST', headers: { cookie, origin: 'https://evil.example' } },
            env,
        );

        // Assert
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('FORBIDDEN');
    });

    test('rejectsLogoutWithoutOriginHeader', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/auth/logout', { method: 'POST' }, env);

        // Assert
        expect(res.status).toBe(403);
    });
});

describe('POST /api/test/login', () => {
    test('isUnavailableOnNonLoopbackHostEvenInTestStage', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request(
            'https://booth.example/api/test/login',
            { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ name: 'Ana' }) },
            env,
        );

        // Assert
        expect(res.status).toBe(404);
    });

    test('isUnavailableOutsideTestStage', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request(
            '/api/test/login',
            { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ name: 'Ana' }) },
            env,
        );

        // Assert
        expect(res.status).toBe(404);
    });

    test.each([{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(41) }, { name: 7 }])(
        'rejectsInvalidName %o',
        async (body) => {
            // Arrange
            const env = makeEnv();
            const app = buildApp({ now: () => NOW });

            // Act
            const res = await app.request(
                '/api/test/login',
                { method: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify(body) },
                env,
            );

            // Assert
            expect(res.status).toBe(400);
            expect(await errorCode(res)).toBe('VALIDATION');
        },
    );

    test('reusesSameUserForSameName', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const first = await signIn(app, env, 'Ana');

        // Act
        const second = await signIn(app, env, 'Ana');

        // Assert
        const a = (await (await app.request('/api/me', { headers: { cookie: first } }, env)).json()) as { id: number };
        const b = (await (await app.request('/api/me', { headers: { cookie: second } }, env)).json()) as { id: number };
        expect(a.id).toBe(b.id);
    });
});

describe('POST /api/test/reset', () => {
    test('isUnavailableOnNonLoopbackHost', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request(
            'https://booth.example/api/test/reset',
            { method: 'POST', headers: { origin: ORIGIN } },
            env,
        );

        // Assert
        expect(res.status).toBe(404);
        expect(env.ROOM.requests).toEqual([]);
    });

    test('resetsRoomAndClearsTables', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        await signIn(app, env);

        // Act
        const res = await app.request('/api/test/reset', { method: 'POST', headers: { origin: ORIGIN } }, env);

        // Assert
        expect(res.status).toBe(204);
        expect(new URL(env.ROOM.requests[0]?.url ?? '').pathname).toBe('/reset');
        const users = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first<{ n: number }>();
        expect(users?.n).toBe(0);
    });

    test('clearsStarredTracksAndPlaylistIds', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        await signIn(app, env);
        await env.DB.prepare("INSERT INTO starred VALUES (1, 'a', '{}', 1)").run();
        await env.DB.prepare("INSERT INTO user_playlists VALUES (1, 'queue', 'pl')").run();

        // Act
        await app.request('/api/test/reset', { method: 'POST', headers: { origin: ORIGIN } }, env);

        // Assert
        const counts = await env.DB.prepare(
            'SELECT (SELECT COUNT(*) FROM starred) AS s, (SELECT COUNT(*) FROM user_playlists) AS p',
        ).first<{ s: number; p: number }>();
        expect(counts).toEqual({ s: 0, p: 0 });
    });

    test('isUnavailableOutsideTestStage', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/test/reset', { method: 'POST', headers: { origin: ORIGIN } }, env);

        // Assert
        expect(res.status).toBe(404);
        expect(env.ROOM.requests).toEqual([]);
    });
});
