import { describe, expect, test } from 'vitest';
import { formatDuration, initialOf, linkify, needleAngle, systemKind, toneOf, TONES } from '@shared/display';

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

describe('linkify', () => {
    const text = (value: string) => ({ type: 'text', text: value });
    const link = (value: string) => ({ type: 'link', text: value, href: value });

    test.each([
        ['empty text has no segments', '', []],
        ['plain text stays one segment', 'hello rats', [text('hello rats')]],
        ['a lone url', 'https://example.com/a?b=1', [link('https://example.com/a?b=1')]],
        ['http is linked too', 'http://example.com', [link('http://example.com')]],
        ['text around a url', 'see https://a.io now', [text('see '), link('https://a.io'), text(' now')]],
        ['trailing punctuation stays outside', 'go to https://a.io.', [text('go to '), link('https://a.io'), text('.')]],
        ['a trailing comma and question mark', 'https://a.io, https://b.io?', [link('https://a.io'), text(', '), link('https://b.io'), text('?')]],
        ['wrapping parens stay outside', '(https://a.io)', [text('('), link('https://a.io'), text(')')]],
        ['balanced parens stay inside', 'https://en.wikipedia.org/wiki/Rat_(film)', [link('https://en.wikipedia.org/wiki/Rat_(film)')]],
        ['two urls on one line', 'https://a.io https://b.io', [link('https://a.io'), text(' '), link('https://b.io')]],
        ['a scheme with no host is text', 'https:// nope', [text('https:// nope')]],
        ['other schemes are text', 'javascript:alert(1) ftp://a.io', [text('javascript:alert(1) ftp://a.io')]],
        ['a scheme left bare after trimming is text', 'https://.', [text('https://.')]],
        ['a bare www host is text', 'www.example.com', [text('www.example.com')]],
        ['an uppercase scheme is linked', 'HTTPS://A.IO', [link('HTTPS://A.IO')]],
    ])('%s', (_name, input, expected) => {
        // Act, Assert
        expect(linkify(input)).toEqual(expected);
    });

    test('segments rejoin to the original text', () => {
        // Arrange
        const input = 'a https://a.io/x_(y), (https://b.io) c!';

        // Act
        const joined = linkify(input).map((s) => s.text).join('');

        // Assert
        expect(joined).toBe(input);
    });
});

describe('toneOf', () => {
    test('is stable for one user id', () => {
        // Act, Assert
        expect(toneOf(7)).toBe(toneOf(7));
    });

    test('cycles through the palette', () => {
        // Act, Assert
        expect(toneOf(0)).toBe(TONES[0]);
        expect(toneOf(TONES.length)).toBe(TONES[0]);
        expect(toneOf(TONES.length + 1)).toBe(TONES[1]);
    });
});
