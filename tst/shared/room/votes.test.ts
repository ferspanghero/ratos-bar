import { describe, expect, test } from 'vitest';
import { Harness } from './harness';

/** DJ 1 playing, with `listeners` extra connected members (ids 2..listeners+1). */
function playingRoom(listeners: number): Harness {
    const room = new Harness();
    room.connect(1, 'Ana');
    for (let i = 0; i < listeners; i++) room.connect(i + 2);
    room.add(1, 'a1', 'a2');
    room.join(1);

    return room;
}

describe('votes', () => {
    test('recordsVoteOnCurrentTrack', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        const result = room.vote(2, 'up');

        // Assert
        expect(room.state.votes).toEqual({ '2': 'up' });
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('changesExistingVote', () => {
        // Arrange
        const room = playingRoom(2);
        room.vote(2, 'up');

        // Act
        room.vote(2, 'down');

        // Assert
        expect(room.state.votes).toEqual({ '2': 'down' });
    });

    test('clearsVoteWithNull', () => {
        // Arrange
        const room = playingRoom(1);
        room.vote(2, 'up');

        // Act
        room.vote(2, null);

        // Assert
        expect(room.state.votes).toEqual({});
    });

    test('rejectsVoteFromCurrentDj', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        const result = room.vote(1, 'up');

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
    });

    test('rejectsVoteWhenNothingPlays', () => {
        // Arrange
        const room = new Harness();
        room.connect(2);

        // Act
        const result = room.vote(2, 'up');

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
    });

    test('rejectsVoteFromOfflineMember', () => {
        // Arrange
        const room = playingRoom(1);
        room.disconnect(2);

        // Act
        const result = room.vote(2, 'up');

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
    });

    test.each([
        { listeners: 1, downs: 1, skipped: true },
        { listeners: 2, downs: 1, skipped: false },
        { listeners: 2, downs: 2, skipped: true },
        { listeners: 3, downs: 1, skipped: false },
        { listeners: 3, downs: 2, skipped: true },
        { listeners: 4, downs: 2, skipped: false },
        { listeners: 4, downs: 3, skipped: true },
    ])('with $listeners listeners and $downs downs, skipped is $skipped', ({ listeners, downs, skipped }) => {
        // Arrange
        const room = playingRoom(listeners);

        // Act
        for (let i = 0; i < downs; i++) room.vote(i + 2, 'down');

        // Assert
        expect(room.playingId()).toBe(skipped ? 'a2' : 'a1');
    });

    test('recordsVoteSkipWithReasonAndAnnouncement', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        room.vote(2, 'down');

        // Assert
        const plays = room.last.effects.flatMap((e) => (e.type === 'recordPlay' ? [e.play] : []));
        expect(plays).toEqual([expect.objectContaining({ endReason: 'skipped_vote', downs: 1 })]);
        const texts = room.last.effects.flatMap((e) => (e.type === 'chat' ? [e.message.text] : []));
        expect(texts).toContain('Skipped by vote');
    });

    test('ignoresDownVotesFromMembersWhoDisconnected', () => {
        // Arrange
        const room = playingRoom(3);
        room.vote(2, 'down');
        room.disconnect(2);

        // Act
        room.vote(3, 'down');

        // Assert
        expect(room.playingId()).toBe('a1');
    });

    test('rejectsVoteForTrackThatAlreadyEnded', () => {
        // Arrange
        const room = playingRoom(2);
        const oldPlay = room.currentPlayId();
        room.skip(1);

        // Act
        const result = room.vote(2, 'down', oldPlay);

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
        expect(room.state.votes).toEqual({});
    });

    test('skipsWhenListenerLeavesAndRemainingDownsFormMajority', () => {
        // Arrange
        const room = playingRoom(4);
        room.vote(2, 'down');
        room.vote(3, 'down');

        // Act
        const result = room.disconnect(5);

        // Assert
        expect(room.playingId()).toBe('a2');
        const plays = result.effects.flatMap((e) => (e.type === 'recordPlay' ? [e.play] : []));
        expect(plays).toEqual([expect.objectContaining({ endReason: 'skipped_vote' })]);
    });

    test('doesNotSkipWhenLeavingListenerKeepsTie', () => {
        // Arrange
        const room = playingRoom(4);
        room.vote(2, 'down');
        room.vote(3, 'up');

        // Act
        room.disconnect(4);

        // Assert
        expect(room.playingId()).toBe('a1');
    });

    test('doesNotSkipWhenEveryListenerLeaves', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        room.disconnect(2);

        // Assert
        expect(room.playingId()).toBe('a1');
    });

    test('countsUpVotesTowardPointsWhenSkippedByVote', () => {
        // Arrange
        const room = playingRoom(3);
        room.vote(2, 'up');
        room.vote(3, 'down');

        // Act
        room.vote(4, 'down');

        // Assert
        const plays = room.last.effects.flatMap((e) => (e.type === 'recordPlay' ? [e.play] : []));
        expect(plays).toEqual([expect.objectContaining({ ups: 1, downs: 2 })]);
    });
});

describe('DJ skip', () => {
    test('currentDjSkipsOwnTrack', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        room.skip(1);

        // Assert
        expect(room.playingId()).toBe('a2');
        const plays = room.last.effects.flatMap((e) => (e.type === 'recordPlay' ? [e.play] : []));
        expect(plays).toEqual([expect.objectContaining({ endReason: 'skipped_dj' })]);
        const texts = room.last.effects.flatMap((e) => (e.type === 'chat' ? [e.message.text] : []));
        expect(texts).toContain('Ana skipped the track');
    });

    test('rejectsRepeatedSkipForTrackThatAlreadyEnded', () => {
        // Arrange
        const room = playingRoom(1);
        const first = room.currentPlayId();
        room.skip(1);

        // Act
        const result = room.skip(1, first);

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
        expect(room.playingId()).toBe('a2');
    });

    test('rejectsSkipFromNonDj', () => {
        // Arrange
        const room = playingRoom(1);

        // Act
        const result = room.skip(2);

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
        expect(room.playingId()).toBe('a1');
    });

    test('rejectsSkipWhenNothingPlays', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.skip(1);

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
    });
});
