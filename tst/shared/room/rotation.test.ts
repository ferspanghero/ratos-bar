import { describe, expect, test } from 'vitest';
import type { PlayRecord } from '@shared/room/types';
import { Harness } from './harness';

function recordedPlays(room: Harness): PlayRecord[] {
    return room.last.effects.flatMap((e) => (e.type === 'recordPlay' ? [e.play] : []));
}

/** Two connected DJs (1 then 2) in the booth, each with a queue; DJ 1's first track playing. */
function twoDjRoom(): Harness {
    const room = new Harness();
    room.connect(1, 'Ana');
    room.connect(2, 'Bia');
    room.add(1, 'a1', 'a2', 'a3');
    room.add(2, 'b1', 'b2', 'b3');
    room.join(1);
    room.join(2);

    return room;
}

describe('starting playback', () => {
    test('startsTopTrackWhenDjJoinsWithQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a', 'b');

        // Act
        const result = room.join(1);

        // Assert
        expect(room.state.nowPlaying).toMatchObject({ djId: 1, startedAt: room.now });
        expect(room.playingId()).toBe('a');
        expect(result.effects).toContainEqual({ type: 'scheduleAlarm', at: room.now + 180_000 });
    });

    test('movesThePlayedTrackToTheBottomOfTheQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a', 'b', 'c');

        // Act
        room.join(1);

        // Assert
        expect(room.playingId()).toBe('a');
        expect(room.queueIds(1)).toEqual(['b', 'c', 'a']);
    });

    test('aSingleTrackQueueKeepsItsTrackAndReplaysIt', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a');

        // Act
        room.join(1);
        room.alarm();

        // Assert
        expect(room.queueIds(1)).toEqual(['a']);
        expect(room.playingId()).toBe('a');
        expect(room.state.nowPlaying?.playId).not.toBe('none');
    });

    test('aSoloDjCyclesThroughTheQueueInOrder', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a', 'b', 'c');
        room.join(1);

        // Act
        const played = [room.playingId()];
        for (let i = 0; i < 4; i++) {
            room.alarm();
            played.push(room.playingId());
        }

        // Assert
        expect(played).toEqual(['a', 'b', 'c', 'a', 'b']);
    });

    test('announcesNowPlayingInChat', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a');

        // Act
        room.join(1);

        // Assert
        const texts = room.last.effects.flatMap((e) => (e.type === 'chat' ? [e.message.text] : []));
        expect(texts).toContain('Now playing: Song a by Artist a (DJ: Ana)');
    });

    test('staysSilentWhenDjJoinsWithEmptyQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        room.join(1);

        // Assert
        expect(room.state.nowPlaying).toBeUndefined();
    });

    test('resumesAutomaticallyWhenSilentDjAddsTrack', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.join(1);

        // Act
        room.add(1, 'a');

        // Assert
        expect(room.playingId()).toBe('a');
    });

    test('doesNotStartForQueueOutsideBooth', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        room.add(1, 'a');

        // Assert
        expect(room.state.nowPlaying).toBeUndefined();
    });

    test('skipsConnectedDjWithEmptyQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.connect(2);
        room.join(1);
        room.add(2, 'b');

        // Act
        room.join(2);

        // Assert
        expect(room.state.nowPlaying?.djId).toBe(2);
    });

    test('startsWhenOfflineDjWithQueueReconnects', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a', 'b');
        room.join(1);
        room.disconnect(1);
        room.alarm();

        // Act
        room.connect(1);

        // Assert
        expect(room.playingId()).toBe('b');
    });
});

describe('rotation', () => {
    test('rotatesBetweenDjsOnTrackEnd', () => {
        // Arrange
        const room = twoDjRoom();
        const played: (string | undefined)[] = [room.playingId()];

        // Act
        for (let i = 0; i < 3; i++) {
            room.alarm();
            played.push(room.playingId());
        }

        // Assert
        expect(played).toEqual(['a1', 'b1', 'a2', 'b2']);
    });

    test('soloDjPlaysThroughOwnQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a', 'b');
        room.join(1);

        // Act
        room.alarm();

        // Assert
        expect(room.playingId()).toBe('b');
    });

    test('goesSilentWhenNoDjIsEligible', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a');
        room.join(1);
        room.apply({ type: 'queueClear', userId: 1 });

        // Act
        room.alarm();

        // Assert
        expect(room.state.nowPlaying).toBeUndefined();
        expect(room.effectTypes()).toContain('broadcast');
    });

    test('recordsFinishedPlayWithVotes', () => {
        // Arrange
        const room = twoDjRoom();
        room.connect(3);
        room.vote(2, 'up');
        room.vote(3, 'down');
        const startedAt = room.now;

        // Act
        room.alarm();

        // Assert
        expect(room.now).toBe(startedAt + 180_000);
        expect(recordedPlays(room)).toEqual([
            expect.objectContaining({ djId: 1, startedAt, endedAt: room.now, ups: 1, downs: 1, endReason: 'ended' }),
        ]);
    });

    test('resetsVotesWhenTrackChanges', () => {
        // Arrange
        const room = twoDjRoom();
        room.vote(2, 'up');

        // Act
        room.alarm();

        // Assert
        expect(room.state.votes).toEqual({});
    });

    test('skipsTheTrackAndStartsTheNextDjWhenThePlayingDjLeaves', () => {
        // Arrange
        const room = twoDjRoom();
        const firstPlayId = room.state.nowPlaying?.playId;

        // Act
        const result = room.leave(1);

        // Assert
        expect(room.playingId()).toBe('b1');
        expect(room.state.nowPlaying?.playId).not.toBe(firstPlayId);
        expect(room.state.booth).toEqual([2]);
        expect(recordedPlays(room)).toEqual([expect.objectContaining({ djId: 1, endReason: 'skipped_dj' })]);
        expect(result.effects.filter((e) => e.type === 'scheduleAlarm')).toHaveLength(1);
        const texts = result.effects.flatMap((e) => (e.type === 'chat' ? [e.message.text] : []));
        expect(texts).toEqual(['Ana left the booth', expect.stringContaining('Now playing: Song b1')]);
    });

    test('goesSilentWhenTheOnlyDjLeavesMidTrack', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a1', 'a2');
        room.join(1);

        // Act
        room.leave(1);

        // Assert
        expect(room.state.nowPlaying).toBeUndefined();
        expect(recordedPlays(room)).toHaveLength(1);
        expect(room.state.queues['1']).toHaveLength(2);
    });

    test('doesNotInterruptTheTrackWhenAnotherDjLeaves', () => {
        // Arrange
        const room = twoDjRoom();
        const playId = room.state.nowPlaying?.playId;

        // Act
        const result = room.leave(2);

        // Assert
        expect(room.state.nowPlaying?.playId).toBe(playId);
        expect(recordedPlays(room)).toEqual([]);
        expect(result.effects.some((e) => e.type === 'scheduleAlarm')).toBe(false);
    });

    test('theNextDjStartsFromTheirTurnPointerAfterTheLeavingDjIsRemoved', () => {
        // Arrange
        const room = twoDjRoom();
        room.connect(3);
        room.add(3, 'c1');
        room.join(3);
        room.alarm();
        // DJ 2 is playing (booth 1, 2, 3).

        // Act
        room.leave(2);

        // Assert
        expect(room.state.nowPlaying?.djId).toBe(3);
        expect(room.state.booth).toEqual([1, 3]);
        room.alarm();
        expect(room.state.nowPlaying?.djId).toBe(1);
    });

    test('keepsRotationOrderWhenEarlierDjLeaves', () => {
        // Arrange
        const room = twoDjRoom();
        room.connect(3);
        room.add(3, 'c1');
        room.join(3);
        room.alarm();
        // DJ 2 is now playing; DJ 1 (before them in the booth) leaves.
        room.leave(1);

        // Act
        room.alarm();

        // Assert
        expect(room.state.nowPlaying?.djId).toBe(3);
    });

    test('keepsPlayingWhenDjDisconnectsMidTrack', () => {
        // Arrange
        const room = twoDjRoom();

        // Act
        room.disconnect(1);

        // Assert
        expect(room.playingId()).toBe('a1');
    });
});

describe('offline DJs', () => {
    test('skipsOfflineDjAndCountsMissedTurn', () => {
        // Arrange
        const room = twoDjRoom();
        room.disconnect(2);

        // Act
        room.alarm();

        // Assert
        expect(room.state.nowPlaying?.djId).toBe(1);
        expect(room.state.missedTurns['2']).toBe(1);
    });

    test('removesDjFromBoothAfterTwoMissedTurns', () => {
        // Arrange
        const room = twoDjRoom();
        room.disconnect(2);
        room.alarm();

        // Act
        room.alarm();

        // Assert
        expect(room.state.booth).toEqual([1]);
        expect(room.queueIds(2)).toEqual(['b1', 'b2', 'b3']);
        const texts = room.last.effects.flatMap((e) => (e.type === 'chat' ? [e.message.text] : []));
        expect(texts).toContain('Bia was removed from the booth (offline)');
    });

    test('resetsMissedTurnsAfterSuccessfulTurn', () => {
        // Arrange
        const room = twoDjRoom();
        room.disconnect(2);
        room.alarm();
        room.connect(2);

        // Act
        room.alarm();

        // Assert
        expect(room.state.nowPlaying?.djId).toBe(2);
        expect(room.state.missedTurns['2'] ?? 0).toBe(0);
    });

    test('doesNotCountMissedTurnWhenNobodyPlays', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.connect(2);
        room.add(1, 'a');
        room.add(2, 'b');
        room.join(1);
        room.join(2);
        room.disconnect(2);
        room.disconnect(1);

        // Act
        room.alarm();

        // Assert
        expect(room.state.nowPlaying).toBeUndefined();
        expect(room.state.booth).toEqual([1, 2]);
        expect(room.state.missedTurns).toEqual({});
    });

    test('resetsMissedTurnsOnRejoin', () => {
        // Arrange
        const room = twoDjRoom();
        room.disconnect(2);
        room.alarm();
        room.connect(2);
        room.leave(2);

        // Act
        room.join(2);

        // Assert
        expect(room.state.missedTurns['2'] ?? 0).toBe(0);
    });
});

describe('alarm', () => {
    test('reschedulesEarlyAlarmWithoutEndingTrack', () => {
        // Arrange
        const room = twoDjRoom();
        const before = room.state;
        room.now += 1_000;

        // Act
        const result = room.apply({ type: 'alarm' });

        // Assert
        expect(result.state).toBe(before);
        expect(result.effects).toEqual([{ type: 'scheduleAlarm', at: before.nowPlaying!.startedAt + 180_000 }]);
    });

    test('endsTrackWhenAlarmFiresExactlyAtTrackEnd', () => {
        // Arrange
        const room = twoDjRoom();
        room.now += 180_000;

        // Act
        room.apply({ type: 'alarm' });

        // Assert
        expect(room.playingId()).toBe('b1');
    });

    test('ignoresAlarmWhenSilent', () => {
        // Arrange
        const room = new Harness();

        // Act
        const result = room.alarm();

        // Assert
        expect(result.effects).toEqual([]);
    });
});
