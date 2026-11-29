import type { Track } from '@shared/room/types';
import { ApiError, api } from '../lib/api';
import { togglePreview, usePlayingPreview } from '../lib/preview';
import { Icon } from './Icon';
import { NO_PREVIEW, usePreviewAccess } from './PreviewContext';
import { TrackArt } from './TrackArt';

/** Rows that act on mouse down (search) must not also trigger on these buttons. */
const keepRowFromActing = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
};

type StarProps = { track: Track; starred: boolean; onToggle: (track: Track) => void };

/** A star toggle for one track. */
export function StarButton({ track, starred, onToggle }: StarProps) {
    return (
        <button
            type="button"
            className={`icon-btn star${starred ? ' on' : ''}`}
            aria-label={`Star ${track.name}`}
            aria-pressed={starred}
            title={starred ? 'Unstar' : 'Star'}
            onMouseDown={keepRowFromActing}
            onClick={() => onToggle(track)}
        >
            <Icon name="star" />
        </button>
    );
}

/**
 * Album art with a play button in the middle that plays a 30-second snippet of the track on this
 * device only. It is not offered where the Spotify player can never play (free account, error).
 */
export function PreviewArt({ track, size, onError }: { track: Track; size: number; onError: (message: string) => void }) {
    const playingUri = usePlayingPreview();
    const { status, start } = usePreviewAccess();
    const active = playingUri === track.uri;

    const run = async () => {
        try {
            if (status === 'idle') {
                await start();
            }

            await togglePreview(track);
        } catch (error) {
            onError(error instanceof Error ? error.message : 'Could not play that preview');
        }
    };

    return (
        <div className="preview-art">
            <TrackArt url={track.imageUrl} size={size} />
            {!NO_PREVIEW.includes(status) && (
                <button
                    type="button"
                    className={`preview-btn${active ? ' on' : ''}`}
                    aria-label={`Preview ${track.name}`}
                    aria-pressed={active}
                    title={active ? 'Stop preview' : 'Preview'}
                    disabled={status === 'starting'}
                    onMouseDown={keepRowFromActing}
                    onClick={() => void run()}
                >
                    <Icon name={active ? 'pause' : 'play'} />
                </button>
            )}
        </div>
    );
}

/** Adds a track to the signed-in user's queue, reporting a refusal (full queue, duplicate) to `onError`. */
export async function addToQueue(track: Track, onError: (message: string) => void): Promise<void> {
    try {
        await api.queueAdd(track.id);
    } catch (error) {
        onError(error instanceof ApiError ? error.message : 'Could not add that track');
    }
}

type AddProps = { track: Track; queued: boolean; onError: (message: string) => void };

/** The "+" that adds a track to my queue, and the check that shows it is already there. */
export function AddButton({ track, queued, onError }: AddProps) {
    return (
        <button
            type="button"
            className={`icon-btn add-btn${queued ? ' done' : ''}`}
            aria-label={`Add ${track.name} to my queue`}
            title="Add to my queue"
            disabled={queued}
            onMouseDown={keepRowFromActing}
            onClick={() => void addToQueue(track, onError)}
        >
            <Icon name={queued ? 'check' : 'plus'} />
        </button>
    );
}
