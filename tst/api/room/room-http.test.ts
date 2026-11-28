import { describe, expect, test } from 'vitest';
import { RoomCore } from '@api/room/room-core';
import { handleRoomRequest } from '@api/room/room-http';
import { track } from '../../shared/room/harness';
import { createTestDb } from '../testdb';
import { FakeHost } from './fake-host';

function core(): RoomCore {
    let ids = 0;

    return new RoomCore({ host: new FakeHost(), db: createTestDb(), now: () => 0, newId: () => `id${++ids}`, random: () => 0 });
}

const post = (body: unknown): Request =>
    new Request('https://room/queue', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('handleRoomRequest', () => {
    test('addsTrackAndAnswersNoContent', async () => {
        // Act
        const res = await handleRoomRequest(core(), post({ userId: 1, track: track('a') }));

        // Assert
        expect(res.status).toBe(204);
    });

    test('answersConflictForDuplicate', async () => {
        // Arrange
        const room = core();
        await handleRoomRequest(room, post({ userId: 1, track: track('a') }));

        // Act
        const res = await handleRoomRequest(room, post({ userId: 1, track: track('a') }));

        // Assert
        expect(res.status).toBe(409);
        expect(await res.json()).toEqual({ error: { code: 'CONFLICT', message: expect.any(String) } });
    });

    test.each([
        ['malformed json', '{'],
        ['missing track', { userId: 1 }],
        ['non-numeric user', { userId: '1', track: track('a') }],
    ])('answersBadRequestFor %s', async (_label, body) => {
        // Act
        const res = await handleRoomRequest(core(), post(body));

        // Assert
        expect(res.status).toBe(400);
    });

    test('answersNotFoundForUnknownPath', async () => {
        // Act
        const res = await handleRoomRequest(core(), new Request('https://room/elsewhere', { method: 'POST' }));

        // Assert
        expect(res.status).toBe(404);
    });
});

describe('handleRoomRequest reset', () => {
    test('resetsRoomAndAnswersNoContent', async () => {
        // Arrange
        const room = core();
        await handleRoomRequest(room, post({ userId: 1, track: track('a') }));

        // Act
        const res = await handleRoomRequest(room, new Request('https://room/reset', { method: 'POST' }));

        // Assert
        expect(res.status).toBe(204);
        const again = await handleRoomRequest(room, post({ userId: 1, track: track('a') }));
        expect(again.status).toBe(204);
    });
});

describe('handleRoomRequest kick', () => {
    test('kicksUserAndAnswersNoContent', async () => {
        // Arrange
        const room = core();

        // Act
        const res = await handleRoomRequest(
            room,
            new Request('https://room/kick', { method: 'POST', body: JSON.stringify({ userId: 1 }) }),
        );

        // Assert
        expect(res.status).toBe(204);
    });

    test('rejectsKickWithoutUserId', async () => {
        // Act
        const res = await handleRoomRequest(room(), new Request('https://room/kick', { method: 'POST', body: '{}' }));

        // Assert
        expect(res.status).toBe(400);
    });
});

function room(): RoomCore {
    return core();
}
