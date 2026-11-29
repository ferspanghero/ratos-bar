import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Me } from '../lib/api';
import { createPlayer, loadSpotifySdk, type PlayerStatus } from '../lib/player';
import { useRoom } from '../lib/useRoom';
import { bindPreviewPlayer, stopPreview, usePlayingPreview } from '../lib/preview';
import { useStarred } from '../lib/useStarred';
import { Avatar } from './Avatar';
import { Chat } from './Chat';
import { PreviewContext } from './PreviewContext';
import { DjRow } from './DjRow';
import { Icon } from './Icon';
import { NowPlaying } from './NowPlaying';
import { QueuePanel } from './QueuePanel';
import { RatLogo } from './RatLogo';
import { RatsPanel } from './RatsPanel';
import { VotePanel } from './VotePanel';

const TOAST_MS = 4_000;

type Panel = 'queue' | 'room' | 'rats';

/** The room screen: queue on the left, stage in the middle, votes and roster on the right. */
export function Room({ me, onSignedOut }: { me: Me; onSignedOut: () => void }) {
    const [toast, setToast] = useState<string>();
    const [panel, setPanel] = useState<Panel>('room');
    const toastTimer = useRef<ReturnType<typeof setTimeout>>();
    const showError = useCallback((message: string) => {
        setToast(message);
        clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(undefined), TOAST_MS);
    }, []);
    const room = useRoom(onSignedOut, showError);
    const starred = useStarred(showError);
    const [playerStatus, setPlayerStatus] = useState<PlayerStatus>('idle');
    const player = useMemo(() => createPlayer(me.testStage ? 'noop' : 'spotify', setPlayerStatus), [me.testStage]);
    const { snapshot } = room;
    const playId = snapshot?.nowPlaying?.playId;

    useEffect(() => {
        if (!me.testStage) {
            loadSpotifySdk().catch(() => setPlayerStatus('error'));
        }

        return () => player.stop();
    }, [me.testStage, player]);

    // A preview owns this device's audio while it plays; Sync during one ends it and returns to the room.
    const previewing = usePlayingPreview() !== undefined;
    const previewAccess = useMemo(
        () => ({ status: playerStatus, start: () => player.start() }),
        [player, playerStatus],
    );

    useEffect(() => {
        bindPreviewPlayer(player);

        return () => {
            stopPreview();
            bindPreviewPlayer(undefined);
        };
    }, [player]);

    useEffect(() => {
        player.sync(snapshot?.nowPlaying, room.clock);
        // Re-sync only when the play changes; snapshots also arrive for votes and queue edits.
    }, [player, playId]);

    const avatars = useMemo(() => {
        const urls = new Map<number, string>();

        for (const person of [...(snapshot?.booth ?? []), ...(snapshot?.members ?? [])]) {
            if (person.avatarUrl) {
                urls.set(person.userId, person.avatarUrl);
            }
        }

        return urls;
    }, [snapshot]);

    const names = useMemo(
        () => [...new Set([...(snapshot?.booth ?? []), ...(snapshot?.members ?? [])].map((p) => p.name))],
        [snapshot],
    );

    const logout = async () => {
        // Signing out locally is right even if the server call failed: the cookie expires anyway.
        await api.logout().catch((error: unknown) => console.warn('[ratos] logout request failed', error));
        onSignedOut();
    };

    return (
        <PreviewContext.Provider value={previewAccess}>
            <div className="app">
                <header className="topbar">
                    <span />
                    <h1 className="room-title">
                        <RatLogo size={28} />
                        <span>Ratos Bar</span>
                        <span className={`conn conn-${room.status}`} title={`Room connection: ${room.status}`} />
                    </h1>
                    <div className="me">
                        <Avatar name={me.displayName} url={me.avatarUrl} userId={me.id} size={32} />
                        <span className="me-name" data-testid="me-name">{me.displayName}</span>
                        {room.status !== 'open' && (
                            <span className="offline" role="status">
                                {room.status === 'closed' ? 'Reconnecting...' : 'Connecting...'}
                            </span>
                        )}
                        <button type="button" onClick={logout}>
                            <span>Log out</span>
                        </button>
                    </div>
                </header>
                {toast && (
                    <div className="toast" role="alert">
                        {toast}
                    </div>
                )}
                {snapshot ? (
                    <main className="layout" data-panel={panel}>
                        <div className="col col-queue">
                            <QueuePanel snapshot={snapshot} send={room.send} starred={starred} onError={showError} />
                        </div>
                        <div className="col col-stage">
                            <NowPlaying
                                snapshot={snapshot}
                                clock={room.clock}
                                send={room.send}
                                onError={showError}
                                starred={starred}
                                listen={{
                                    status: playerStatus,
                                    onStart: () => void player.start(),
                                    // Sync during a preview ends the preview, which brings the room back.
                                    onResume: () => (previewing ? stopPreview() : player.resume()),
                                    onVolume: (v) => player.setVolume(v),
                                }}
                            />
                            <DjRow snapshot={snapshot} />
                            <Chat
                                messages={room.chat}
                                send={room.send}
                                avatars={avatars}
                                names={names}
                                myName={me.displayName}
                                active={panel === 'room'}
                            />
                        </div>
                        <div className="col col-votes">
                            <VotePanel snapshot={snapshot} send={room.send} />
                        </div>
                        <div className="col col-rats">
                            <RatsPanel snapshot={snapshot} refreshKey={room.leaderboardVersion} />
                        </div>
                    </main>
                ) : (
                    <p className="muted connecting">Sneaking into the bar...</p>
                )}
                <nav className="mobilenav" aria-label="Sections">
                    {(
                        [
                            ['queue', 'Queue', 'queue'],
                            ['room', 'Room', 'music'],
                            ['rats', 'Rats', 'thumbs-up'],
                        ] as const
                    ).map(([id, label, icon]) => (
                        <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)}>
                            <Icon name={icon} size={20} />
                            <span>{label}</span>
                        </button>
                    ))}
                </nav>
            </div>
        </PreviewContext.Provider>
    );
}
