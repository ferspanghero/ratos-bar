/**
 * Search previews: a 30-second snippet of the real track, played through the Spotify player on this
 * device only. The player pauses the room here while it plays and brings the room back when it ends.
 */

import { PREVIEW_MS, previewStartMs } from '@shared/playback';
import type { Track } from '@shared/room/types';
import { useSyncExternalStore } from 'react';
import type { PlayerAdapter } from './player';

let player: PlayerAdapter | undefined;
let playing: string | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Bumped by every start and stop, so a late result or timer from an older preview can be told apart. */
let attempt = 0;
const listeners = new Set<() => void>();

function setPlaying(uri: string | undefined): void {
    playing = uri;
    listeners.forEach((notify) => notify());
}

/** Gives the previews the player to drive; called by the room screen. */
export function bindPreviewPlayer(next: PlayerAdapter | undefined): void {
    player = next;
}

/** Ends the preview that is playing, if any, and returns this device to the room. */
export function stopPreview(): void {
    attempt++;
    clearTimeout(timer);
    timer = undefined;

    if (playing !== undefined) {
        setPlaying(undefined);
        player?.endPreview();
    }
}

/**
 * Starts a preview of the track, or stops it when it is already the one playing. Starting another
 * preview switches straight to it, without returning to the room in between.
 *
 * @throws with a message fit for a toast when the player cannot play it (the room then returns)
 */
export async function togglePreview(track: Track): Promise<void> {
    if (!player) {
        throw new Error('The Spotify player is not available.');
    }

    if (playing === track.uri) {
        stopPreview();

        return;
    }

    const mine = ++attempt;
    clearTimeout(timer);
    setPlaying(track.uri);

    try {
        await player.preview(track.uri, previewStartMs(track.durationMs));
    } catch (error) {
        // A start that was replaced meanwhile fails quietly: the newer preview owns the player now.
        if (attempt !== mine) {
            return;
        }

        setPlaying(undefined);

        throw error;
    }

    if (attempt !== mine) {
        // Stopped while it was starting: the start may have landed after the stop, so stop again.
        if (playing === undefined) {
            player.endPreview();
        }

        return;
    }

    timer = setTimeout(() => {
        if (attempt === mine) {
            stopPreview();
        }
    }, PREVIEW_MS);
}

/** The URI of the track being previewed right now, if any. */
export function usePlayingPreview(): string | undefined {
    return useSyncExternalStore(
        (notify) => {
            listeners.add(notify);

            return () => listeners.delete(notify);
        },
        () => playing,
    );
}
