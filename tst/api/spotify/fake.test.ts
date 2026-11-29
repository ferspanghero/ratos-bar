import { describe, expect, test } from 'vitest';
import { FAKE_CATALOG, createFakeSpotify, fakeAccessToken } from '@api/spotify/fake';
import { QUEUE_MAX } from '@shared/room/reducer';

describe('fake Spotify', () => {
    test('derivesProfileFromFakeAccessToken', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act
        const me = await spotify.getMe(fakeAccessToken('Ana'));

        // Assert
        expect(me).toEqual({ spotifyId: 'fake-ana', displayName: 'Ana' });
    });

    test('rejectsTokenItDidNotIssue', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act, Assert
        await expect(spotify.getMe('real-token')).rejects.toMatchObject({ kind: 'unauthorized' });
    });

    test('searchesCatalogCaseInsensitivelyByNameOrArtist', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act
        const byArtist = await spotify.searchTracks(fakeAccessToken('Ana'), 'DAFT');

        // Assert
        expect(byArtist.length).toBeGreaterThan(0);
        expect(byArtist.every((t) => t.artists.join(' ').toLowerCase().includes('daft'))).toBe(true);
    });

    test('capsSearchResultsAtTen', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act
        const tracks = await spotify.searchTracks(fakeAccessToken('Ana'), 'a');

        // Assert
        expect(FAKE_CATALOG.length).toBeGreaterThan(10);
        expect(tracks).toHaveLength(10);
    });

    test('looksUpTrackByIdOrReturnsUndefined', async () => {
        // Arrange
        const spotify = createFakeSpotify();
        const known = FAKE_CATALOG[0];

        // Act
        const found = await spotify.getTrack(fakeAccessToken('Ana'), known?.id ?? '');
        const missing = await spotify.getTrack(fakeAccessToken('Ana'), 'nope');

        // Assert
        expect(found).toEqual(known);
        expect(missing).toBeUndefined();
    });

    test('refreshKeepsTheSameFakeIdentity', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act
        const grant = await spotify.refresh(fakeAccessToken('Ana'));

        // Assert
        expect(grant.accessToken).toBe(fakeAccessToken('Ana'));
    });

    test('refusesAuthorizationCodeExchange', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act, Assert
        await expect(spotify.exchangeCode('c', 'v')).rejects.toMatchObject({ kind: 'upstream' });
    });

    test('catalogIncludesShortTrackForAlarmScenarios', () => {
        // Assert
        expect(FAKE_CATALOG.some((t) => t.durationMs <= 5_000)).toBe(true);
    });

    test('hasEnoughDistinctTracksToOverfillAQueue', () => {
        // Assert
        expect(new Set(FAKE_CATALOG.map((t) => t.id)).size).toBeGreaterThan(QUEUE_MAX);
    });

    test('recentlyPlayedIsAFixedShortList', async () => {
        // Arrange
        const spotify = createFakeSpotify();

        // Act
        const recent = await spotify.recentlyPlayed(fakeAccessToken('Ana'));

        // Assert
        expect(recent.map((t) => t.name)).toEqual(['Rapture', 'Heart of Glass', 'Bizarre Love Triangle']);
    });

    test('recordsPlaylistCreationAndEdits', async () => {
        // Arrange
        const playlists = new Map<string, { name: string; uris: string[] }>();
        const spotify = createFakeSpotify(playlists);
        const token = fakeAccessToken('Ana');

        // Act
        const id = await spotify.createPlaylist(token, 'Ratos Bar Queue');
        const other = await spotify.createPlaylist(token, 'Ratos Bar Favorites');
        await spotify.addToPlaylist(token, id, 'spotify:track:a');
        await spotify.addToPlaylist(token, id, 'spotify:track:b');
        await spotify.removeFromPlaylist(token, id, 'spotify:track:a');

        // Assert
        expect(id).not.toBe(other);
        expect(playlists.get(id)).toEqual({ name: 'Ratos Bar Queue', uris: ['spotify:track:b'] });
        expect(playlists.get(other)?.uris).toEqual([]);
    });

    test('neverReusesAPlaylistIdAfterOneIsDeleted', async () => {
        // Arrange
        const playlists = new Map<string, { name: string; uris: string[] }>();
        const spotify = createFakeSpotify(playlists);
        const first = await spotify.createPlaylist(fakeAccessToken('Ana'), 'A');
        playlists.delete(first);

        // Act
        const second = await spotify.createPlaylist(fakeAccessToken('Ana'), 'B');

        // Assert
        expect(second).not.toBe(first);
    });

    test('playlistEditsOnAnUnknownPlaylistStartOneSilently', async () => {
        // Arrange
        const playlists = new Map<string, { name: string; uris: string[] }>();
        const spotify = createFakeSpotify(playlists);

        // Act
        await spotify.addToPlaylist(fakeAccessToken('Ana'), 'elsewhere', 'spotify:track:a');
        await spotify.removeFromPlaylist(fakeAccessToken('Ana'), 'nowhere', 'spotify:track:a');

        // Assert
        expect(playlists.get('elsewhere')?.uris).toEqual(['spotify:track:a']);
        expect(playlists.get('nowhere')).toBeUndefined();
    });
});
