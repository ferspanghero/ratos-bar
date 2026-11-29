import { describe, expect, test } from 'vitest';
import { MAX_MESSAGE_CHARS, parseClientMessage, toRoomEvent } from '@shared/room/protocol';

describe('parseClientMessage', () => {
    test.each([
        [{ type: 'chat', text: 'hi' }],
        [{ type: 'chat', text: 'hi', quoteId: 'm1' }],
        [{ type: 'vote', playId: 'p1', value: 'up' }],
        [{ type: 'vote', playId: 'p1', value: 'down' }],
        [{ type: 'vote', playId: 'p1', value: null }],
        [{ type: 'booth.join' }],
        [{ type: 'booth.leave' }],
        [{ type: 'skip', playId: 'p1' }],
        [{ type: 'queue.remove', uri: 'spotify:track:abc' }],
        [{ type: 'queue.move', uri: 'spotify:track:abc', toIndex: 2 }],
        [{ type: 'queue.clear' }],
        [{ type: 'queue.shuffle' }],
    ])('acceptsValidMessage %o', (message) => {
        // Arrange
        const raw = JSON.stringify(message);

        // Act
        const result = parseClientMessage(raw);

        // Assert
        expect(result).toEqual({ ok: true, message });
    });

    test('dropsUnknownExtraFields', () => {
        // Arrange
        const raw = JSON.stringify({ type: 'booth.join', userId: 99 });

        // Act
        const result = parseClientMessage(raw);

        // Assert
        expect(result).toEqual({ ok: true, message: { type: 'booth.join' } });
    });

    test.each([
        ['not json', '{'],
        ['non-object', '"chat"'],
        ['null', 'null'],
        ['array', '[]'],
        ['unknown type', JSON.stringify({ type: 'explode' })],
        ['chat without text', JSON.stringify({ type: 'chat' })],
        ['chat with number text', JSON.stringify({ type: 'chat', text: 5 })],
        ['chat with numeric quote id', JSON.stringify({ type: 'chat', text: 'hi', quoteId: 5 })],
        ['chat with empty quote id', JSON.stringify({ type: 'chat', text: 'hi', quoteId: '' })],
        ['chat with oversized quote id', JSON.stringify({ type: 'chat', text: 'hi', quoteId: 'x'.repeat(65) })],
        ['bad vote', JSON.stringify({ type: 'vote', playId: 'p1', value: 'meh' })],
        ['missing vote', JSON.stringify({ type: 'vote', playId: 'p1' })],
        ['vote without play', JSON.stringify({ type: 'vote', value: 'up' })],
        ['skip without play', JSON.stringify({ type: 'skip' })],
        ['skip with oversized play id', JSON.stringify({ type: 'skip', playId: 'x'.repeat(65) })],
        ['remove without uri', JSON.stringify({ type: 'queue.remove' })],
        ['remove with non-track uri', JSON.stringify({ type: 'queue.remove', uri: 'spotify:album:x' })],
        ['move with string index', JSON.stringify({ type: 'queue.move', uri: 'spotify:track:a', toIndex: '1' })],
    ])('rejects %s', (_label, raw) => {
        // Act
        const result = parseClientMessage(raw);

        // Assert
        expect(result).toEqual({ ok: false, error: { code: 'VALIDATION', message: expect.any(String) } });
    });

    test('rejectsOversizedMessage', () => {
        // Arrange
        const raw = JSON.stringify({ type: 'chat', text: 'x'.repeat(MAX_MESSAGE_CHARS) });

        // Act
        const result = parseClientMessage(raw);

        // Assert
        expect(result.ok).toBe(false);
    });

    test('rejectsBinaryFrame', () => {
        // Act
        const result = parseClientMessage(new ArrayBuffer(4));

        // Assert
        expect(result.ok).toBe(false);
    });
});

describe('toRoomEvent', () => {
    test.each([
        [{ type: 'chat', text: 'hi' }, { type: 'chat', userId: 3, text: 'hi' }],
        [{ type: 'chat', text: 'hi', quoteId: 'm1' }, { type: 'chat', userId: 3, text: 'hi', quoteId: 'm1' }],
        [{ type: 'vote', playId: 'p1', value: 'up' }, { type: 'vote', userId: 3, playId: 'p1', value: 'up' }],
        [{ type: 'booth.join' }, { type: 'boothJoin', userId: 3 }],
        [{ type: 'booth.leave' }, { type: 'boothLeave', userId: 3 }],
        [{ type: 'queue.clear' }, { type: 'queueClear', userId: 3 }],
        [{ type: 'queue.shuffle' }, { type: 'queueShuffle', userId: 3 }],
        [{ type: 'skip', playId: 'p1' }, { type: 'skip', userId: 3, playId: 'p1' }],
        [{ type: 'queue.remove', uri: 'spotify:track:a' }, { type: 'queueRemove', userId: 3, uri: 'spotify:track:a' }],
        [
            { type: 'queue.move', uri: 'spotify:track:a', toIndex: 1 },
            { type: 'queueMove', userId: 3, uri: 'spotify:track:a', toIndex: 1 },
        ],
    ] as const)('maps %o to a room event for the sender', (message, expected) => {
        // Act
        const event = toRoomEvent(message, 3);

        // Assert
        expect(event).toEqual(expected);
    });
});
