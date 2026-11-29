import { describe, expect, test } from 'vitest';
import { starredRepo } from '@api/repos/starred';
import { usersRepo } from '@api/repos/users';
import { track } from '../../shared/room/harness';
import { createTestDb } from '../testdb';

async function seedUser(db: D1Database, spotifyId = 'sp1'): Promise<number> {
    return (await usersRepo.upsertBySpotifyId(db, { spotifyId, displayName: spotifyId }, 1)).id;
}

describe('starredRepo', () => {
    test('listsNothingForAUserWhoStarredNothing', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db);

        // Act, Assert
        expect(await starredRepo.list(db, ana)).toEqual([]);
    });

    test('keepsTheWholeTrackIncludingItsCoverArt', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db);
        const full = { ...track('a'), imageUrl: 'https://i.scdn.co/a' };

        // Act
        await starredRepo.add(db, ana, full, 10);

        // Assert
        expect(await starredRepo.list(db, ana)).toEqual([full]);
    });

    test('reportsWhetherTheStarWasNew', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db);

        // Act
        const first = await starredRepo.add(db, ana, track('a'), 10);
        const again = await starredRepo.add(db, ana, track('a'), 20);

        // Assert
        expect(first).toBe(true);
        expect(again).toBe(false);
        expect(await starredRepo.list(db, ana)).toHaveLength(1);
    });

    test('listsNewestStarFirst', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db);
        await starredRepo.add(db, ana, track('a'), 10);
        await starredRepo.add(db, ana, track('b'), 30);
        await starredRepo.add(db, ana, track('c'), 20);

        // Act
        const ids = (await starredRepo.list(db, ana)).map((t) => t.id);

        // Assert
        expect(ids).toEqual(['b', 'c', 'a']);
    });

    test('keepsEachUsersListSeparate', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db, 'sp1');
        const bia = await seedUser(db, 'sp2');

        // Act
        await starredRepo.add(db, ana, track('a'), 10);
        await starredRepo.add(db, bia, track('a'), 10);
        await starredRepo.remove(db, ana, 'a');

        // Assert
        expect(await starredRepo.list(db, ana)).toEqual([]);
        expect(await starredRepo.list(db, bia)).toHaveLength(1);
    });

    test('removeReportsWhetherAnythingWasStarred', async () => {
        // Arrange
        const db = createTestDb();
        const ana = await seedUser(db);
        await starredRepo.add(db, ana, track('a'), 10);

        // Act
        const first = await starredRepo.remove(db, ana, 'a');
        const again = await starredRepo.remove(db, ana, 'a');

        // Assert
        expect(first).toBe(true);
        expect(again).toBe(false);
    });
});
