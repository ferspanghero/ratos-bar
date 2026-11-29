import { describe, expect, test } from 'vitest';
import {
    ClockSync,
    DRIFT_TOLERANCE_MS,
    PREVIEW_MS,
    classifyPlayFailure,
    clearsOnSuccess,
    expectedPositionMs,
    previewStartMs,
    reconnectDelayMs,
    syncAction,
} from '@shared/playback';

describe('ClockSync', () => {
    test('startsWithZeroOffset', () => {
        // Arrange
        const clock = new ClockSync();

        // Act, Assert
        expect(clock.offsetMs()).toBe(0);
    });

    test('estimatesOffsetFromLeastDelayedSample', () => {
        // Arrange
        const clock = new ClockSync();

        // Act
        clock.observe(10_000, 9_000); // 1000 ahead, delivered instantly
        clock.observe(11_000, 10_300); // looks 700 ahead because it was delayed 300 ms

        // Assert
        expect(clock.offsetMs()).toBe(1_000);
    });

    test('forgetsSamplesOutsideWindow', () => {
        // Arrange
        const clock = new ClockSync(2);
        clock.observe(10_000, 9_000);

        // Act
        clock.observe(10_500, 10_000);
        clock.observe(11_500, 11_000);

        // Assert
        expect(clock.offsetMs()).toBe(500);
    });

    test('mapsLocalTimeToServerTime', () => {
        // Arrange
        const clock = new ClockSync();
        clock.observe(5_000, 4_000);

        // Act, Assert
        expect(clock.serverNow(4_500)).toBe(5_500);
    });
});

describe('expectedPositionMs', () => {
    test.each([
        { serverNow: 1_000, startedAt: 1_000, expected: 0 },
        { serverNow: 61_000, startedAt: 1_000, expected: 60_000 },
        { serverNow: 500, startedAt: 1_000, expected: 0 },
        { serverNow: 999_000, startedAt: 1_000, expected: 180_000 },
    ])('clamps position into the track ($expected)', ({ serverNow, startedAt, expected }) => {
        // Act
        const position = expectedPositionMs({ startedAt, durationMs: 180_000 }, serverNow);

        // Assert
        expect(position).toBe(expected);
    });
});

describe('syncAction', () => {
    const target = { uri: 'spotify:track:a', positionMs: 30_000 };

    test('playsWhenNothingIsLoaded', () => {
        // Act, Assert
        expect(syncAction(undefined, target)).toBe('play');
    });

    test('playsWhenDifferentTrackIsLoaded', () => {
        // Act, Assert
        expect(syncAction({ uris: ['spotify:track:b'], positionMs: 30_000 }, target)).toBe('play');
    });

    test('acceptsRelinkedTrackUri', () => {
        // Act, Assert
        expect(syncAction({ uris: ['spotify:track:relinked', 'spotify:track:a'], positionMs: 30_000 }, target)).toBe(
            'none',
        );
    });

    test('toleratesDriftUpToLimit', () => {
        // Act, Assert
        expect(syncAction({ uris: [target.uri], positionMs: 30_000 + DRIFT_TOLERANCE_MS }, target)).toBe('none');
    });

    test.each([30_000 + DRIFT_TOLERANCE_MS + 1, 30_000 - DRIFT_TOLERANCE_MS - 1])('seeksBeyondDrift %i', (positionMs) => {
        // Act, Assert
        expect(syncAction({ uris: [target.uri], positionMs }, target)).toBe('seek');
    });
});

describe('reconnectDelayMs', () => {
    test.each([
        [0, 500],
        [1, 1_000],
        [3, 4_000],
        [5, 10_000],
        [20, 10_000],
    ])('attempt %i waits %i ms', (attempt, expected) => {
        // Act, Assert
        expect(reconnectDelayMs(attempt)).toBe(expected);
    });
});

describe('classifyPlayFailure', () => {
    test.each([
        { status: 403, reason: 'PREMIUM_REQUIRED', expected: 'premium-required' },
        { status: 403, reason: 'UNKNOWN', expected: 'unavailable' },
        { status: 403, reason: undefined, expected: 'unavailable' },
        { status: 404, reason: 'NO_ACTIVE_DEVICE', expected: 'error' },
        { status: 429, reason: undefined, expected: 'error' },
        { status: 500, reason: undefined, expected: 'error' },
    ])('status $status with reason $reason is $expected', ({ status, reason, expected }) => {
        // Act, Assert
        expect(classifyPlayFailure(status, reason)).toBe(expected);
    });
});

describe('clearsOnSuccess', () => {
    test.each(['premium-required', 'unavailable', 'error', 'auth-error'])('a successful start clears %s', (status) => {
        // Act, Assert
        expect(clearsOnSuccess(status)).toBe(true);
    });

    test.each(['idle', 'starting', 'ready', 'moved'])('a successful start leaves %s alone', (status) => {
        // Act, Assert
        expect(clearsOnSuccess(status)).toBe(false);
    });
});

describe('previewStartMs', () => {
    test.each([
        { durationMs: 200_000, expected: 60_000, why: 'starts 30% in' },
        { durationMs: 3_600_000, expected: 1_080_000, why: 'a long track starts 30% in' },
        { durationMs: 40_000, expected: 10_000, why: 'never closer than a full clip to the end' },
        { durationMs: PREVIEW_MS, expected: 0, why: 'a track exactly one clip long starts at the top' },
        { durationMs: 10_000, expected: 0, why: 'a shorter track starts at the top' },
        { durationMs: 0, expected: 0, why: 'an empty track starts at the top' },
    ])('$why ($durationMs ms)', ({ durationMs, expected }) => {
        // Act, Assert
        expect(previewStartMs(durationMs)).toBe(expected);
    });
});
