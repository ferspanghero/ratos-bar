import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '@shared/display';
import type { ClientMessage, RoomSnapshot } from '@shared/room/protocol';
import { stopPreview } from '../lib/preview';
import type { Starred } from '../lib/useStarred';
import { Icon } from './Icon';
import { PickList } from './PickList';
import { RecentTab } from './RecentTab';
import { SearchTab } from './SearchTab';
import { TabPanel, Tabs } from './Tabs';
import { PreviewArt, StarButton } from './TrackButtons';

type Props = {
    snapshot: RoomSnapshot;
    send: (m: ClientMessage) => void;
    starred: Starred;
    onError: (message: string) => void;
};

/** How long an armed "Sure?" waits for the second click. */
const CONFIRM_MS = 4_000;

type Tab = 'queue' | 'search' | 'starred' | 'recent';

/** My queue, search, starred and recent tracks as tabs, with Empty and Shuffle along the bottom. */
export function QueuePanel({ snapshot, send, starred, onError }: Props) {
    const [tab, setTab] = useState<Tab>('queue');
    const [confirming, setConfirming] = useState(false);
    const focusSearch = useRef(true);
    const queue = snapshot.myQueue;

    // A preview must not keep playing after the tab it was started from is closed.
    useEffect(() => stopPreview, [tab]);

    const queuedUris = new Set(queue.map((t) => t.uri));
    const inBooth = snapshot.booth.some((seat) => seat.userId === snapshot.me);

    // An armed "Sure?" must not outlive the queue it was armed for, or sit there forever.
    useEffect(() => {
        if (!confirming) {
            return undefined;
        }

        const timer = setTimeout(() => setConfirming(false), CONFIRM_MS);

        return () => clearTimeout(timer);
    }, [confirming]);

    useEffect(() => setConfirming(false), [queue.length]);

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
            <Tabs
                name="queuepanel"
                value={tab}
                onChange={(id, byKeyboard) => {
                    // Keyboard users moving along the tabs keep focus on the tab strip.
                    focusSearch.current = !byKeyboard;
                    setTab(id);
                }}
                tabs={[
                    { id: 'queue', label: 'Queue', count: queue.length },
                    { id: 'search', label: 'Search' },
                    { id: 'starred', label: 'Starred' },
                    { id: 'recent', label: 'Recent' },
                ]}
            />
            {/* Search stays mounted so its query and results survive a tab switch. */}
            <TabPanel name="queuepanel" id="search" hidden={tab !== 'search'}>
                <SearchTab
                    active={tab === 'search'}
                    focusOnShow={focusSearch.current}
                    queued={queuedUris}
                    starredIds={starred.ids}
                    onToggleStar={starred.toggle}
                    onError={onError}
                />
            </TabPanel>
            {tab === 'starred' && (
                <TabPanel name="queuepanel" id="starred">
                    <PickList
                        label="Starred tracks"
                        tracks={starred.tracks}
                        queued={queuedUris}
                        starredIds={starred.ids}
                        onToggleStar={starred.toggle}
                        onError={onError}
                        emptyText="Star a track to keep it here."
                    />
                </TabPanel>
            )}
            {tab === 'recent' && (
                <TabPanel name="queuepanel" id="recent">
                    <RecentTab
                        queued={queuedUris}
                        starredIds={starred.ids}
                        onToggleStar={starred.toggle}
                        onError={onError}
                    />
                </TabPanel>
            )}
            {tab === 'queue' && (
                <TabPanel name="queuepanel" id="queue">
                    {queue.length === 0 ? (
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
                                        <PreviewArt track={track} size={68} onError={onError} />
                                        {i === 0 && inBooth && <span className="upnext">Up next</span>}
                                    </div>
                                    <div className="meta">
                                        <span className="title">{track.name}</span>
                                        <span className="artist">{track.artists.join(', ')}</span>
                                        <span className="dur">{formatDuration(track.durationMs)}</span>
                                    </div>
                                    <div className="row-actions">
                                        <StarButton
                                            track={track}
                                            starred={starred.ids.has(track.id)}
                                            onToggle={starred.toggle}
                                        />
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
                </TabPanel>
            )}
            <div className="queue-foot">
                <button
                    type="button"
                    aria-label={confirming ? 'Sure? Confirm empty queue' : 'Empty queue'}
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
