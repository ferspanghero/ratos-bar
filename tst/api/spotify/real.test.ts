import { describe, expect, test } from 'vitest';
import { SpotifyError } from '@api/spotify/provider';
import { createRealSpotify } from '@api/spotify/real';

type Call = { url: string; init: RequestInit | undefined };

/** A fetch stand-in that records calls and answers with the queued responses in order. */
function fakeFetch(...responses: (Response | Error)[]): { fetch: typeof fetch; calls: Call[] } {
    const calls: Call[] = [];
    const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init });
        const next = responses.shift();
        if (!next) throw new Error('unexpected fetch');
        if (next instanceof Error) throw next;

        return next;
    }) as typeof fetch;

    return { fetch: fetchFn, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

const config = { clientId: 'cid', clientSecret: 'csecret', redirectUri: 'http://127.0.0.1:5173/api/auth/callback' };

const apiTrack = {
    id: 'abc',
    uri: 'spotify:track:abc',
    name: 'One More Time',
    duration_ms: 320_000,
    artists: [{ name: 'Daft Punk' }, { name: 'Romanthony' }],
    album: { name: 'Discovery', images: [{ url: 'https://i.scdn.co/big' }, { url: 'https://i.scdn.co/small' }] },
};

const mappedTrack = {
    id: 'abc',
    uri: 'spotify:track:abc',
    name: 'One More Time',
    durationMs: 320_000,
    artists: ['Daft Punk', 'Romanthony'],
    album: 'Discovery',
    imageUrl: 'https://i.scdn.co/big',
};

describe('exchangeCode', () => {
    test('postsCodeVerifierAndBasicAuth', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const grant = await spotify.exchangeCode('the-code', 'the-verifier');

        // Assert
        expect(grant).toEqual({ accessToken: 'at', refreshToken: 'rt', expiresInSec: 3600 });
        expect(calls[0]?.url).toBe('https://accounts.spotify.com/api/token');
        const headers = new Headers(calls[0]?.init?.headers);
        expect(headers.get('authorization')).toBe(`Basic ${btoa('cid:csecret')}`);
        const body = new URLSearchParams(String(calls[0]?.init?.body));
        expect(Object.fromEntries(body)).toEqual({
            grant_type: 'authorization_code',
            code: 'the-code',
            redirect_uri: config.redirectUri,
            code_verifier: 'the-verifier',
        });
    });

    test('throwsUpstreamWhenExchangeFails', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: 'server_error' }, 500));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.exchangeCode('c', 'v')).rejects.toMatchObject({ kind: 'upstream' });
    });
});

describe('refresh', () => {
    test('returnsGrantWithoutRotatedRefreshToken', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ access_token: 'at2', expires_in: 3600 }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const grant = await spotify.refresh('rt');

        // Assert
        expect(grant).toEqual({ accessToken: 'at2', expiresInSec: 3600 });
        const body = new URLSearchParams(String(calls[0]?.init?.body));
        expect(Object.fromEntries(body)).toEqual({ grant_type: 'refresh_token', refresh_token: 'rt' });
    });

    test('classifiesRevokedRefreshTokenAsInvalidGrant', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: 'invalid_grant', error_description: 'Refresh token revoked' }, 400));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.refresh('rt')).rejects.toMatchObject({ kind: 'invalid_grant' });
    });

    test('classifiesOtherBadRequestAsUpstream', async () => {
        // Arrange
        const { fetch } = fakeFetch(new Response('nope', { status: 400 }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.refresh('rt')).rejects.toMatchObject({ kind: 'upstream' });
    });

    test('throwsUpstreamOnMalformedTokenResponse', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ token: 'missing fields' }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.refresh('rt')).rejects.toMatchObject({ kind: 'upstream' });
    });
});

describe('getMe', () => {
    test('dropsAnAvatarFromAnUnknownHost', async () => {
        // Arrange
        const { fetch } = fakeFetch(
            json({ id: 'sp1', display_name: 'Ana', images: [{ url: 'https://evil.example/a.png' }] }),
        );
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        expect(await spotify.getMe('at')).toEqual({ spotifyId: 'sp1', displayName: 'Ana' });
    });

    test('mapsProfileWithAvatar', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(
            json({ id: 'sp1', display_name: 'Ana', images: [{ url: 'https://i.scdn.co/a' }] }),
        );
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const me = await spotify.getMe('at');

        // Assert
        expect(me).toEqual({ spotifyId: 'sp1', displayName: 'Ana', avatarUrl: 'https://i.scdn.co/a' });
        expect(calls[0]?.url).toBe('https://api.spotify.com/v1/me');
        expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe('Bearer at');
    });

    test('fallsBackToSpotifyIdWithoutDisplayNameOrImages', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ id: 'sp1', display_name: null }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const me = await spotify.getMe('at');

        // Assert
        expect(me).toEqual({ spotifyId: 'sp1', displayName: 'sp1' });
    });

    test('throwsUnauthorizedOn401', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: { status: 401 } }, 401));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.getMe('at')).rejects.toMatchObject({ kind: 'unauthorized' });
    });

    test('throwsUpstreamWhenProfileHasNoId', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ display_name: 'Ana' }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.getMe('at')).rejects.toMatchObject({ kind: 'upstream' });
    });
});

describe('searchTracks', () => {
    test('queriesTracksWithLimitTenAndMapsResults', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ tracks: { items: [apiTrack] } }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const tracks = await spotify.searchTracks('at', 'daft punk');

        // Assert
        expect(tracks).toEqual([mappedTrack]);
        const url = new URL(calls[0]?.url ?? '');
        expect(url.origin + url.pathname).toBe('https://api.spotify.com/v1/search');
        expect(Object.fromEntries(url.searchParams)).toEqual({ q: 'daft punk', type: 'track', limit: '10' });
    });

    test('omitsImageWhenAlbumHasNone', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ tracks: { items: [{ ...apiTrack, album: { name: 'X', images: [] } }] } }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const [track] = await spotify.searchTracks('at', 'x');

        // Assert
        expect(track).not.toHaveProperty('imageUrl');
    });

    test('returnsEmptyListWhenNoTracksSection', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({}));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const tracks = await spotify.searchTracks('at', 'x');

        // Assert
        expect(tracks).toEqual([]);
    });

    test('throwsRateLimitedWithRetryAfter', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({}, 429, { 'retry-after': '7' }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const error = await spotify.searchTracks('at', 'x').catch((e: unknown) => e);

        // Assert
        expect(error).toBeInstanceOf(SpotifyError);
        expect(error).toMatchObject({ kind: 'rate_limited', retryAfterSec: 7 });
    });

    test('throwsRateLimitedWithoutRetryAfterHeader', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({}, 429));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.searchTracks('at', 'x')).rejects.toMatchObject({
            kind: 'rate_limited',
            retryAfterSec: undefined,
        });
    });

    test('throwsUpstreamOnNetworkFailure', async () => {
        // Arrange
        const { fetch } = fakeFetch(new TypeError('network down'));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.searchTracks('at', 'x')).rejects.toMatchObject({ kind: 'upstream' });
    });

    test('throwsUpstreamOnServerError', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({}, 503));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.searchTracks('at', 'x')).rejects.toMatchObject({ kind: 'upstream' });
    });
});

describe('getTrack', () => {
    test('fetchesAndMapsSingleTrack', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json(apiTrack));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const track = await spotify.getTrack('at', 'abc');

        // Assert
        expect(track).toEqual(mappedTrack);
        expect(calls[0]?.url).toBe('https://api.spotify.com/v1/tracks/abc');
    });

    test.each([404, 400])('returnsUndefinedForStatus %i', async (status) => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: {} }, status));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const track = await spotify.getTrack('at', 'missing');

        // Assert
        expect(track).toBeUndefined();
    });

    test('throwsUpstreamOnMalformedTrack', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ id: 'abc' }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.getTrack('at', 'abc')).rejects.toMatchObject({ kind: 'upstream' });
    });
});

describe('recentlyPlayed', () => {
    test('asksForFiftyAndReturnsDistinctTracksNewestFirst', async () => {
        // Arrange
        const other = { ...apiTrack, id: 'def', uri: 'spotify:track:def' };
        const items = [{ track: apiTrack }, { track: other }, { track: apiTrack }];
        const { fetch, calls } = fakeFetch(json({ items }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const tracks = await spotify.recentlyPlayed('at');

        // Assert
        expect(tracks.map((t) => t.id)).toEqual(['abc', 'def']);
        const url = new URL(calls[0]?.url ?? '');
        expect(url.origin + url.pathname).toBe('https://api.spotify.com/v1/me/player/recently-played');
        expect(url.searchParams.get('limit')).toBe('50');
    });

    test('skipsItemsWithoutATrackAndToleratesNoItems', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ items: [{ track: null }, {}] }), json({}));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        expect(await spotify.recentlyPlayed('at')).toEqual([]);
        expect(await spotify.recentlyPlayed('at')).toEqual([]);
    });

    test('throwsForbiddenWhenTheScopeWasNeverGranted', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: { status: 403, message: 'Insufficient client scope' } }, 403));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.recentlyPlayed('at')).rejects.toMatchObject({ kind: 'forbidden' });
    });
});

describe('playlists', () => {
    test('createsAPrivatePlaylistForTheCurrentUserAndReturnsItsId', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ id: 'pl1', snapshot_id: 's' }, 201));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const id = await spotify.createPlaylist('at', 'Ratos Bar Queue');

        // Assert
        expect(id).toBe('pl1');
        expect(calls[0]?.url).toBe('https://api.spotify.com/v1/me/playlists');
        expect(calls[0]?.init?.method).toBe('POST');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ name: 'Ratos Bar Queue', public: false });
    });

    test('throwsUpstreamWhenTheCreatedPlaylistHasNoId', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({}, 201));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.createPlaylist('at', 'x')).rejects.toMatchObject({ kind: 'upstream' });
    });

    test('appendsATrackThroughTheItemsEndpoint', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ snapshot_id: 's' }, 201));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        await spotify.addToPlaylist('at', 'pl 1', 'spotify:track:abc');

        // Assert
        expect(calls[0]?.url).toBe('https://api.spotify.com/v1/playlists/pl%201/items');
        expect(calls[0]?.init?.method).toBe('POST');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ uris: ['spotify:track:abc'] });
        expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json');
    });

    test('removesATrackThroughTheItemsEndpoint', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ snapshot_id: 's' }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        await spotify.removeFromPlaylist('at', 'pl1', 'spotify:track:abc');

        // Assert
        expect(calls[0]?.url).toBe('https://api.spotify.com/v1/playlists/pl1/items');
        expect(calls[0]?.init?.method).toBe('DELETE');
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ items: [{ uri: 'spotify:track:abc' }] });
    });

    test.each([
        ['add', (s: ReturnType<typeof createRealSpotify>) => s.addToPlaylist('at', 'pl1', 'spotify:track:abc')],
        ['remove', (s: ReturnType<typeof createRealSpotify>) => s.removeFromPlaylist('at', 'pl1', 'spotify:track:abc')],
    ])('%s throws upstream on a server error', async (_name, run) => {
        // Arrange
        const { fetch } = fakeFetch(json({}, 500));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(run(spotify)).rejects.toMatchObject({ kind: 'upstream' });
    });

    test('throwsForbiddenOn403', async () => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: { status: 403 } }, 403));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(spotify.createPlaylist('at', 'x')).rejects.toMatchObject({ kind: 'forbidden' });
    });
});

describe('a playlist that no longer exists', () => {
    test.each([
        ['add', (s: ReturnType<typeof createRealSpotify>) => s.addToPlaylist('at', 'gone', 'spotify:track:abc')],
        [
            'remove',
            (s: ReturnType<typeof createRealSpotify>) => s.removeFromPlaylist('at', 'gone', 'spotify:track:abc'),
        ],
    ])('%s reports not_found on a 404', async (_name, run) => {
        // Arrange
        const { fetch } = fakeFetch(json({ error: { status: 404 } }, 404));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act, Assert
        await expect(run(spotify)).rejects.toMatchObject({ kind: 'not_found' });
    });
});
