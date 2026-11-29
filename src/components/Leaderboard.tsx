import { useEffect, useState } from 'react';
import { api, type LeaderboardRow } from '../lib/api';
import { Avatar } from './Avatar';

type Props = { refreshKey: number };

/** All-time DJ points; refetched whenever `refreshKey` changes (a play was just recorded). */
export function Leaderboard({ refreshKey }: Props) {
    const [rows, setRows] = useState<LeaderboardRow[]>();
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        // A slow older response must not overwrite a newer one.
        let current = true;

        api.leaderboard()
            .then(({ rows: next }) => {
                if (current) {
                    setRows(next);
                    setFailed(false);
                }
            })
            .catch((error: unknown) => {
                console.warn('[ratos] leaderboard failed', error);

                if (current) {
                    setFailed(true);
                }
            });

        return () => {
            current = false;
        };
    }, [refreshKey]);

    return (
        <section className="cheese" aria-label="Leaderboard">
            {rows === undefined ? (
                <p className="muted empty">
                    {failed ? 'Could not load the cheese board.' : 'Loading the cheese board...'}
                </p>
            ) : rows.length === 0 ? (
                <p className="muted empty">No cheese yet. DJs earn a slice for every thumbs up.</p>
            ) : (
                <ol className="cheese-list">
                    {rows.map((row, i) => (
                        <li key={row.userId}>
                            <span className="rank">{i + 1}</span>
                            <Avatar name={row.displayName} url={row.avatarUrl} userId={row.userId} size={36} />
                            <span className="name">{row.displayName}</span>
                            <span className="points">{row.points}</span>
                            <span aria-hidden="true">🧀</span>
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}
