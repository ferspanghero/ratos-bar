import { describe, expect, test } from 'vitest';
import {
    chatSegments,
    completeMention,
    formatDuration,
    initialOf,
    linkify,
    mentionMatches,
    mentionQuery,
    needleAngle,
    systemKind,
    toneOf,
    TONES,
} from '@shared/display';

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
        [
            'trailing punctuation stays outside',
            'go to https://a.io.',
            [text('go to '), link('https://a.io'), text('.')],
        ],
        [
            'a trailing comma and question mark',
            'https://a.io, https://b.io?',
            [link('https://a.io'), text(', '), link('https://b.io'), text('?')],
        ],
        ['wrapping parens stay outside', '(https://a.io)', [text('('), link('https://a.io'), text(')')]],
        [
            'balanced parens stay inside',
            'https://en.wikipedia.org/wiki/Rat_(film)',
            [link('https://en.wikipedia.org/wiki/Rat_(film)')],
        ],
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
        const joined = linkify(input)
            .map((s) => s.text)
            .join('');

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

describe('chatSegments', () => {
    const names = ['Ana', 'Ana Maria', 'Bia'];
    const text = (value: string) => ({ type: 'text', text: value });
    const mention = (value: string, name: string) => ({ type: 'mention', text: value, name });

    test.each([
        ['no names means links only', 'hi @Ana', [], [text('hi @Ana')]],
        ['a mention', 'hi @Bia!', names, [text('hi '), mention('@Bia', 'Bia'), text('!')]],
        ['case-insensitive, roster spelling kept', '@bia hi', names, [mention('@bia', 'Bia'), text(' hi')]],
        ['the longest name wins', '@Ana Maria hi', names, [mention('@Ana Maria', 'Ana Maria'), text(' hi')]],
        ['a shorter name still matches alone', '@Ana hi', names, [mention('@Ana', 'Ana'), text(' hi')]],
        ['not followed by a letter', '@Anabel', names, [text('@Anabel')]],
        ['not preceded by a word character', 'mail@Bia', names, [text('mail@Bia')]],
        ['an unknown name stays text', '@Zed', names, [text('@Zed')]],
        ['two mentions', '@Ana @Bia', names, [mention('@Ana', 'Ana'), text(' '), mention('@Bia', 'Bia')]],
        ['regex characters in a name are literal', '@a.b', ['a.b', 'axb'], [mention('@a.b', 'a.b')]],
        [
            'links are left alone',
            'https://a.io/@Ana',
            names,
            [{ type: 'link', text: 'https://a.io/@Ana', href: 'https://a.io/@Ana' }],
        ],
    ])('%s', (_name, input, list, expected) => {
        // Act, Assert
        expect(chatSegments(input, list)).toEqual(expected);
    });

    test('segments rejoin to the original text', () => {
        // Arrange
        const input = 'yo @Ana Maria, see https://a.io and @Bia.';

        // Act, Assert
        expect(
            chatSegments(input, names)
                .map((s) => s.text)
                .join(''),
        ).toBe(input);
    });
});

describe('mention typing', () => {
    test.each([
        ['@', ''],
        ['hi @an', 'an'],
        ['hi @Ana Ma', 'Ana Ma'],
        ['mail@x', undefined],
        ['no mention', undefined],
        ['@Ana hi @', ''],
    ])('mentionQuery(%j) is %j', (input, expected) => {
        // Act, Assert
        expect(mentionQuery(input)).toBe(expected);
    });

    test('mentionMatches lists prefix matches before inner matches, capped', () => {
        // Act, Assert
        expect(mentionMatches('an', ['Dana', 'Ana', 'Anton', 'Bia'])).toEqual(['Ana', 'Anton', 'Dana']);
        expect(mentionMatches('', ['A', 'B', 'C'], 2)).toEqual(['A', 'B']);
        expect(mentionMatches('zz', ['Ana'])).toEqual([]);
    });

    test('completeMention replaces only the trailing query', () => {
        // Act, Assert
        expect(completeMention('hey @an', 'Ana Maria')).toBe('hey @Ana Maria ');
        expect(completeMention('@Bia hey @', 'Ana')).toBe('@Bia hey @Ana ');
    });
});
