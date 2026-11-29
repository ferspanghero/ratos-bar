/** Pure playback-sync math the browser player uses: clock offset, target position, drift. */

/** Largest gap between where a listener is and where the room is before seeking (ms). */
export const DRIFT_TOLERANCE_MS = 2_000;

/**
 * Estimates `serverClock - localClock` from timestamps on server messages. Network delay only
 * ever makes a sample look smaller, so the largest recent sample is the best estimate.
 */
export class ClockSync {
    readonly #window: number;
    #samples: number[] = [];

    constructor(window = 10) {
        this.#window = window;
    }

    /** Records one server message's `serverNow` against the local time it arrived. */
    observe(serverNow: number, localNow: number): void {
        this.#samples = [...this.#samples, serverNow - localNow].slice(-this.#window);
    }

    offsetMs(): number {
        return this.#samples.length === 0 ? 0 : Math.max(...this.#samples);
    }

    /** The server's current time, given the local time. */
    serverNow(localNow: number): number {
        return localNow + this.offsetMs();
    }
}

/** How long a search preview plays, in ms. */
export const PREVIEW_MS = 30_000;

/** Where a preview starts: 30% into the track, but never closer than one clip to the end. */
export function previewStartMs(durationMs: number): number {
    return Math.max(0, Math.min(Math.round(durationMs * 0.3), durationMs - PREVIEW_MS));
}

/** Where in the track the room is now, clamped to the track's length. */
export function expectedPositionMs(play: { startedAt: number; durationMs: number }, serverNow: number): number {
    return Math.min(Math.max(serverNow - play.startedAt, 0), play.durationMs);
}

/** What the local player reports: the URIs it may be playing (Spotify relinking) and position. */
export type LocalPlayback = { uris: string[]; positionMs: number };

/** Whether the local player must start the room's track, seek within it, or leave it alone. */
export function syncAction(
    local: LocalPlayback | undefined,
    target: { uri: string; positionMs: number },
): 'play' | 'seek' | 'none' {
    if (!local || !local.uris.includes(target.uri)) {
        return 'play';
    }

    return Math.abs(local.positionMs - target.positionMs) > DRIFT_TOLERANCE_MS ? 'seek' : 'none';
}

/** Exponential reconnect backoff: 0.5 s doubling, capped at 10 s. */
export function reconnectDelayMs(attempt: number): number {
    return Math.min(500 * 2 ** attempt, 10_000);
}

/** What a refused "play this track" request means for the listener. */
export type PlayFailure = 'premium-required' | 'unavailable' | 'error';

/**
 * Classifies a failed `PUT /me/player/play`. Only Spotify's own PREMIUM_REQUIRED reason means the
 * account lacks Premium; any other 403 is a refusal of this track (region, licensing, restrictions).
 *
 * @param reason the `error.reason` field of Spotify's error body, when it sent one
 */
export function classifyPlayFailure(status: number, reason: string | undefined): PlayFailure {
    if (status !== 403) {
        return 'error';
    }

    return reason === 'PREMIUM_REQUIRED' ? 'premium-required' : 'unavailable';
}


const FAILURE_STATUSES = new Set(['premium-required', 'unavailable', 'error', 'auth-error']);

/**
 * Whether a track starting successfully makes a player status stale. The failure banners describe an
 * earlier attempt, so once playback works again they must go away.
 */
export function clearsOnSuccess(status: string): boolean {
    return FAILURE_STATUSES.has(status);
}
