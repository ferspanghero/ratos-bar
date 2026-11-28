import { describe, expect, test, vi } from 'vitest';
import { buildApp } from '@api/app';
import { playsRepo } from '@api/repos/plays';
import { usersRepo } from '@api/repos/users';
import { SpotifyError, type SpotifyProvider } from '@api/spotify/provider';
import { FAKE_CATALOG, createFakeSpotify } from '@api/spotify/fake';
import { track } from '../../shared/room/harness';
import { ORIGIN, errorCode, makeEnv, sessionCookie, signIn } from '../app-harness';

const NOW = 1_700_000_000_000;

function failingSearch(error: Error): () => SpotifyProvider {
    return () => ({
        ...createFakeSpotify(),
        searchTracks: async () => {
            throw error;
        },
    });
}

describe('GET /api/spotify/token', () => {
    test('returnsAccessTokenForSdk', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');

        // Act
        const res = await app.request('/api/spotify/token', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ accessToken: 'fake:Ana', expiresAt: NOW + 3_600_000 });
        expect(res.headers.get('cache-control')).toBe('no-store');
    });
});

describe('GET /api/search', () => {
    test('returnsMatchingTracks', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        const body = (await res.json()) as { tracks: { artists: string[] }[] };
        expect(body.tracks.length).toBeGreaterThan(0);
        expect(body.tracks.every((t) => t.artists.includes('Daft Punk'))).toBe(true);
    });

    test.each(['', 'a', ' a ', 'x'.repeat(101)])('rejectsQueryOutsideLimits %j', async (q) => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request(`/api/search?q=${encodeURIComponent(q)}`, { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(400);
        expect(await errorCode(res)).toBe('VALIDATION');
    });

    test('rejectsMissingQuery', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/search', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(400);
    });

    test('forwardsSpotifyRateLimit', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW, spotify: failingSearch(new SpotifyError('rate_limited', 'slow', 4)) });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBe('4');
        expect(await errorCode(res)).toBe('RATE_LIMITED');
    });

    test('rateLimitWithoutRetryAfterOmitsHeader', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW, spotify: failingSearch(new SpotifyError('rate_limited', 'slow')) });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBeNull();
    });

    test.each([
        [new SpotifyError('upstream', 'down'), 502, 'UPSTREAM'],
        [new SpotifyError('unauthorized', 'revoked'), 401, 'UNAUTHENTICATED'],
    ])('mapsSpotifyFailure %#', async (error, status, code) => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW, spotify: failingSearch(error) });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(status);
        expect(await errorCode(res)).toBe(code);
    });

    test('returnsGenericInternalErrorForUnexpectedFailure', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW, spotify: failingSearch(new Error('secret detail')) });
        const cookie = await signIn(app, env);
        vi.spyOn(console, 'error').mockImplementation(() => undefined);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: { code: 'INTERNAL', message: 'internal error' } });
    });
});

describe('POST /api/queue', () => {
    async function post(body: unknown, opts: { origin?: string } = {}) {
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');
        const res = await app.request(
            '/api/queue',
            {
                method: 'POST',
                headers: { cookie, origin: opts.origin ?? ORIGIN, 'content-type': 'application/json' },
                body: JSON.stringify(body),
            },
            env,
        );

        return { env, res };
    }

    test('forwardsServerFetchedTrackToRoom', async () => {
        // Arrange
        const catalogTrack = FAKE_CATALOG[0]!;

        // Act
        const { env, res } = await post({ trackId: catalogTrack.id });

        // Assert
        expect(res.status).toBe(204);
        expect(env.ROOM.names).toEqual(['main']);
        const forwarded = env.ROOM.requests[0]!;
        expect(new URL(forwarded.url).pathname).toBe('/queue');
        expect(await forwarded.json()).toEqual({ userId: 1, track: catalogTrack });
    });

    test.each([{}, { trackId: 5 }, { trackId: 'has spaces' }, { trackId: 'x'.repeat(65) }])(
        'rejectsInvalidTrackId %o',
        async (body) => {
            // Act
            const { res } = await post(body);

            // Assert
            expect(res.status).toBe(400);
        },
    );

    test('returnsNotFoundForUnknownTrack', async () => {
        // Act
        const { res } = await post({ trackId: 'doesNotExist' });

        // Assert
        expect(res.status).toBe(404);
        expect(await errorCode(res)).toBe('NOT_FOUND');
    });

    test('relaysRoomRejection', async () => {
        // Arrange
        const env = makeEnv();
        env.ROOM.respond = () =>
            Response.json({ error: { code: 'CONFLICT', message: 'that track is already in your queue' } }, { status: 409 });
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request(
            '/api/queue',
            { method: 'POST', headers: { cookie, origin: ORIGIN }, body: JSON.stringify({ trackId: 'fk01' }) },
            env,
        );

        // Assert
        expect(res.status).toBe(409);
        expect(await errorCode(res)).toBe('CONFLICT');
    });

    test('rejectsCrossOriginAdd', async () => {
        // Act
        const { res } = await post({ trackId: 'fk01' }, { origin: 'https://evil.example' });

        // Assert
        expect(res.status).toBe(403);
    });

    test('rejectsMalformedJsonBody', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/queue', { method: 'POST', headers: { cookie, origin: ORIGIN }, body: '{' }, env);

        // Assert
        expect(res.status).toBe(400);
    });
});

describe('GET /api/leaderboard', () => {
    test('returnsDjStandings', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');
        await playsRepo.insert(env.DB, {
            djId: 1,
            track: track('t'),
            startedAt: 1,
            endedAt: 2,
            ups: 3,
            downs: 0,
            endReason: 'ended',
        });

        // Act
        const res = await app.request('/api/leaderboard', { headers: { cookie } }, env);

        // Assert
        expect(await res.json()).toEqual({ rows: [{ userId: 1, displayName: 'Ana', points: 3, plays: 1 }] });
    });
});

describe('GET /api/room/ws', () => {
    test('forwardsUpgradeWithVerifiedIdentity', async () => {
        // Arrange
        const env = makeEnv();
        env.ROOM.respond = () => new Response('upgraded', { status: 200 });
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana Paula');

        // Act
        const res = await app.request(
            '/api/room/ws',
            { headers: { cookie, origin: ORIGIN, upgrade: 'websocket', 'x-room-user-id': '999' } },
            env,
        );

        // Assert
        expect(await res.text()).toBe('upgraded');
        const forwarded = env.ROOM.requests[0]!;
        expect(new URL(forwarded.url).pathname).toBe('/ws');
        expect(forwarded.headers.get('upgrade')).toBe('websocket');
        expect(forwarded.headers.get('x-room-user-id')).toBe('1');
        expect(decodeURIComponent(forwarded.headers.get('x-room-user-name') ?? '')).toBe('Ana Paula');
        expect(forwarded.headers.get('cookie')).toBeNull();
    });

    test('forwardsHttpsAvatarOfTheSignedInUser', async () => {
        // Arrange
        const env = makeEnv();
        env.ROOM.respond = () => new Response('upgraded', { status: 200 });
        const app = buildApp({ now: () => NOW });
        const user = await usersRepo.upsertBySpotifyId(
            env.DB,
            { spotifyId: 'sp-av', displayName: 'Ava', avatarUrl: 'https://i.scdn.co/image/ava' },
            NOW,
        );
        const cookie = await sessionCookie(env, user.id, NOW + 1000, user.sessionVersion);

        // Act
        await app.request('/api/room/ws', { headers: { cookie, origin: ORIGIN, upgrade: 'websocket' } }, env);

        // Assert
        const headers = env.ROOM.requests[0]!.headers;
        expect(decodeURIComponent(headers.get('x-room-user-avatar') ?? '')).toBe('https://i.scdn.co/image/ava');
    });

    test.each(['http://insecure/x.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA'])(
        'neverForwardsNonHttpsAvatar %s',
        async (avatarUrl) => {
            // Arrange
            const env = makeEnv();
            env.ROOM.respond = () => new Response('upgraded', { status: 200 });
            const app = buildApp({ now: () => NOW });
            const user = await usersRepo.upsertBySpotifyId(env.DB, { spotifyId: 'sp-bad', displayName: 'Bad', avatarUrl }, NOW);
            const cookie = await sessionCookie(env, user.id, NOW + 1000, user.sessionVersion);

            // Act
            await app.request('/api/room/ws', { headers: { cookie, origin: ORIGIN, upgrade: 'websocket' } }, env);

            // Assert
            expect(env.ROOM.requests[0]!.headers.get('x-room-user-avatar')).toBeNull();
        },
    );

    test('dropsAvatarHeaderSentByTheClient', async () => {
        // Arrange
        const env = makeEnv();
        env.ROOM.respond = () => new Response('upgraded', { status: 200 });
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');

        // Act
        await app.request(
            '/api/room/ws',
            { headers: { cookie, origin: ORIGIN, upgrade: 'websocket', 'x-room-user-avatar': 'https://evil/x.png' } },
            env,
        );

        // Assert
        expect(env.ROOM.requests[0]!.headers.get('x-room-user-avatar')).toBeNull();
    });

    test('requiresWebSocketUpgrade', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request('/api/room/ws', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(426);
    });

    test('rejectsCrossOriginUpgrade', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request(
            '/api/room/ws',
            { headers: { cookie, origin: 'https://evil.example', upgrade: 'websocket' } },
            env,
        );

        // Assert
        expect(res.status).toBe(403);
        expect(env.ROOM.requests).toEqual([]);
    });

    test('rejectsUnauthenticatedUpgrade', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/room/ws', { headers: { origin: ORIGIN, upgrade: 'websocket' } }, env);

        // Assert
        expect(res.status).toBe(401);
    });
});

describe('provider selection', () => {
    test('usesRealSpotifyOutsideTestStage', async () => {
        // Arrange
        const env = makeEnv({ DEPLOYMENT_STAGE: '' });
        const calls: string[] = [];
        vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
            calls.push(String(input));

            return new Response('{}', { status: 503 });
        });
        const app = buildApp({ now: () => NOW });
        const cookie = await sessionCookie(env, 1, NOW + 1000);
        await env.DB.prepare(
            "INSERT INTO users (id, spotify_id, display_name, created_at, last_login_at) VALUES (1, 'sp', 'Ana', 0, 0)",
        ).run();
        const { saveGrant } = await import('@api/services/tokens');
        await saveGrant(env.DB, env.TOKEN_ENC_KEY, 1, { accessToken: 'at', refreshToken: 'rt', expiresInSec: 3600 }, NOW);

        // Act
        const res = await app.request('/api/search?q=daft', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(502);
        expect(calls[0]).toMatch(/^https:\/\/api\.spotify\.com\/v1\/search/);
        vi.unstubAllGlobals();
    });
});

describe('Spotify failures on signed-in routes', () => {
    test('tokenRouteAsksForSignInWhenUserHasNoTokens', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        await env.DB.prepare(
            "INSERT INTO users (id, spotify_id, display_name, created_at, last_login_at) VALUES (5, 'sp5', 'Eve', 0, 0)",
        ).run();
        const cookie = await sessionCookie(env, 5, NOW + 1000);

        // Act
        const res = await app.request('/api/spotify/token', { headers: { cookie } }, env);

        // Assert
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe('UNAUTHENTICATED');
    });

    test('queueAddMapsSpotifyOutage', async () => {
        // Arrange
        const env = makeEnv();
        const spotify = (): SpotifyProvider => ({
            ...createFakeSpotify(),
            getTrack: async () => {
                throw new SpotifyError('upstream', 'down');
            },
        });
        const app = buildApp({ now: () => NOW, spotify });
        const cookie = await signIn(app, env);

        // Act
        const res = await app.request(
            '/api/queue',
            { method: 'POST', headers: { cookie, origin: ORIGIN }, body: JSON.stringify({ trackId: 'fk01' }) },
            env,
        );

        // Assert
        expect(res.status).toBe(502);
        expect(env.ROOM.requests).toEqual([]);
    });
});

describe('GET /api/me', () => {
    test('flagsTestStageSoTheClientUsesTheNoOpPlayer', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');

        // Act
        const res = await app.request('/api/me', { headers: { cookie } }, env);

        // Assert
        expect(await res.json()).toEqual({ id: 1, displayName: 'Ana', testStage: true });
    });
});
