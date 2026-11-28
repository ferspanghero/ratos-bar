import { describe, expect, test } from 'vitest';
import { usersRepo } from '@api/repos/users';
import { createTestDb } from '../testdb';

describe('usersRepo', () => {
    test('createsUserOnFirstUpsert', async () => {
        // Arrange
        const db = createTestDb();

        // Act
        const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana', avatarUrl: 'http://a' }, 10);

        // Assert
        expect(user).toEqual({
            id: expect.any(Number),
            spotifyId: 'sp1',
            displayName: 'Ana',
            avatarUrl: 'http://a',
            sessionVersion: 0,
        });
    });

    test('updatesProfileAndKeepsIdOnRepeatUpsert', async () => {
        // Arrange
        const db = createTestDb();
        const first = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 10);

        // Act
        const second = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana Paula' }, 20);

        // Assert
        expect(second).toEqual({ id: first.id, spotifyId: 'sp1', displayName: 'Ana Paula', sessionVersion: 0 });
    });

    test('keepsDistinctUsersForDistinctSpotifyIds', async () => {
        // Arrange
        const db = createTestDb();
        const a = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Same' }, 10);

        // Act
        const b = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp2', displayName: 'Same' }, 10);

        // Assert
        expect(b.id).not.toBe(a.id);
    });

    test('findsUserById', async () => {
        // Arrange
        const db = createTestDb();
        const created = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 10);

        // Act
        const found = await usersRepo.findById(db, created.id);

        // Assert
        expect(found).toEqual(created);
    });

    test('returnsUndefinedForUnknownId', async () => {
        // Arrange
        const db = createTestDb();

        // Act
        const found = await usersRepo.findById(db, 404);

        // Assert
        expect(found).toBeUndefined();
    });

    test('bumpsSessionVersion', async () => {
        // Arrange
        const db = createTestDb();
        const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 10);

        // Act
        await usersRepo.bumpSessionVersion(db, user.id);
        await usersRepo.bumpSessionVersion(db, user.id);

        // Assert
        expect((await usersRepo.findById(db, user.id))?.sessionVersion).toBe(2);
    });

    test('keepsSessionVersionAcrossSignIns', async () => {
        // Arrange
        const db = createTestDb();
        const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 10);
        await usersRepo.bumpSessionVersion(db, user.id);

        // Act
        const again = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 20);

        // Assert
        expect(again.sessionVersion).toBe(1);
    });
});
