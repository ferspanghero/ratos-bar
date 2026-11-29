import { describe, expect, test } from 'vitest';
import { playsRepo } from '@api/repos/plays';
import { usersRepo } from '@api/repos/users';
import type { PlayRecord } from '@shared/room/types';
import { track } from '../../shared/room/harness';
import { createTestDb } from '../testdb';

function play(djId: number, ups: number, overrides: Partial<PlayRecord> = {}): PlayRecord {
    return { djId, track: track('t'), startedAt: 1, endedAt: 2, ups, downs: 0, endReason: 'ended', ...overrides };
}

async function seedUsers(db: D1Database, ...names: string[]): Promise<number[]> {
    const ids: number[] = [];
    for (const [i, name] of names.entries()) {
        ids.push((await usersRepo.upsertBySpotifyId(db, { spotifyId: `sp${i}`, displayName: name }, 1)).id);
    }

    return ids;
}

describe('playsRepo', () => {
    test('returnsEmptyLeaderboardWithoutPlays', async () => {
        // Arrange
        const db = createTestDb();
        await seedUsers(db, 'Ana');

        // Act
        const rows = await playsRepo.leaderboard(db);

        // Assert
        expect(rows).toEqual([]);
    });

    test('sumsUpVotesAndCountsPlaysPerDj', async () => {
        // Arrange
        const db = createTestDb();
        const [ana, bia] = (await seedUsers(db, 'Ana', 'Bia')) as [number, number];
        await playsRepo.insert(db, play(ana, 2));
        await playsRepo.insert(db, play(ana, 3, { endReason: 'skipped_vote', downs: 2 }));
        await playsRepo.insert(db, play(bia, 1));

        // Act
        const rows = await playsRepo.leaderboard(db);

        // Assert
        expect(rows).toEqual([
            { userId: ana, displayName: 'Ana', points: 5, plays: 2 },
            { userId: bia, displayName: 'Bia', points: 1, plays: 1 },
        ]);
    });

    test('returnsTheAvatarOfDjsWhoHaveOne', async () => {
        // Arrange
        const db = createTestDb();
        const [ana, bia] = (await seedUsers(db, 'Ana', 'Bia')) as [number, number];
        await db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').bind('https://i.scdn.co/ana', ana).run();
        await playsRepo.insert(db, play(ana, 2));
        await playsRepo.insert(db, play(bia, 1));

        // Act
        const rows = await playsRepo.leaderboard(db);

        // Assert
        expect(rows).toEqual([
            { userId: ana, displayName: 'Ana', avatarUrl: 'https://i.scdn.co/ana', points: 2, plays: 1 },
            { userId: bia, displayName: 'Bia', points: 1, plays: 1 },
        ]);
    });

    test('neverReturnsAStoredAvatarFromAnUnknownHost', async () => {
        // Arrange
        const db = createTestDb();
        const [ana] = (await seedUsers(db, 'Ana')) as [number];
        await db
            .prepare('UPDATE users SET avatar_url = ? WHERE id = ?')
            .bind('http://tracker.example/p.png', ana)
            .run();
        await playsRepo.insert(db, play(ana, 1));

        // Act
        const rows = await playsRepo.leaderboard(db);

        // Assert
        expect(rows).toEqual([{ userId: ana, displayName: 'Ana', points: 1, plays: 1 }]);
    });

    test('breaksPointTiesByPlaysThenName', async () => {
        // Arrange
        const db = createTestDb();
        const [caio, ana, bia] = (await seedUsers(db, 'Caio', 'Ana', 'Bia')) as [number, number, number];
        await playsRepo.insert(db, play(caio, 2));
        await playsRepo.insert(db, play(ana, 2));
        await playsRepo.insert(db, play(bia, 1));
        await playsRepo.insert(db, play(bia, 1));

        // Act
        const rows = await playsRepo.leaderboard(db);

        // Assert
        expect(rows.map((r) => r.displayName)).toEqual(['Bia', 'Ana', 'Caio']);
    });

    test('storesArtistsAsJoinedText', async () => {
        // Arrange
        const db = createTestDb();
        const [ana] = (await seedUsers(db, 'Ana')) as [number];
        const multi = { ...track('m'), artists: ['X', 'Y'] };

        // Act
        await playsRepo.insert(db, play(ana, 0, { track: multi }));

        // Assert
        const row = await db
            .prepare('SELECT artists, track_uri FROM plays')
            .first<{ artists: string; track_uri: string }>();
        expect(row).toEqual({ artists: 'X, Y', track_uri: multi.uri });
    });

    describe('recent', () => {
        test('returnsNothingWithoutPlays', async () => {
            // Arrange
            const db = createTestDb();

            // Act, Assert
            expect(await playsRepo.recent(db, 10)).toEqual([]);
        });

        test('listsNewestFirstWithDjNameAndCounts', async () => {
            // Arrange
            const db = createTestDb();
            const [ana, bia] = (await seedUsers(db, 'Ana', 'Bia')) as [number, number];
            const art = { ...track('a'), imageUrl: 'https://i.scdn.co/a' };
            await playsRepo.insert(db, play(ana, 2, { track: art, endedAt: 100, downs: 1 }));
            await playsRepo.insert(db, play(bia, 0, { track: track('b'), endedAt: 300, endReason: 'skipped_dj' }));

            // Act
            const rows = await playsRepo.recent(db, 10);

            // Assert
            expect(rows).toEqual([
                {
                    id: 2,
                    trackName: 'Song b',
                    artists: 'Artist b',
                    djId: bia,
                    djName: 'Bia',
                    endedAt: 300,
                    ups: 0,
                    downs: 0,
                    endReason: 'skipped_dj',
                },
                {
                    id: 1,
                    trackName: 'Song a',
                    artists: 'Artist a',
                    imageUrl: 'https://i.scdn.co/a',
                    djId: ana,
                    djName: 'Ana',
                    endedAt: 100,
                    ups: 2,
                    downs: 1,
                    endReason: 'ended',
                },
            ]);
        });

        test('respectsTheLimit', async () => {
            // Arrange
            const db = createTestDb();
            const [ana] = (await seedUsers(db, 'Ana')) as [number];
            for (let i = 1; i <= 3; i++) await playsRepo.insert(db, play(ana, 0, { endedAt: i }));

            // Act
            const rows = await playsRepo.recent(db, 2);

            // Assert
            expect(rows.map((r) => r.endedAt)).toEqual([3, 2]);
        });
    });
});
