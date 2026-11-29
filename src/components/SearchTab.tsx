import { useEffect, useState, type KeyboardEvent } from 'react';
import { formatDuration } from '@shared/display';
import type { Track } from '@shared/room/types';
import { ApiError, api } from '../lib/api';
import { stopPreview } from '../lib/preview';
import { AddButton, PreviewArt, StarButton, addToQueue } from './TrackButtons';

const DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

type Props = {
    queued: Set<string>;
    starredIds: Set<string>;
    onToggleStar: (track: Track) => void;
    onError: (message: string) => void;
};

/** Type-ahead Spotify search: debounced, stale requests aborted, arrow keys and Enter to add. */
export function SearchTab({ queued, starredIds, onToggleStar, onError }: Props) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Track[]>([]);
    const [searched, setSearched] = useState(false);
    const [active, setActive] = useState(0);

    // A clip must not keep playing after the tab that started it is closed.
    useEffect(() => stopPreview, []);

    useEffect(() => {
        const q = query.trim();

        if (q.length < MIN_QUERY) {
            setResults([]);
            setSearched(false);

            return undefined;
        }

        const controller = new AbortController();
        const timer = setTimeout(() => {
            api.search(q, controller.signal)
                .then(({ tracks }) => {
                    setResults(tracks);
                    setSearched(true);
                    setActive(0);
                })
                .catch((error: unknown) => {
                    if (!controller.signal.aborted) {
                        onError(error instanceof ApiError ? error.message : 'Search failed');
                    }
                });
        }, DEBOUNCE_MS);

        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [query, onError]);

    const add = (track: Track) => addToQueue(track, onError);

    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (results.length === 0) {
            return;
        }

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, results.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
        } else if (e.key === 'Enter') {
            e.preventDefault();
            const pick = results[active];

            if (pick) {
                void add(pick);
            }
        }
    };

    return (
        <div className="searchtab">
            <div className="search-box">
                <input
                    type="search"
                    placeholder="Search Spotify..."
                    aria-label="Search Spotify"
                    role="combobox"
                    aria-expanded={results.length > 0}
                    aria-controls="search-results"
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={onKeyDown}
                />
            </div>
            {results.length > 0 ? (
                <ul id="search-results" role="listbox" className="tracklist">
                    {results.map((track, i) => (
                        <li
                            key={track.id}
                            role="option"
                            aria-selected={i === active}
                            title={track.album || undefined}
                            className={`trackrow pick${i === active ? ' active' : ''}`}
                            onMouseEnter={() => setActive(i)}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                void add(track);
                            }}
                        >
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
            ) : (
                <p className="muted empty">
                    {searched ? 'No tracks found.' : 'Type at least two letters to search Spotify.'}
                </p>
            )}
        </div>
    );
}
