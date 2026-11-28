/** Pure display helpers shared by the SPA and its tests: time text, vote dial, initials, chat icons. */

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
