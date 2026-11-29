import { describe, expect, test } from 'vitest';
import { CHAT_MAX_LENGTH, CHAT_HISTORY, QUOTE_MAX_LENGTH } from '@shared/room/reducer';
import { Harness } from './harness';

describe('chat', () => {
    test('postsTrimmedMessageWithAuthor', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');

        // Act
        const result = room.apply({ type: 'chat', userId: 1, text: '  hi there  ' });

        // Assert
        const message = {
            id: expect.any(String),
            at: room.now,
            kind: 'user',
            userId: 1,
            name: 'Ana',
            text: 'hi there',
        };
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

    test('tagsSystemLinesWithTheirKind', () => {
        // Arrange
        const room = new Harness();
        room.connect(1, 'Ana');
        room.add(1, 'a');

        // Act
        room.join(1);
        room.leave(1);

        // Assert
        const kinds = room.state.chat.map((m) => [m.text, m.sysKind]);
        expect(kinds).toEqual([
            ['Ana joined the booth', 'join'],
            ['Now playing: Song a by Artist a (DJ: Ana)', 'play'],
            ['Ana left the booth', 'leave'],
        ]);
    });

    describe('quote', () => {
        const lastChat = (room: Harness) => room.state.chat.at(-1);
        const idAt = (room: Harness, index: number): string => room.state.chat[index]?.id ?? 'missing';

        test('copiesTheQuotedLineIntoTheReply', () => {
            // Arrange
            const room = new Harness();
            room.connect(1, 'Ana');
            room.connect(2, 'Bia');
            room.apply({ type: 'chat', userId: 1, text: 'this one slaps' });

            // Act
            const result = room.apply({ type: 'chat', userId: 2, text: 'agreed', quoteId: idAt(room, 0) });

            // Assert
            expect(result.error).toBeUndefined();
            expect(lastChat(room)?.quote).toEqual({ id: idAt(room, 0), name: 'Ana', text: 'this one slaps' });
            expect(lastChat(room)?.text).toBe('agreed');
        });

        test('omitsTheQuoteKeyWhenNothingIsQuoted', () => {
            // Arrange
            const room = new Harness();
            room.connect(1);

            // Act
            room.apply({ type: 'chat', userId: 1, text: 'hi' });

            // Assert
            expect(lastChat(room)).not.toHaveProperty('quote');
        });

        test('truncatesLongQuotedText', () => {
            // Arrange
            const room = new Harness();
            room.connect(1, 'Ana');
            room.apply({ type: 'chat', userId: 1, text: 'y'.repeat(QUOTE_MAX_LENGTH + 40) });

            // Act
            room.apply({ type: 'chat', userId: 1, text: 'again', quoteId: idAt(room, 0) });

            // Assert
            expect(lastChat(room)?.quote?.text).toBe(`${'y'.repeat(QUOTE_MAX_LENGTH)}…`);
        });

        test('keepsTextAtExactlyTheLimit', () => {
            // Arrange
            const room = new Harness();
            room.connect(1, 'Ana');
            room.apply({ type: 'chat', userId: 1, text: 'y'.repeat(QUOTE_MAX_LENGTH) });

            // Act
            room.apply({ type: 'chat', userId: 1, text: 'again', quoteId: idAt(room, 0) });

            // Assert
            expect(lastChat(room)?.quote?.text).toBe('y'.repeat(QUOTE_MAX_LENGTH));
        });

        test('doesNotNestAnEarlierQuote', () => {
            // Arrange
            const room = new Harness();
            room.connect(1, 'Ana');
            room.apply({ type: 'chat', userId: 1, text: 'first' });
            room.apply({ type: 'chat', userId: 1, text: 'second', quoteId: idAt(room, 0) });

            // Act
            room.apply({ type: 'chat', userId: 1, text: 'third', quoteId: idAt(room, 1) });

            // Assert
            expect(lastChat(room)?.quote).toEqual({ id: idAt(room, 1), name: 'Ana', text: 'second' });
        });

        test('rejectsAnUnknownQuoteId', () => {
            // Arrange
            const room = new Harness();
            room.connect(1);

            // Act
            const result = room.apply({ type: 'chat', userId: 1, text: 'hi', quoteId: 'gone' });

            // Assert
            expect(result.error?.code).toBe('NOT_FOUND');
            expect(room.state.chat).toEqual([]);
        });

        test('rejectsQuotingASystemLine', () => {
            // Arrange
            const room = new Harness();
            room.connect(1, 'Ana');
            room.join(1);

            // Act
            const result = room.apply({ type: 'chat', userId: 1, text: 'hi', quoteId: idAt(room, 0) });

            // Assert
            expect(result.error?.code).toBe('NOT_FOUND');
        });

        test('loadsStoredMessagesThatHaveNoQuote', () => {
            // Arrange: a room saved before quotes existed
            const room = new Harness();
            room.connect(1, 'Ana');
            room.state.chat = [{ id: 'old', at: 1, kind: 'user', userId: 1, name: 'Ana', text: 'old line' }];

            // Act
            const result = room.apply({ type: 'chat', userId: 1, text: 'reply', quoteId: 'old' });

            // Assert
            expect(result.error).toBeUndefined();
            expect(lastChat(room)?.quote).toEqual({ id: 'old', name: 'Ana', text: 'old line' });
        });
    });
});
