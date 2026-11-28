import { describe, expect, test } from 'vitest';
import { Harness } from './harness';

describe('connect and disconnect', () => {
    test('addsConnectedMemberOnFirstConnect', () => {
        // Arrange
        const room = new Harness();

        // Act
        const result = room.connect(1, 'Ana');

        // Assert
        expect(room.state.members['1']).toEqual({ userId: 1, name: 'Ana', connections: 1 });
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('countsMultipleConnectionsForSameUser', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        room.connect(1, 'Ana');

        // Assert
        expect(room.state.members['1']?.connections).toBe(2);
    });

    test('updatesDisplayNameOnReconnect', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        room.connect(1, 'Ana Paula');

        // Assert
        expect(room.state.members['1']?.name).toBe('Ana Paula');
    });

    test('keepsMemberOnlineWhileAnotherConnectionRemains', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.connect(1);

        // Act
        room.disconnect(1);

        // Assert
        expect(room.state.members['1']?.connections).toBe(1);
    });

    test('marksMemberOfflineWhenLastConnectionCloses', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.disconnect(1);

        // Assert
        expect(room.state.members['1']?.connections).toBe(0);
        expect(result.effects).toContainEqual({ type: 'broadcast' });
    });

    test('ignoresDisconnectOfUnknownUser', () => {
        // Arrange
        const room = new Harness();
        const before = room.state;

        // Act
        const result = room.disconnect(99);

        // Assert
        expect(result.state).toEqual(before);
        expect(result.effects).toEqual([]);
    });

    test('neverDropsConnectionCountBelowZero', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.disconnect(1);

        // Act
        room.disconnect(1);

        // Assert
        expect(room.state.members['1']?.connections).toBe(0);
    });

    test('doesNotMutateInputState', () => {
        // Arrange
        const room = new Harness();
        const before = room.state;
        const snapshot = structuredClone(before);

        // Act
        room.connect(1);

        // Assert
        expect(before).toEqual(snapshot);
    });

    test('storesAvatarFromConnect', () => {
        // Arrange
        const room = new Harness();

        // Act
        room.connect(1, 'Ana', 'https://img/ana');

        // Assert
        expect(room.state.members['1']).toEqual({
            userId: 1,
            name: 'Ana',
            connections: 1,
            avatarUrl: 'https://img/ana',
        });
    });

    test('replacesOrClearsAvatarOnReconnect', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana', 'https://img/old');

        // Act
        room.connect(1, 'Ana', 'https://img/new');
        const replaced = room.state.members['1']?.avatarUrl;
        room.connect(1, 'Ana');

        // Assert
        expect(replaced).toBe('https://img/new');
        expect(room.state.members['1']).not.toHaveProperty('avatarUrl');
    });
});
