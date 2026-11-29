import { describe, expect, test } from 'vitest';
import { RoomCore } from '@api/room/room-core';
import { usersRepo } from '@api/repos/users';
import { playsRepo } from '@api/repos/plays';
import type { RoomState } from '@shared/room/types';
import { track } from '../../shared/room/harness';
import { createTestDb } from '../testdb';
import { FakeHost, FakeSocket } from './fake-host';

type Setup = { host: FakeHost; db: D1Database; core: RoomCore; clock: { now: number }; ana: number; bia: number };

async function setup(db: D1Database = createTestDb(), host = new FakeHost()): Promise<Setup> {
    const ana = (await usersRepo.upsertBySpotifyId(db, { spotifyId: 'a', displayName: 'Ana' }, 0)).id;
    const bia = (await usersRepo.upsertBySpotifyId(db, { spotifyId: 'b', displayName: 'Bia' }, 0)).id;
    const clock = { now: 10_000 };
    let ids = 0;
    const core = new RoomCore({ host, db, now: () => clock.now, newId: () => `id${++ids}`, random: () => 0 });

    return { host, db, core, clock, ana, bia };
}

function newCore(s: Setup): RoomCore {
    let ids = 100;

    return new RoomCore({ host: s.host, db: s.db, now: () => s.clock.now, newId: () => `id${++ids}`, random: () => 0 });
}

function playIdOf(ws: FakeSocket): string {
    return ws.last('snapshot')?.room.nowPlaying?.playId ?? 'none';
}

async function openSocket(s: Setup, userId: number, name: string, core = s.core): Promise<FakeSocket> {
    const ws = new FakeSocket();
    await core.open(ws, { userId, name });

    return ws;
}

describe('RoomCore.open', () => {
    test('sendsHistoryAndSnapshotToNewSocket', async () => {
        // Arrange
        const s = await setup();

        // Act
        const ws = await openSocket(s, s.ana, 'Ana');

        // Assert
        expect(ws.last('chat.history')).toEqual({ type: 'chat.history', serverNow: 10_000, messages: [] });
        expect(ws.last('snapshot')?.room).toMatchObject({ me: s.ana, members: [{ userId: s.ana, name: 'Ana' }] });
    });

    test('tellsExistingMembersAboutNewcomer', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');

        // Act
        await openSocket(s, s.bia, 'Bia');

        // Assert
        expect(anaWs.last('snapshot')?.room.members.map((m) => m.name)).toEqual(['Ana', 'Bia']);
        expect(anaWs.last('snapshot')?.room.me).toBe(s.ana);
    });
});

describe('RoomCore avatars', () => {
    test('sharesAvatarWithEveryoneInTheRoom', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = new FakeSocket();

        // Act
        await s.core.open(biaWs, { userId: s.bia, name: 'Bia', avatarUrl: 'https://img/bia' });

        // Assert
        const members = anaWs.last('snapshot')?.room.members;
        expect(members).toEqual([
            { userId: s.ana, name: 'Ana' },
            { userId: s.bia, name: 'Bia', avatarUrl: 'https://img/bia' },
        ]);
    });
});

describe('RoomCore stored state without avatars', () => {
    test('loadsMembersStoredBeforeAvatarsExistedAndAddsAvatarsOnReconnect', async () => {
        // Arrange
        const s = await setup();
        const first = await openSocket(s, s.ana, 'Ana');
        await s.core.close(first);
        const reloaded = newCore(s);

        // Act
        const ws = new FakeSocket();
        await reloaded.open(ws, { userId: s.ana, name: 'Ana', avatarUrl: 'https://i.scdn.co/ana' });

        // Assert
        expect(ws.last('snapshot')?.room.members).toEqual([
            { userId: s.ana, name: 'Ana', avatarUrl: 'https://i.scdn.co/ana' },
        ]);
    });
});

describe('RoomCore queue bulk actions', () => {
    test('shufflesTheSendersQueueOnRequest', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        for (const id of ['a', 'b', 'c']) await s.core.queueAdd(s.ana, track(id));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'queue.shuffle' }));

        // Assert
        expect(anaWs.last('snapshot')?.room.myQueue.map((t) => t.id)).toEqual(['b', 'c', 'a']);
    });

    test('emptiesTheSendersQueueOnRequest', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a'));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'queue.clear' }));

        // Assert
        expect(anaWs.last('snapshot')?.room.myQueue).toEqual([]);
    });
});

describe('RoomCore.message', () => {
    test('fansChatOutToEverySocket', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'hello' }));

        // Assert
        for (const ws of [anaWs, biaWs]) {
            expect(ws.last('chat')?.message).toMatchObject({ kind: 'user', userId: s.ana, text: 'hello' });
        }
    });

    test('repliesOnlyToSenderForMalformedFrame', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        const biaBefore = biaWs.sent.length;

        // Act
        await s.core.message(anaWs, '{oops');

        // Assert
        expect(anaWs.last('error')).toMatchObject({ code: 'VALIDATION' });
        expect(biaWs.sent).toHaveLength(biaBefore);
    });

    test('repliesWithReducerRejection', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'vote', playId: 'none', value: 'up' }));

        // Assert
        expect(anaWs.last('error')).toMatchObject({ code: 'CONFLICT', message: 'nothing is playing' });
    });

    test('ignoresClientClaimedIdentity', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await openSocket(s, s.bia, 'Bia');

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'hi', userId: s.bia }));

        // Assert
        expect(anaWs.last('chat')?.message.userId).toBe(s.ana);
    });
});

describe('RoomCore playback', () => {
    test('schedulesAlarmWhenTrackStarts', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Assert
        expect(anaWs.last('snapshot')?.room.nowPlaying?.track.id).toBe('a');
        expect(s.host.alarmAt).toBe(15_000);
    });

    test('alarmEndsTrackRecordsPlayAndStartsNext', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.queueAdd(s.ana, track('b', 5_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));
        s.clock.now = 15_000;

        // Act
        await s.core.alarm();

        // Assert
        expect(anaWs.last('snapshot')?.room.nowPlaying?.track.id).toBe('b');
        expect(await playsRepo.leaderboard(s.db)).toEqual([{ userId: s.ana, displayName: 'Ana', points: 0, plays: 1 }]);
    });

    test('rearmsAlarmThatFiresBeforeTrackEnds', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));
        s.host.alarmAt = undefined;
        s.clock.now = 12_000;

        // Act
        await s.core.alarm();

        // Assert
        expect(anaWs.last('snapshot')?.room.nowPlaying?.track.id).toBe('a');
        expect(s.host.alarmAt).toBe(15_000);
    });

    test('schedulesNextAlarmBeforeRecordingFinishedPlay', async () => {
        // Arrange
        const db = createTestDb();
        const host = new FakeHost();
        const alarmAtInsert: (number | undefined)[] = [];
        const watching = {
            prepare: (sql: string) => {
                if (sql.includes('INSERT INTO plays')) alarmAtInsert.push(host.alarmAt);

                return db.prepare(sql);
            },
        } as unknown as D1Database;
        const s = await setup(watching, host);
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.queueAdd(s.ana, track('b', 7_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'skip', playId: playIdOf(anaWs) }));

        // Assert
        expect(alarmAtInsert).toEqual([10_000 + 7_000]);
    });

    test('announcesLeaderboardChangeAfterPlayIsRecorded', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'skip', playId: playIdOf(anaWs) }));

        // Assert
        expect(anaWs.messages().at(-1)).toEqual({ type: 'leaderboard', serverNow: 10_000 });
    });

    test('ignoresAlarmWithNothingScheduled', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const before = anaWs.sent.length;

        // Act
        await s.core.alarm();

        // Assert
        expect(anaWs.sent).toHaveLength(before);
    });

    test('retriesFailedPlayRecordOnce', async () => {
        // Arrange
        const db = createTestDb();
        let failures = 1;
        const flaky = {
            prepare: (sql: string) => {
                if (sql.includes('INSERT INTO plays') && failures-- > 0) throw new Error('D1 hiccup');

                return db.prepare(sql);
            },
        } as unknown as D1Database;
        const s = await setup(flaky);
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'skip', playId: playIdOf(anaWs) }));

        // Assert
        expect(await playsRepo.leaderboard(db)).toHaveLength(1);
    });

    test('keepsRoomRunningWhenPlayRecordKeepsFailing', async () => {
        // Arrange
        const db = createTestDb();
        const broken = {
            prepare: (sql: string) => {
                if (sql.includes('INSERT INTO plays')) throw new Error('D1 down');

                return db.prepare(sql);
            },
        } as unknown as D1Database;
        const s = await setup(broken);
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a', 5_000));
        await s.core.queueAdd(s.ana, track('b', 5_000));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'skip', playId: playIdOf(anaWs) }));

        // Assert
        expect(anaWs.last('snapshot')?.room.nowPlaying?.track.id).toBe('b');
    });
});

describe('RoomCore.queueAdd', () => {
    test('returnsReducerErrorForDuplicate', async () => {
        // Arrange
        const s = await setup();
        await s.core.queueAdd(s.ana, track('a'));

        // Act
        const error = await s.core.queueAdd(s.ana, track('a'));

        // Assert
        expect(error).toMatchObject({ code: 'CONFLICT' });
    });

    test('updatesOwnersSnapshot', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');

        // Act
        const error = await s.core.queueAdd(s.ana, track('a'));

        // Assert
        expect(error).toBeUndefined();
        expect(anaWs.last('snapshot')?.room.myQueue.map((t) => t.id)).toEqual(['a']);
    });
});

describe('RoomCore.close', () => {
    test('marksUserOfflineForOthers', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        s.host.drop(biaWs);

        // Act
        await s.core.close(biaWs);

        // Assert
        expect(anaWs.last('snapshot')?.room.members.map((m) => m.name)).toEqual(['Ana']);
    });

    test('skipsSocketsThatAreNoLongerOpen', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        biaWs.closed = true;
        const attempts = biaWs.sendAttempts;

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'anyone?' }));

        // Assert
        expect(biaWs.sendAttempts).toBe(attempts);
    });

    test('countsEachClosedSocketOnlyOnce', async () => {
        // Arrange
        const s = await setup();
        await openSocket(s, s.ana, 'Ana');
        const second = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        s.host.drop(second);
        await s.core.close(second);

        // Act
        await s.core.close(second);

        // Assert
        expect(biaWs.last('snapshot')?.room.members.map((m) => m.name)).toEqual(['Ana', 'Bia']);
    });

    test('keepsBroadcastingWhenOneSocketIsDead', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        biaWs.closed = true;

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'still here' }));

        // Assert
        expect(anaWs.last('chat')?.message.text).toBe('still here');
    });
});

describe('RoomCore persistence', () => {
    test('storesChatSeparatelyFromRoomState', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');

        // Act
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'saved' }));

        // Assert
        expect(s.host.data.get('room')).not.toHaveProperty('chat');
        expect(s.host.data.get('chat')).toEqual([expect.objectContaining({ text: 'saved' })]);
    });

    test('reloadsStateAfterRestart', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a'));
        await s.core.message(anaWs, JSON.stringify({ type: 'chat', text: 'remember me' }));
        const restarted = newCore(s);

        // Act
        const ws2 = await openSocket(s, s.ana, 'Ana', restarted);

        // Assert
        expect(ws2.last('chat.history')?.messages.map((m) => m.text)).toEqual(['remember me']);
        expect(ws2.last('snapshot')?.room.myQueue.map((t) => t.id)).toEqual(['a']);
    });

    test('rebuildsConnectionCountsFromOpenSocketsAfterWake', async () => {
        // Arrange
        const s = await setup();
        const stale: Partial<RoomState> = {
            members: {
                [String(s.ana)]: { userId: s.ana, name: 'Ana', connections: 3 },
                [String(s.bia)]: { userId: s.bia, name: 'Bia', connections: 2 },
            },
            booth: [],
            turn: -1,
            queues: {},
            votes: {},
            missedTurns: {},
        };
        await s.host.storage.put('room', stale);
        const survivor = new FakeSocket();
        survivor.serializeAttachment({ userId: s.ana, name: 'Ana' });
        s.host.sockets = [survivor];
        const woke = newCore(s);

        // Act
        await woke.message(survivor, JSON.stringify({ type: 'chat', text: 'awake' }));
        await woke.close(survivor);

        // Assert
        const room = (await s.host.storage.get<RoomState>('room'))!;
        expect(room.members[String(s.ana)]?.connections).toBe(0);
        expect(room.members[String(s.bia)]?.connections).toBe(0);
    });

    test('closingFirstEventAfterWakeLeavesClosedSocketUncounted', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');
        const woke = newCore(s);

        // Act
        await woke.close(biaWs);

        // Assert
        const room = (await s.host.storage.get<RoomState>('room'))!;
        expect(room.members[String(s.bia)]?.connections).toBe(0);
        expect(room.members[String(s.ana)]?.connections).toBe(1);
        expect(anaWs.last('snapshot')?.room.members.map((m) => m.name)).toEqual(['Ana']);
    });
});

describe('RoomCore.kick', () => {
    test('closesOnlyThatUsersSockets', async () => {
        // Arrange
        const s = await setup();
        const anaLaptop = await openSocket(s, s.ana, 'Ana');
        const anaPhone = await openSocket(s, s.ana, 'Ana');
        const biaWs = await openSocket(s, s.bia, 'Bia');

        // Act
        s.core.kick(s.ana);

        // Assert
        expect([anaLaptop.closeCode, anaPhone.closeCode, biaWs.closeCode]).toEqual([4001, 4001, undefined]);
    });
});

describe('RoomCore.reset', () => {
    test('clearsStoredStateAlarmAndClosesSockets', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.ana, track('a'));
        await s.core.message(anaWs, JSON.stringify({ type: 'booth.join' }));

        // Act
        await s.core.reset();

        // Assert
        expect(s.host.data.size).toBe(0);
        expect(s.host.alarmAt).toBeUndefined();
        expect(anaWs.closeCode).toBe(1012);
    });

    test('startsFreshRoomForNextSocketAfterReset', async () => {
        // Arrange
        const s = await setup();
        const anaWs = await openSocket(s, s.ana, 'Ana');
        await s.core.queueAdd(s.bia, track('a'));
        await s.core.reset();
        s.host.drop(anaWs);

        // Act
        const fresh = await openSocket(s, s.bia, 'Bia');

        // Assert
        expect(fresh.last('snapshot')?.room).toMatchObject({ booth: [], myQueue: [] });
    });
});
