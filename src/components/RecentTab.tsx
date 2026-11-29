import { useEffect, useState } from 'react';
import type { Track } from '@shared/room/types';
import { ApiError, api } from '../lib/api';
import { PickList } from './PickList';

type Props = {
    queued: Set<string>;
    starredIds: Set<string>;
    onToggleStar: (track: Track) => void;
    onError: (message: string) => void;
};

/** Tracks the user recently played on their own Spotify account, fetched each time the tab opens. */
export function RecentTab({ queued, starredIds, onToggleStar, onError }: Props) {
    const [tracks, setTracks] = useState<Track[]>();

    useEffect(() => {
        let cancelled = false;

        api.recent()
            .then((body) => !cancelled && setTracks(body.tracks))
            .catch((error: unknown) => {
                if (!cancelled) {
                    setTracks([]);
                    onError(error instanceof ApiError ? error.message : 'Could not load recently played tracks');
                }
            });

        return () => {
            cancelled = true;
        };
    }, [onError]);

    if (!tracks) {
        return <p className="muted empty">Loading...</p>;
    }

    return (
        <PickList
            label="Recently played"
            tracks={tracks}
            queued={queued}
            starredIds={starredIds}
            onToggleStar={onToggleStar}
            onError={onError}
            emptyText="Nothing played on your Spotify account lately."
        />
    );
}
