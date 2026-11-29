import { describe, expect, test } from 'vitest';
import { toSnapshot } from '@shared/room/snapshot';
import { Harness, track } from './harness';

describe('toSnapshot', () => {
    test('describesSilentEmptyRoom', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        const snapshot = toSnapshot(room.state, 1);

        // Assert
        expect(snapshot).toEqual({
            me: 1,
            members: [{ userId: 1, name: 'Ana' }],
            booth: [],
            tally: { ups: 0, downs: 0 },
            upVoters: [],
            myQueue: [],
        });
    });

    test('listsOnlyOnlineMembersSortedByName', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Caio');
        room.connect(2, 'Ana');
        room.connect(3, 'Bia');
        room.disconnect(3);

        // Act
        const snapshot = toSnapshot(room.state, 1);

        // Assert
        expect(snapshot.members.map((m) => m.name)).toEqual(['Ana', 'Caio']);
    });

    test('showsNowPlayingTallyAndViewerVote', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.connect(2, 'Bia');
        room.connect(3, 'Caio');
        room.connect(4, 'Duda');
        room.add(1, 'a1');
        room.join(1);
        room.vote(2, 'up');
        room.vote(3, 'up');
        room.vote(4, 'down');

        // Act
        const snapshot = toSnapshot(room.state, 4);

        // Assert
        expect(snapshot.nowPlaying).toEqual({
            playId: room.state.nowPlaying?.playId,
            track: track('a1'),
            djId: 1,
            djName: 'Ana',
            startedAt: room.now,
        });
        expect(snapshot.tally).toEqual({ ups: 2, downs: 1 });
        expect(snapshot.upVoters).toEqual([2, 3]);
        expect(snapshot.myVote).toBe('down');
    });

    test('exposesAvatarsOfMembersAndBoothSeats', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana', 'https://img/ana');
        room.connect(2, 'Bia');
        room.join(1);
        room.disconnect(1);

        // Act
        const snapshot = toSnapshot(room.state, 2);

        // Assert
        expect(snapshot.members).toEqual([{ userId: 2, name: 'Bia' }]);
        expect(snapshot.booth).toEqual([
            { userId: 1, name: 'Ana', online: false, queueLength: 0, avatarUrl: 'https://img/ana' },
        ]);
    });

    test('includesAvatarOnOnlineMembers', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana', 'https://img/ana');

        // Act
        const snapshot = toSnapshot(room.state, 1);

        // Assert
        expect(snapshot.members).toEqual([{ userId: 1, name: 'Ana', avatarUrl: 'https://img/ana' }]);
    });

    test('showsOwnQueueAndOtherDjsQueueLengths', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.connect(2, 'Bia');
        room.add(1, 'a1', 'a2');
        room.add(2, 'b1', 'b2', 'b3');
        room.join(1);
        room.join(2);
        room.disconnect(2);

        // Act
        const snapshot = toSnapshot(room.state, 1);

        // Assert
        expect(snapshot.myQueue).toEqual([track('a2'), track('a1')]);
        expect(snapshot.booth).toEqual([
            { userId: 1, name: 'Ana', online: true, queueLength: 2 },
            { userId: 2, name: 'Bia', online: false, queueLength: 3 },
        ]);
    });

    test('namesUnknownDjByUserId', () => {
        // Arrange
        const room = new Harness();
        room.state = { ...room.state, booth: [9] };

        // Act
        const snapshot = toSnapshot(room.state, 1);

        // Assert
        expect(snapshot.booth).toEqual([{ userId: 9, name: 'User 9', online: false, queueLength: 0 }]);
    });
});
