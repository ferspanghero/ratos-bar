import { useEffect, useState, type KeyboardEvent } from 'react';
import { formatDuration } from '@shared/display';
import type { Track } from '@shared/room/types';
import { ApiError, api } from '../lib/api';
import { Icon } from './Icon';
import { TrackArt } from './TrackArt';

const DEBOUNCE_MS = 300;
const MIN_QUERY = 2;

type Props = { queued: Set<string>; onError: (message: string) => void };

/** Type-ahead Spotify search: debounced, stale requests aborted, arrow keys and Enter to add. */
export function SearchTab({ queued, onError }: Props) {
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<Track[]>([]);
    const [searched, setSearched] = useState(false);
    const [active, setActive] = useState(0);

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

    const add = async (track: Track) => {
        try {
            await api.queueAdd(track.id);
        } catch (error) {
            onError(error instanceof ApiError ? error.message : 'Could not add that track');
        }
    };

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
                            className={`trackrow pick${i === active ? ' active' : ''}`}
                            onMouseEnter={() => setActive(i)}
                            onMouseDown={(e) => {
                                e.preventDefault();
                                void add(track);
                            }}
                        >
                            <TrackArt url={track.imageUrl} size={68} />
                            <div className="meta">
                                <span className="title">{track.name}</span>
                                <span className="artist">{track.artists.join(', ')}</span>
                                <span className="dur">{formatDuration(track.durationMs)}</span>
                            </div>
                            <span className={`pick-mark${queued.has(track.uri) ? ' done' : ''}`} aria-hidden="true">
                                <Icon name={queued.has(track.uri) ? 'check' : 'plus'} size={18} />
                            </span>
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
