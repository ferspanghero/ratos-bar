import { useState } from 'react';
import type { RoomSnapshot } from '@shared/room/protocol';
import { Avatar } from './Avatar';
import { DopeBadge } from './DopeBadge';
import { History } from './History';
import { Leaderboard } from './Leaderboard';
import { TabPanel, Tabs } from './Tabs';

type Props = { snapshot: RoomSnapshot; refreshKey: number };

/** Who is in the room (with DJ pills and thumbs-up badges) and the all-time cheese board. */
export function RatsPanel({ snapshot, refreshKey }: Props) {
    const [tab, setTab] = useState<'rats' | 'cheese' | 'history'>('rats');
    const djId = snapshot.nowPlaying?.djId;
    const dope = new Set(snapshot.upVoters);
    const seated = new Set(snapshot.booth.map((seat) => seat.userId));

    return (
        <section className="ratspanel" aria-label="The room">
            <Tabs
                name="ratspanel"
                value={tab}
                onChange={setTab}
                tabs={[
                    { id: 'rats', label: 'Rats', count: snapshot.members.length },
                    { id: 'cheese', label: 'Cheese board' },
                    { id: 'history', label: 'History' },
                ]}
            />
            <TabPanel name="ratspanel" id={tab}>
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
                                <span className={`pill${seated.has(m.userId) ? ' on' : ''}`}>
                                    DJ
                                    <span className="sr-only">
                                        {seated.has(m.userId) ? ' (in the booth)' : ' (not in the booth)'}
                                    </span>
                                </span>
                                <span className="status" title="Online" />
                            </li>
                        ))}
                    </ul>
                ) : tab === 'cheese' ? (
                    <Leaderboard refreshKey={refreshKey} />
                ) : (
                    <History refreshKey={refreshKey} />
                )}
            </TabPanel>
        </section>
    );
}
