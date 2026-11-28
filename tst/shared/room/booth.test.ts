import { describe, expect, test } from 'vitest';
import { BOOTH_MAX } from '@shared/room/reducer';
import { Harness } from './harness';

function systemTexts(room: Harness): string[] {
    return room.last.effects.flatMap((e) => (e.type === 'chat' && e.message.kind === 'system' ? [e.message.text] : []));
}

describe('booth membership', () => {
    test('appendsConnectedMemberToBooth', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.connect(2, 'Bia');
        room.join(1);

        // Act
        room.join(2);

        // Assert
        expect(room.state.booth).toEqual([1, 2]);
        expect(systemTexts(room)).toContain('Bia joined the booth');
    });

    test('ignoresJoinWhenAlreadyInBooth', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.join(1);

        // Act
        const result = room.join(1);

        // Assert
        expect(result.error).toBeUndefined();
        expect(room.state.booth).toEqual([1]);
        expect(result.effects).toEqual([]);
    });

    test('rejectsJoinWhenBoothIsFull', () => {
        // Arrange
        const room = new Harness();
        for (let id = 1; id <= BOOTH_MAX + 1; id++) room.connect(id);
        for (let id = 1; id <= BOOTH_MAX; id++) room.join(id);

        // Act
        const result = room.join(BOOTH_MAX + 1);

        // Assert
        expect(result.error?.code).toBe('CONFLICT');
        expect(room.state.booth).toHaveLength(BOOTH_MAX);
    });

    test('rejectsJoinFromOfflineMember', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.disconnect(1);

        // Act
        const result = room.join(1);

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
    });

    test('rejectsJoinFromUnknownUser', () => {
        // Arrange
        const room = new Harness();

        // Act
        const result = room.join(5);

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
    });

    test('removesMemberFromBoothOnLeave', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.join(1);

        // Act
        room.leave(1);

        // Assert
        expect(room.state.booth).toEqual([]);
        expect(systemTexts(room)).toContain('Ana left the booth');
    });

    test('ignoresLeaveWhenNotInBooth', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.leave(1);

        // Assert
        expect(result.error).toBeUndefined();
        expect(result.effects).toEqual([]);
    });
});
