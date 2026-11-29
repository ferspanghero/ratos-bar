import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '@shared/room/types';
import { ApiError, api } from './api';

export type Starred = {
    tracks: Track[];
    ids: Set<string>;
    toggle: (track: Track) => void;
};

/**
 * The signed-in user's starred tracks. A star or unstar shows at once and rolls back (to the same
 * place) if the server refuses; a track with a request in flight ignores further clicks, so the
 * requests for one track can never cross.
 */
export function useStarred(onError: (message: string) => void): Starred {
    const [tracks, setTracks] = useState<Track[]>([]);
    const latest = useRef(tracks);
    const pending = useRef(new Set<string>());
    latest.current = tracks;

    useEffect(() => {
        api.starred()
            .then((body) =>
                // Keep any star made before the list arrived.
                setTracks((now) => [...now, ...body.tracks.filter((t) => !now.some((n) => n.id === t.id))]),
            )
            .catch((error: unknown) => console.warn('[ratos] starred failed', error));
    }, []);

    const ids = useMemo(() => new Set(tracks.map((t) => t.id)), [tracks]);

    const toggle = useCallback(
        (track: Track) => {
            if (pending.current.has(track.id)) {
                return;
            }

            const index = latest.current.findIndex((t) => t.id === track.id);
            const starring = index === -1;
            const without = (list: Track[]) => list.filter((t) => t.id !== track.id);

            pending.current.add(track.id);
            setTracks((now) => (starring ? [track, ...now] : without(now)));
            (starring ? api.star(track.id) : api.unstar(track.id))
                .catch((error: unknown) => {
                    setTracks((now) => (starring ? without(now) : [...now.slice(0, index), track, ...now.slice(index)]));
                    onError(error instanceof ApiError ? error.message : 'Could not update your starred tracks');
                })
                .finally(() => pending.current.delete(track.id));
        },
        [onError],
    );

    return { tracks, ids, toggle };
}
