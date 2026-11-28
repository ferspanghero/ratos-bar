import { useEffect, useState } from 'react';
import { api, type LeaderboardRow } from '../lib/api';
import { Avatar } from './Avatar';

type Props = { refreshKey: number; avatars: Map<number, string> };

/** All-time DJ points; refetched whenever `refreshKey` changes (a play was just recorded). */
export function Leaderboard({ refreshKey, avatars }: Props) {
    const [rows, setRows] = useState<LeaderboardRow[]>([]);

    useEffect(() => {
        api.leaderboard()
            .then(({ rows: next }) => setRows(next))
            .catch((error: unknown) => console.warn('[ratos] leaderboard failed', error));
    }, [refreshKey]);

    return (
        <section className="cheese" aria-label="Leaderboard">
            {rows.length === 0 ? (
                <p className="muted empty">No cheese yet. DJs earn a slice for every thumbs up.</p>
            ) : (
                <ol className="cheese-list">
                    {rows.map((row, i) => (
                        <li key={row.userId}>
                            <span className="rank">{i + 1}</span>
                            <Avatar name={row.displayName} url={avatars.get(row.userId)} userId={row.userId} size={36} />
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
