import { useState } from 'react';
import type { RoomSnapshot } from '@shared/room/protocol';
import { Avatar } from './Avatar';
import { DopeBadge } from './DopeBadge';
import { History } from './History';
import { Leaderboard } from './Leaderboard';

type Props = { snapshot: RoomSnapshot; refreshKey: number; avatars: Map<number, string> };

/** Who is in the room (with DJ pills and thumbs-up badges) and the all-time cheese board. */
export function RatsPanel({ snapshot, refreshKey, avatars }: Props) {
    const [tab, setTab] = useState<'rats' | 'cheese' | 'history'>('rats');
    const djId = snapshot.nowPlaying?.djId;
    const dope = new Set(snapshot.upVoters);
    const seated = new Set(snapshot.booth.map((seat) => seat.userId));

    return (
        <section className="ratspanel" aria-label="The room">
            <div className="tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === 'rats'} onClick={() => setTab('rats')}>
                    <span>Rats</span>
                    <span className="count">{snapshot.members.length}</span>
                </button>
                <button type="button" role="tab" aria-selected={tab === 'cheese'} onClick={() => setTab('cheese')}>
                    <span>Cheese board</span>
                </button>
                <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>
                    <span>History</span>
                </button>
            </div>
            {tab === 'rats' ? (
                <ul className="roster" aria-label="Rats in the room">
                    {snapshot.members.map((m) => (
                        <li key={m.userId}>
                            <div className="avatar-wrap">
                                <Avatar name={m.name} url={m.avatarUrl} userId={m.userId} size={40} />
                                {dope.has(m.userId) && <DopeBadge />}
                            </div>
                            <div className="who">
                                <span className="name">{m.name}</span>
                                {(m.userId === snapshot.me || m.userId === djId) && (
                                    <span className="sub">
                                        {[m.userId === snapshot.me && 'you', m.userId === djId && 'playing now']
                                            .filter(Boolean)
                                            .join(' · ')}
                                    </span>
                                )}
                            </div>
                            <span className={`pill${seated.has(m.userId) ? ' on' : ''}`}>DJ</span>
                            <span className="status" title="Online" />
                        </li>
                    ))}
                </ul>
            ) : tab === 'cheese' ? (
                <Leaderboard refreshKey={refreshKey} avatars={avatars} />
            ) : (
                <History refreshKey={refreshKey} />
            )}
        </section>
    );
}
