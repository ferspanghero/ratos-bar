import { describe, expect, test, vi } from 'vitest';
import { usersRepo } from '@api/repos/users';
import { appendToPlaylist, ensurePlaylist, removeFromPlaylist } from '@api/services/playlists';
import { createFakeSpotify, fakeAccessToken, type FakePlaylists } from '@api/spotify/fake';
import { SpotifyError } from '@api/spotify/provider';
import { createTestDb } from '../testdb';

const TOKEN = fakeAccessToken('Ana');

async function setup() {
    const db = createTestDb();
    const userId = (await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 1)).id;
    const playlists: FakePlaylists = new Map();

    return { db, userId, playlists, spotify: createFakeSpotify(playlists) };
}

describe('ensurePlaylist', () => {
    test('createsTheNamedPlaylistOnFirstUseAndReusesItAfter', async () => {
        // Arrange
        const { db, userId, playlists, spotify } = await setup();

        // Act
        const first = await ensurePlaylist(db, spotify, TOKEN, userId, 'queue');
        const second = await ensurePlaylist(db, spotify, TOKEN, userId, 'queue');

        // Assert
        expect(second).toBe(first);
        expect([...playlists.values()].map((p) => p.name)).toEqual(['Ratos Bar Queue']);
    });

    test('keepsFavoritesAndQueueApart', async () => {
        // Arrange
        const { db, userId, playlists, spotify } = await setup();

        // Act
        const queue = await ensurePlaylist(db, spotify, TOKEN, userId, 'queue');
        const favorites = await ensurePlaylist(db, spotify, TOKEN, userId, 'favorites');

        // Assert
        expect(favorites).not.toBe(queue);
        expect([...playlists.values()].map((p) => p.name).sort()).toEqual(['Ratos Bar Favorites', 'Ratos Bar Queue']);
    });

    test('concurrentFirstUsesAgreeOnOnePlaylist', async () => {
        // Arrange
        const { db, userId, spotify } = await setup();

        // Act
        const [a, b] = await Promise.all([
            ensurePlaylist(db, spotify, TOKEN, userId, 'queue'),
            ensurePlaylist(db, spotify, TOKEN, userId, 'queue'),
        ]);

        // Assert
        expect(a).toBe(b);
        const row = await db.prepare('SELECT COUNT(*) AS n FROM user_playlists').first<{ n: number }>();
        expect(row?.n).toBe(1);
    });
});

describe('appendToPlaylist and removeFromPlaylist', () => {
    test('appendsAndRemovesOnTheUsersPlaylist', async () => {
        // Arrange
        const { db, userId, playlists, spotify } = await setup();

        // Act
        await appendToPlaylist(db, spotify, TOKEN, userId, 'favorites', 'spotify:track:a');
        await appendToPlaylist(db, spotify, TOKEN, userId, 'favorites', 'spotify:track:b');
        await removeFromPlaylist(db, spotify, TOKEN, userId, 'favorites', 'spotify:track:a');

        // Assert
        expect([...playlists.values()].map((p) => p.uris)).toEqual([['spotify:track:b']]);
    });

    test('removeDoesNotCreateAPlaylistThatNeverExisted', async () => {
        // Arrange
        const { db, userId, playlists, spotify } = await setup();

        // Act
        await removeFromPlaylist(db, spotify, TOKEN, userId, 'favorites', 'spotify:track:a');

        // Assert
        expect(playlists.size).toBe(0);
    });

    test.each([
        ['append', appendToPlaylist],
        ['remove', removeFromPlaylist],
    ])('%s swallows a Spotify failure and returns false', async (_name, run) => {
        // Arrange
        const { db, userId, spotify } = await setup();
        await appendToPlaylist(db, spotify, TOKEN, userId, 'queue', 'spotify:track:seed');
        const failing = {
            ...spotify,
            addToPlaylist: vi.fn().mockRejectedValue(new SpotifyError('forbidden', 'scope')),
            removeFromPlaylist: vi.fn().mockRejectedValue(new SpotifyError('upstream', 'down')),
        };

        // Act
        const ok = await run(db, failing, TOKEN, userId, 'queue', 'spotify:track:a');

        // Assert
        expect(ok).toBe(false);
    });

    test('anUnexpectedErrorStillPropagates', async () => {
        // Arrange
        const { db, userId, spotify } = await setup();
        const broken = { ...spotify, createPlaylist: vi.fn().mockRejectedValue(new TypeError('bug')) };

        // Act, Assert
        await expect(appendToPlaylist(db, broken, TOKEN, userId, 'queue', 'spotify:track:a')).rejects.toThrow('bug');
    });

    test('reportsTrueOnSuccess', async () => {
        // Arrange
        const { db, userId, spotify } = await setup();

        // Act
        const ok = await appendToPlaylist(db, spotify, TOKEN, userId, 'queue', 'spotify:track:a');

        // Assert
        expect(ok).toBe(true);
    });

    describe('a playlist the user deleted on Spotify', () => {
        const goneWhenMissing = (spotify: ReturnType<typeof createFakeSpotify>, playlists: FakePlaylists) => ({
            ...spotify,
            addToPlaylist: async (token: string, id: string, uri: string) => {
                if (!playlists.has(id)) throw new SpotifyError('not_found', 'no such playlist');

                return spotify.addToPlaylist(token, id, uri);
            },
        });

        test('isRecreatedOnTheNextAppend', async () => {
            // Arrange
            const { db, userId, playlists, spotify } = await setup();
            const provider = goneWhenMissing(spotify, playlists);
            await appendToPlaylist(db, provider, TOKEN, userId, 'queue', 'spotify:track:a');
            const [oldId] = [...playlists.keys()];
            playlists.delete(oldId ?? '');

            // Act
            const ok = await appendToPlaylist(db, provider, TOKEN, userId, 'queue', 'spotify:track:b');

            // Assert
            expect(ok).toBe(true);
            expect([...playlists.values()]).toEqual([{ name: 'Ratos Bar Queue', uris: ['spotify:track:b'] }]);
            const row = await db.prepare('SELECT playlist_id AS id FROM user_playlists').first<{ id: string }>();
            expect(row?.id).toBe([...playlists.keys()][0]);
        });

        test('givesUpWhenTheRetryFailsToo', async () => {
            // Arrange
            const { db, userId, playlists, spotify } = await setup();
            const provider = goneWhenMissing(spotify, playlists);
            await appendToPlaylist(db, provider, TOKEN, userId, 'queue', 'spotify:track:a');
            playlists.clear();
            const alwaysGone = { ...provider, createPlaylist: async () => 'never-stored' };

            // Act
            const ok = await appendToPlaylist(db, alwaysGone, TOKEN, userId, 'queue', 'spotify:track:b');

            // Assert
            expect(ok).toBe(false);
        });
    });
});
