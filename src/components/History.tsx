import { useEffect, useState } from 'react';
import { api, type HistoryRow } from '../lib/api';
import { Icon } from './Icon';
import { TrackArt } from './TrackArt';

type Props = { refreshKey: number };

/** What the room played, newest first; refetched whenever `refreshKey` changes (a play was just recorded). */
export function History({ refreshKey }: Props) {
    const [rows, setRows] = useState<HistoryRow[]>([]);

    useEffect(() => {
        api.history()
            .then(({ rows: next }) => setRows(next))
            .catch((error: unknown) => console.warn('[ratos] history failed', error));
    }, [refreshKey]);

    return (
        <section className="history" aria-label="Play history">
            {rows.length === 0 ? (
                <p className="muted empty">Nothing played yet.</p>
            ) : (
                <ol className="history-list">
                    {rows.map((row) => (
                        <li key={row.id}>
                            <TrackArt url={row.imageUrl} size={44} />
                            <div className="meta">
                                <span className="title">{row.trackName}</span>
                                <span className="artist">{row.artists}</span>
                                <span className="sub">DJ {row.djName}</span>
                            </div>
                            <span className="votes">
                                <span title="Thumbs up">
                                    <Icon name="thumbs-up" size={14} />
                                    <span className="sr-only">Thumbs up: </span>
                                    {row.ups}
                                </span>
                                <span title="Thumbs down">
                                    <Icon name="thumbs-down" size={14} />
                                    <span className="sr-only">Thumbs down: </span>
                                    {row.downs}
                                </span>
                            </span>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}
