import { useState } from 'react';
import { formatDuration } from '@shared/display';
import type { ClientMessage, RoomSnapshot } from '@shared/room/protocol';
import { Icon } from './Icon';
import { SearchTab } from './SearchTab';
import { TrackArt } from './TrackArt';

type Props = { snapshot: RoomSnapshot; send: (m: ClientMessage) => void; onError: (message: string) => void };

/** My queue and Spotify search as tabs, with Empty and Shuffle along the bottom. */
export function QueuePanel({ snapshot, send, onError }: Props) {
    const [tab, setTab] = useState<'queue' | 'search'>('queue');
    const [confirming, setConfirming] = useState(false);
    const queue = snapshot.myQueue;
    const inBooth = snapshot.booth.some((seat) => seat.userId === snapshot.me);

    const empty = () => {
        if (confirming) {
            send({ type: 'queue.clear' });
            setConfirming(false);
        } else {
            setConfirming(true);
        }
    };

    return (
        <section className="queuepanel" aria-label="My queue">
            <div className="tabs" role="tablist">
                <button type="button" role="tab" aria-selected={tab === 'queue'} onClick={() => setTab('queue')}>
                    <Icon name="queue" />
                    <span>Queue</span>
                    <span className="count">{queue.length}</span>
                </button>
                <button type="button" role="tab" aria-selected={tab === 'search'} onClick={() => setTab('search')}>
                    <Icon name="search" />
                    <span>Search</span>
                </button>
            </div>
            {tab === 'search' ? (
                <SearchTab queued={new Set(queue.map((t) => t.uri))} onError={onError} />
            ) : queue.length === 0 ? (
                <div className="empty">
                    <p className="muted">Your queue is empty.</p>
                    <button type="button" className="primary" onClick={() => setTab('search')}>
                        <Icon name="search" />
                        <span>Search for tracks</span>
                    </button>
                </div>
            ) : (
                <ol className="tracklist" aria-label="Queued tracks">
                    {queue.map((track, i) => (
                        <li key={track.uri} className="trackrow">
                            <div className="art-wrap">
                                <TrackArt url={track.imageUrl} size={68} />
                                {i === 0 && inBooth && <span className="upnext">Up next</span>}
                            </div>
                            <div className="meta">
                                <span className="title">{track.name}</span>
                                <span className="artist">{track.artists.join(', ')}</span>
                                <span className="dur">{formatDuration(track.durationMs)}</span>
                            </div>
                            <div className="row-actions">
                                <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label={`Move ${track.name} to top`}
                                    title="Move to top"
                                    disabled={i === 0}
                                    onClick={() => send({ type: 'queue.move', uri: track.uri, toIndex: 0 })}
                                >
                                    <Icon name="up" />
                                </button>
                                <button
                                    type="button"
                                    className="icon-btn"
                                    aria-label={`Remove ${track.name}`}
                                    title="Remove"
                                    onClick={() => send({ type: 'queue.remove', uri: track.uri })}
                                >
                                    <Icon name="x" />
                                </button>
                            </div>
                        </li>
                    ))}
                </ol>
            )}
            <div className="queue-foot">
                <button
                    type="button"
                    aria-label={confirming ? 'Confirm empty queue' : 'Empty queue'}
                    disabled={queue.length === 0}
                    onClick={empty}
                    onBlur={() => setConfirming(false)}
                    className={confirming ? 'danger' : ''}
                >
                    <Icon name="trash" />
                    <span>{confirming ? 'Sure?' : 'Empty'}</span>
                </button>
                <button
                    type="button"
                    aria-label="Shuffle queue"
                    disabled={queue.length < 2}
                    onClick={() => send({ type: 'queue.shuffle' })}
                >
                    <Icon name="shuffle" />
                    <span>Shuffle</span>
                </button>
            </div>
        </section>
    );
}
