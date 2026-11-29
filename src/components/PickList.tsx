import { useEffect } from 'react';
import { formatDuration } from '@shared/display';
import type { Track } from '@shared/room/types';
import { stopPreview } from '../lib/preview';
import { AddButton, PreviewArt, StarButton } from './TrackButtons';

type Props = {
    label: string;
    tracks: Track[];
    queued: Set<string>;
    starredIds: Set<string>;
    onToggleStar: (track: Track) => void;
    onError: (message: string) => void;
    emptyText: string;
};

/** A list of tracks that can be starred, previewed, and added to the queue (Starred and Recent tabs). */
export function PickList({ label, tracks, queued, starredIds, onToggleStar, onError, emptyText }: Props) {
    // A clip must not keep playing after the tab that started it is closed.
    useEffect(() => stopPreview, []);

    if (tracks.length === 0) {
        return <p className="muted empty">{emptyText}</p>;
    }

    return (
        <ul className="tracklist" aria-label={label}>
            {tracks.map((track) => (
                <li key={track.id} className="trackrow" title={track.album || undefined}>
                    <PreviewArt track={track} size={68} onError={onError} />
                    <div className="meta">
                        <span className="title">{track.name}</span>
                        <span className="artist">{track.artists.join(', ')}</span>
                        <span className="dur">{formatDuration(track.durationMs)}</span>
                    </div>
                    <div className="row-actions">
                        <StarButton track={track} starred={starredIds.has(track.id)} onToggle={onToggleStar} />
                        <AddButton track={track} queued={queued.has(track.uri)} onError={onError} />
                    </div>
                </li>
            ))}
        </ul>
    );
}
