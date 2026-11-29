/** Pure display helpers shared by the SPA and its tests: time text, vote dial, initials, chat icons and links. */

/** Widest needle swing in degrees; the dial is a half circle with margin at both ends. */
const NEEDLE_MAX_DEG = 75;

/** `m:ss` for a duration or position in milliseconds. */
export function formatDuration(ms: number): string {
    const total = Math.floor(ms / 1000);

    return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * The vote dial's needle angle in degrees: 0 is straight up, positive leans toward thumbs up.
 *
 * @param voters connected members other than the DJ (those whose votes count)
 */
export function needleAngle(ups: number, downs: number, voters: number): number {
    if (voters <= 0) {
        return 0;
    }

    const lean = Math.max(-1, Math.min(1, (ups - downs) / voters));

    return lean * NEEDLE_MAX_DEG;
}

/** The first character of a name, uppercased, for avatars without a photo. */
export function initialOf(name: string): string {
    return Array.from(name.trim())[0]?.toUpperCase() ?? '?';
}

export type SystemKind = 'join' | 'leave' | 'play' | 'skip' | 'info';

/** Which icon a system chat line gets, judged from its text. */
export function systemKind(text: string): SystemKind {
    if (text.endsWith('joined the booth')) {
        return 'join';
    }

    if (text.includes('left the booth') || text.includes('removed from the booth')) {
        return 'leave';
    }

    if (text.startsWith('Now playing')) {
        return 'play';
    }

    return /skipped/i.test(text) ? 'skip' : 'info';
}

/** Warm tones that tell people apart: a photo-less avatar's background and a chat author's name color. */
export const TONES = ['#f5a524', '#e08a1e', '#c98a3b', '#d9b26f', '#b5772a', '#e6c07b'] as const;

/** The tone for a user, stable across sessions because it depends only on the user id. */
export function toneOf(userId: number): string {
    return TONES[userId % TONES.length] ?? TONES[0];
}

/** A run of chat text: plain, or an `http`/`https` link whose `href` is exactly its text. */
export type TextSegment = { type: 'text'; text: string } | { type: 'link'; text: string; href: string };

const URL_PATTERN = /https?:\/\/[^\s<>]+/gi;
const TRAILING_PUNCTUATION = /[.,;:!?'"]$/;
const CLOSERS: Record<string, string> = { ')': '(', ']': '[' };

/** Splits chat text into plain and link segments; only `http` and `https` URLs become links. */
export function linkify(text: string): TextSegment[] {
    const segments: TextSegment[] = [];
    let last = 0;

    for (const match of text.matchAll(URL_PATTERN)) {
        const url = trimUrl(match[0]);

        // A scheme with nothing after it, such as "https://", is not a link.
        if (/^https?:\/\/$/i.test(url)) {
            continue;
        }

        if (match.index > last) {
            segments.push({ type: 'text', text: text.slice(last, match.index) });
        }

        segments.push({ type: 'link', text: url, href: url });
        last = match.index + url.length;
    }

    if (last < text.length) {
        segments.push({ type: 'text', text: text.slice(last) });
    }

    return segments;
}

/** Drops sentence punctuation and any closing bracket the URL does not itself open. */
function trimUrl(url: string): string {
    let end = url;

    for (;;) {
        const tail = end.slice(-1);
        const opener = CLOSERS[tail];

        if (TRAILING_PUNCTUATION.test(end) || (opener && count(end, tail) > count(end, opener))) {
            end = end.slice(0, -1);
        } else {
            return end;
        }
    }
}

function count(text: string, char: string): number {
    return text.split(char).length - 1;
}
