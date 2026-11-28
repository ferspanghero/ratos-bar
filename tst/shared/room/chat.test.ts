import { describe, expect, test } from 'vitest';
import { CHAT_MAX_LENGTH, CHAT_HISTORY } from '@shared/room/reducer';
import { Harness } from './harness';

describe('chat', () => {
    test('postsTrimmedMessageWithAuthor', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        const result = room.apply({ type: 'chat', userId: 1, text: '  hi there  ' });

        // Assert
        const message = { id: expect.any(String), at: room.now, kind: 'user', userId: 1, name: 'Ana', text: 'hi there' };
        expect(result.effects).toEqual([{ type: 'chat', message }]);
        expect(room.state.chat).toEqual([message]);
    });

    test.each(['', '   ', 'x'.repeat(CHAT_MAX_LENGTH + 1)])('rejectsInvalidText %#', (text) => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.apply({ type: 'chat', userId: 1, text });

        // Assert
        expect(result.error?.code).toBe('VALIDATION');
        expect(room.state.chat).toEqual([]);
    });

    test('acceptsTextAtMaxLength', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        const result = room.apply({ type: 'chat', userId: 1, text: 'x'.repeat(CHAT_MAX_LENGTH) });

        // Assert
        expect(result.error).toBeUndefined();
    });

    test('rejectsChatFromOfflineMember', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);
        room.disconnect(1);

        // Act
        const result = room.apply({ type: 'chat', userId: 1, text: 'hi' });

        // Assert
        expect(result.error?.code).toBe('FORBIDDEN');
    });

    test('keepsOnlyMostRecentHistory', () => {
        // Arrange
        const room = new Harness();
        room.connect(1);

        // Act
        for (let i = 0; i <= CHAT_HISTORY; i++) room.apply({ type: 'chat', userId: 1, text: `m${i}` });

        // Assert
        expect(room.state.chat).toHaveLength(CHAT_HISTORY);
        expect(room.state.chat[0]?.text).toBe('m1');
        expect(room.state.chat.at(-1)?.text).toBe(`m${CHAT_HISTORY}`);
    });

    test('storesSystemLinesInHistory', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        room.join(1);

        // Assert
        expect(room.state.chat).toEqual([expect.objectContaining({ kind: 'system', text: 'Ana joined the booth' })]);
    });
});
