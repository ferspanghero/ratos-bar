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
    test('mapsProfileWithAvatar', async () => {
        // Arrange
        const { fetch, calls } = fakeFetch(json({ id: 'sp1', display_name: 'Ana', images: [{ url: 'https://a' }] }));
        const spotify = createRealSpotify({ ...config, fetch });

        // Act
        const me = await spotify.getMe('at');

        // Assert
        expect(me).toEqual({ spotifyId: 'sp1', displayName: 'Ana', avatarUrl: 'https://a' });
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
