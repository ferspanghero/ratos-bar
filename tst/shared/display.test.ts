import { describe, expect, test } from 'vitest';
import { formatDuration, initialOf, needleAngle, systemKind } from '@shared/display';

describe('formatDuration', () => {
    test.each([
        [0, '0:00'],
        [999, '0:00'],
        [1_000, '0:01'],
        [61_000, '1:01'],
        [200_000, '3:20'],
        [3_600_000, '60:00'],
    ])('formats %i ms as %s', (ms, expected) => {
        // Act, Assert
        expect(formatDuration(ms)).toBe(expected);
    });
});

describe('needleAngle', () => {
    test.each([
        { ups: 0, downs: 0, voters: 3, expected: 0 },
        { ups: 3, downs: 0, voters: 3, expected: 75 },
        { ups: 0, downs: 3, voters: 3, expected: -75 },
        { ups: 1, downs: 0, voters: 2, expected: 37.5 },
        { ups: 2, downs: 2, voters: 4, expected: 0 },
        { ups: 5, downs: 0, voters: 2, expected: 75 },
        { ups: 0, downs: 9, voters: 2, expected: -75 },
        { ups: 2, downs: 0, voters: 0, expected: 0 },
    ])('ups $ups downs $downs of $voters voters points at $expected', ({ ups, downs, voters, expected }) => {
        // Act, Assert
        expect(needleAngle(ups, downs, voters)).toBe(expected);
    });
});

describe('initialOf', () => {
    test.each([
        ['Ana', 'A'],
        ['  bia', 'B'],
        ['édu', 'É'],
        ['😀 fun', '😀'],
        ['', '?'],
        ['   ', '?'],
    ])('initial of %j is %s', (name, expected) => {
        // Act, Assert
        expect(initialOf(name)).toBe(expected);
    });
});

describe('systemKind', () => {
    test.each([
        ['Ana joined the booth', 'join'],
        ['Ana left the booth', 'leave'],
        ['Bia was removed from the booth (offline)', 'leave'],
        ['Now playing: Song by Artist (DJ: Ana)', 'play'],
        ['Skipped by vote', 'skip'],
        ['Ana skipped the track', 'skip'],
        ['Something else', 'info'],
    ])('classifies %j as %s', (text, expected) => {
        // Act, Assert
        expect(systemKind(text)).toBe(expected);
    });
});
