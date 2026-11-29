import { describe, expect, test } from 'vitest';
import { QUEUE_MAX } from '@shared/room/reducer';
import { Harness, track } from './harness';

describe('queue', () => {
    test('appendsTrackToOwnQueue', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.add(1, 'a', 'b');

        // Assert
        expect(room.queueIds(1)).toEqual(['a', 'b']);
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('acceptsAddFromUserWithoutOpenSocket', () => {
        // Arrange
        const room = new Harness();

        // Act
        room.add(7, 'a');

        // Assert
        expect(room.queueIds(7)).toEqual(['a']);
    });

    test('rejectsDuplicateUriInOwnQueue', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a');
        const before = room.state;

        // Act
        const result = room.add(1, 'a');

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
        expect(result.state).toBe(before);
        expect(result.effects).toEqual([]);
    });

    test('allowsSameTrackInDifferentQueues', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a');

        // Act
        const result = room.add(2, 'a');

        // Assert
        expect(result.error).toBeUndefined();
        expect(room.queueIds(2)).toEqual(['a']);
    });

    test('acceptsTrackUpToQueueMax', () => {
        // Arrange
        const room = new Harness();
        const ids = Array.from({ length: QUEUE_MAX - 1 }, (_, i) => `t${i}`);
        room.add(1, ...ids);

        // Act
        const result = room.add(1, 'last');

        // Assert
        expect(result.error).toBeUndefined();
        expect(room.queueIds(1)).toHaveLength(QUEUE_MAX);
    });

    test('rejectsTrackBeyondQueueMax', () => {
        // Arrange
        const room = new Harness();
        room.add(1, ...Array.from({ length: QUEUE_MAX }, (_, i) => `t${i}`));

        // Act
        const result = room.add(1, 'over');

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
        expect(room.queueIds(1)).toHaveLength(QUEUE_MAX);
    });

    test('removesTrackByUri', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c');

        // Act
        room.apply({ type: 'queueRemove', userId: 1, uri: track('b').uri });

        // Assert
        expect(room.queueIds(1)).toEqual(['a', 'c']);
    });

    test('rejectsRemovingUnknownUri', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a');

        // Act
        const result = room.apply({ type: 'queueRemove', userId: 1, uri: track('zzz').uri });

        // Assert
        expect(result.error?.code).toBe('NOT_FOUND');
    });

    test.each([
        { toIndex: 0, expected: ['c', 'a', 'b'] },
        { toIndex: 1, expected: ['a', 'c', 'b'] },
        { toIndex: 2, expected: ['a', 'b', 'c'] },
    ])('movesTrackToIndex$toIndex', ({ toIndex, expected }) => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c');

        // Act
        room.apply({ type: 'queueMove', userId: 1, uri: track('c').uri, toIndex });

        // Assert
        expect(room.queueIds(1)).toEqual(expected);
    });

    test('movesFirstTrackToEnd', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c');

        // Act
        room.apply({ type: 'queueMove', userId: 1, uri: track('a').uri, toIndex: 2 });

        // Assert
        expect(room.queueIds(1)).toEqual(['b', 'c', 'a']);
    });

    test.each([-1, 3, 1.5])('rejectsMoveToInvalidIndex %s', (toIndex) => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c');

        // Act
        const result = room.apply({ type: 'queueMove', userId: 1, uri: track('a').uri, toIndex });

        // Assert
        expect(result.error?.code).toBe('VALIDATION');
        expect(room.queueIds(1)).toEqual(['a', 'b', 'c']);
    });

    test('rejectsMovingUnknownUri', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a');

        // Act
        const result = room.apply({ type: 'queueMove', userId: 1, uri: 'spotify:track:nope', toIndex: 0 });

        // Assert
        expect(result.error?.code).toBe('NOT_FOUND');
    });

    test('keepsQueueAfterDisconnect', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a');

        // Act
        room.disconnect(1);

        // Assert
        expect(room.queueIds(1)).toEqual(['a']);
    });
});

describe('queue clear', () => {
    test('emptiesOwnQueueOnly', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b');
        room.add(2, 'c');

        // Act
        const result = room.clearQueue(1);

        // Assert
        expect(room.queueIds(1)).toEqual([]);
        expect(room.queueIds(2)).toEqual(['c']);
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('keepsTheTrackThatIsAlreadyPlaying', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a', 'b', 'c');
        room.join(1);

        // Act
        room.clearQueue(1);

        // Assert
        expect(room.playingId()).toBe('a');
        expect(room.queueIds(1)).toEqual([]);
        room.alarm();
        expect(room.state.nowPlaying).toBeUndefined();
    });

    test('ignoresClearOfEmptyQueue', () => {
        // Arrange
        const room = new Harness();
        const before = room.state;

        // Act
        const result = room.clearQueue(1);

        // Assert
        expect(result.state).toBe(before);
        expect(result.effects).toEqual([]);
        expect(result.error).toBeUndefined();
    });
});

describe('queue shuffle', () => {
    test('reordersTracksWithTheInjectedRandomness', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c', 'd');
        room.random = () => 0;

        // Act
        const result = room.shuffle(1);

        // Assert
        expect(room.queueIds(1)).toEqual(['b', 'c', 'd', 'a']);
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('keepsOrderWhenRandomnessPicksEveryPositionItself', () => {
        // Arrange
        const room = new Harness();
        room.add(1, 'a', 'b', 'c', 'd');
        room.random = () => 0.999;

        // Act
        room.shuffle(1);

        // Assert
        expect(room.queueIds(1)).toEqual(['a', 'b', 'c', 'd']);
    });

    test('keepsExactlyTheSameTracks', () => {
        // Arrange
        const room = new Harness();
        const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
        room.add(1, ...ids);
        let seed = 7;
        room.random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);

        // Act
        room.shuffle(1);

        // Assert
        expect([...room.queueIds(1)].sort()).toEqual([...ids].sort());
    });

    test('leavesOtherQueuesAndTheCurrentTrackAlone', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.add(1, 'a', 'b', 'c');
        room.add(2, 'x', 'y', 'z');
        room.join(1);

        // Act
        room.shuffle(2);

        // Assert
        expect(room.playingId()).toBe('a');
        expect(room.queueIds(1)).toEqual(['b', 'c', 'a']);
    });

    test.each([[[]], [['a']]])('ignoresShuffleOfShortQueue %j', (ids) => {
        // Arrange
        const room = new Harness();
        room.add(1, ...ids);
        const before = room.state;

        // Act
        const result = room.shuffle(1);

        // Assert
        expect(result.state).toBe(before);
        expect(result.effects).toEqual([]);
    });
});

