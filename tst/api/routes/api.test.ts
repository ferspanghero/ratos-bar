import { describe, expect, test, vi } from 'vitest';
import { buildApp } from '@api/app';
import { playsRepo } from '@api/repos/plays';
import { usersRepo } from '@api/repos/users';
import { SpotifyError, type SpotifyProvider } from '@api/spotify/provider';
import { starredRepo } from '@api/repos/starred';
import { FAKE_CATALOG, createFakeSpotify, type FakePlaylists } from '@api/spotify/fake';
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
        [new SpotifyError('forbidden', 'scope'), 403, 'FORBIDDEN'],
        [new SpotifyError('not_found', 'gone'), 404, 'NOT_FOUND'],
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
            Response.json(
                { error: { code: 'CONFLICT', message: 'that track is already in your queue' } },
                { status: 409 },
            );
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
        const res = await app.request(
            '/api/queue',
            { method: 'POST', headers: { cookie, origin: ORIGIN }, body: '{' },
            env,
        );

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

describe('GET /api/history', () => {
    test('returnsRecentPlaysNewestFirst', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });
        const cookie = await signIn(app, env, 'Ana');
        const play = { djId: 1, startedAt: 1, ups: 3, downs: 0, endReason: 'ended' } as const;
        await playsRepo.insert(env.DB, { ...play, track: track('a'), endedAt: 10 });
        await playsRepo.insert(env.DB, { ...play, track: track('b'), endedAt: 20 });

        // Act
        const res = await app.request('/api/history', { headers: { cookie } }, env);

        // Assert
        const { rows } = (await res.json()) as { rows: { trackName: string }[] };
        expect(res.status).toBe(200);
        expect(rows.map((r) => r.trackName)).toEqual(['Song b', 'Song a']);
    });

    test('requiresSignIn', async () => {
        // Arrange
        const env = makeEnv();
        const app = buildApp({ now: () => NOW });

        // Act
        const res = await app.request('/api/history', {}, env);

        // Assert
        expect(res.status).toBe(401);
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
            const user = await usersRepo.upsertBySpotifyId(
                env.DB,
                { spotifyId: 'sp-bad', displayName: 'Bad', avatarUrl },
                NOW,
            );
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
        await saveGrant(
            env.DB,
            env.TOKEN_ENC_KEY,
            1,
            { accessToken: 'at', refreshToken: 'rt', expiresInSec: 3600 },
            NOW,
        );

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

/** An app whose fake Spotify keeps its playlists where the test can read them. */
async function withPlaylists(wrap: (spotify: SpotifyProvider) => SpotifyProvider = (s) => s) {
    const env = makeEnv();
    const playlists: FakePlaylists = new Map();
    const clock = { now: NOW };
    const app = buildApp({ now: () => clock.now, spotify: () => wrap(createFakeSpotify(playlists)) });
    const cookie = await signIn(app, env, 'Ana');
    const send = (method: string, path: string, body?: unknown) =>
        app.request(
            path,
            {
                method,
                headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
                ...(body !== undefined && { body: JSON.stringify(body) }),
            },
            env,
        );
    const playlistNamed = (name: string) => [...playlists.values()].find((p) => p.name === name);

    return { env, app, cookie, playlists, send, playlistNamed, clock };
}

describe('starred tracks', () => {
    const catalogTrack = FAKE_CATALOG[0]!;

    test('startsEmpty', async () => {
        // Arrange
        const { send } = await withPlaylists();

        // Act
        const res = await send('GET', '/api/starred');

        // Assert
        expect(await res.json()).toEqual({ tracks: [] });
    });

    test('starringStoresTheTrackAndAddsItToTheFavoritesPlaylist', async () => {
        // Arrange
        const { send, playlistNamed } = await withPlaylists();

        // Act
        const res = await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ track: catalogTrack });
        expect(await (await send('GET', '/api/starred')).json()).toEqual({ tracks: [catalogTrack] });
        expect(playlistNamed('Ratos Bar Favorites')?.uris).toEqual([catalogTrack.uri]);
    });

    test('starringTwiceDoesNotDuplicateThePlaylistEntry', async () => {
        // Arrange
        const { send, playlistNamed } = await withPlaylists();

        // Act
        await send('PUT', `/api/starred/${catalogTrack.id}`);
        const again = await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(again.status).toBe(200);
        expect(playlistNamed('Ratos Bar Favorites')?.uris).toHaveLength(1);
    });

    test('unstarringRemovesItFromTheListAndThePlaylist', async () => {
        // Arrange
        const { send, playlistNamed } = await withPlaylists();
        await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Act
        const res = await send('DELETE', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(204);
        expect(await (await send('GET', '/api/starred')).json()).toEqual({ tracks: [] });
        expect(playlistNamed('Ratos Bar Favorites')?.uris).toEqual([]);
    });

    test('unstarringStillWorksWhenTheSpotifyTokenIsDead', async () => {
        // Arrange
        const { send, clock, env } = await withPlaylists((s) => ({
            ...s,
            refresh: async () => {
                throw new SpotifyError('invalid_grant', 'revoked');
            },
        }));
        await send('PUT', `/api/starred/${catalogTrack.id}`);
        clock.now += 2 * 60 * 60 * 1000;

        // Act
        const res = await send('DELETE', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(204);
        expect(await starredRepo.list(env.DB, 1)).toEqual([]);
    });

    test('unstarringStillWorksWhenSpotifyIsDown', async () => {
        // Arrange
        const { send, clock } = await withPlaylists((s) => ({
            ...s,
            refresh: async () => {
                throw new SpotifyError('upstream', 'down');
            },
        }));
        await send('PUT', `/api/starred/${catalogTrack.id}`);
        clock.now += 2 * 60 * 60 * 1000;

        // Act
        const res = await send('DELETE', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(204);
    });

    test('theStarSurvivesAnUnexpectedPlaylistError', async () => {
        // Arrange
        const { send, env } = await withPlaylists((s) => ({
            ...s,
            createPlaylist: async () => {
                throw new TypeError('d1 hiccup');
            },
        }));

        // Act
        const res = await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(200);
        expect(await starredRepo.list(env.DB, 1)).toEqual([catalogTrack]);
    });

    test('unstarringATrackThatWasNeverStarredIsHarmless', async () => {
        // Arrange
        const { send, playlists } = await withPlaylists();

        // Act
        const res = await send('DELETE', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(204);
        expect(playlists.size).toBe(0);
    });

    test.each([['has spaces'], ['x'.repeat(65)]])('rejectsTheTrackId %j', async (id) => {
        // Arrange
        const { send } = await withPlaylists();

        // Act
        const put = await send('PUT', `/api/starred/${encodeURIComponent(id)}`);
        const del = await send('DELETE', `/api/starred/${encodeURIComponent(id)}`);

        // Assert
        expect(put.status).toBe(400);
        expect(del.status).toBe(400);
    });

    test('returnsNotFoundForAnUnknownTrack', async () => {
        // Arrange
        const { send } = await withPlaylists();

        // Act
        const res = await send('PUT', '/api/starred/nope');

        // Assert
        expect(res.status).toBe(404);
    });

    test('changesNeedTheSameOrigin', async () => {
        // Arrange
        const { app, cookie, env } = await withPlaylists();

        // Act
        const res = await app.request(
            `/api/starred/${catalogTrack.id}`,
            { method: 'PUT', headers: { cookie, origin: 'https://evil.example' } },
            env,
        );

        // Assert
        expect(res.status).toBe(403);
    });

    test('theStarSurvivesAFailingPlaylistSync', async () => {
        // Arrange
        const { send, env } = await withPlaylists((s) => ({
            ...s,
            createPlaylist: async () => {
                throw new SpotifyError('forbidden', 'scope');
            },
        }));

        // Act
        const res = await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(200);
        expect(await starredRepo.list(env.DB, 1)).toEqual([catalogTrack]);
    });

    test('listsOnlyTheSignedInUsersStars', async () => {
        // Arrange
        const { send, app, env } = await withPlaylists();
        await send('PUT', `/api/starred/${catalogTrack.id}`);
        const bia = await signIn(app, env, 'Bia');

        // Act
        const res = await app.request('/api/starred', { headers: { cookie: bia } }, env);

        // Assert
        expect(await res.json()).toEqual({ tracks: [] });
    });

    test('mapsASpotifyFailureWhileStarring', async () => {
        // Arrange
        const { send } = await withPlaylists((s) => ({
            ...s,
            getTrack: async () => {
                throw new SpotifyError('upstream', 'down');
            },
        }));

        // Act
        const res = await send('PUT', `/api/starred/${catalogTrack.id}`);

        // Assert
        expect(res.status).toBe(502);
    });
});

describe('GET /api/recent', () => {
    test('returnsTheUsersRecentlyPlayedTracks', async () => {
        // Arrange
        const { send } = await withPlaylists();

        // Act
        const res = await send('GET', '/api/recent');

        // Assert
        const { tracks } = (await res.json()) as { tracks: { name: string }[] };
        expect(tracks.map((t) => t.name)).toEqual(['Rapture', 'Heart of Glass', 'Bizarre Love Triangle']);
    });

    test('tellsTheUserToSignInAgainWhenTheScopeIsMissing', async () => {
        // Arrange
        const { send } = await withPlaylists((s) => ({
            ...s,
            recentlyPlayed: async () => {
                throw new SpotifyError('forbidden', 'scope');
            },
        }));

        // Act
        const res = await send('GET', '/api/recent');

        // Assert
        expect(res.status).toBe(403);
        expect(await errorCode(res)).toBe('FORBIDDEN');
    });
});

describe('the Ratos Bar Queue playlist', () => {
    const catalogTrack = FAKE_CATALOG[0]!;

    test('everyTrackAddedToTheQueueIsAppended', async () => {
        // Arrange
        const { send, playlistNamed } = await withPlaylists();

        // Act
        const res = await send('POST', '/api/queue', { trackId: catalogTrack.id });
        await send('POST', '/api/queue', { trackId: FAKE_CATALOG[1]!.id });

        // Assert
        expect(res.status).toBe(204);
        expect(playlistNamed('Ratos Bar Queue')?.uris).toEqual([catalogTrack.uri, FAKE_CATALOG[1]!.uri]);
    });

    test('aTrackTheRoomRefusesIsNotAppended', async () => {
        // Arrange
        const { send, env, playlists } = await withPlaylists();
        env.ROOM.respond = () => Response.json({ error: { code: 'CONFLICT', message: 'queue full' } }, { status: 409 });

        // Act
        const res = await send('POST', '/api/queue', { trackId: catalogTrack.id });

        // Assert
        expect(res.status).toBe(409);
        expect(playlists.size).toBe(0);
    });

    test('anUnexpectedPlaylistErrorNeverFailsTheQueueAdd', async () => {
        // Arrange
        const { send } = await withPlaylists((s) => ({
            ...s,
            createPlaylist: async () => {
                throw new TypeError('d1 hiccup');
            },
        }));

        // Act
        const res = await send('POST', '/api/queue', { trackId: catalogTrack.id });

        // Assert
        expect(res.status).toBe(204);
    });

    test('aFailingPlaylistNeverFailsTheQueueAdd', async () => {
        // Arrange
        const { send } = await withPlaylists((s) => ({
            ...s,
            addToPlaylist: async () => {
                throw new SpotifyError('upstream', 'down');
            },
        }));

        // Act
        const res = await send('POST', '/api/queue', { trackId: catalogTrack.id });

        // Assert
        expect(res.status).toBe(204);
    });
});
