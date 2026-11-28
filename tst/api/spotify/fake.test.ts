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
});
