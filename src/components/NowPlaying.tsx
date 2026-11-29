import { useEffect, useState } from 'react';
import { expectedPositionMs, type ClockSync } from '@shared/playback';
import { formatDuration } from '@shared/display';
import type { ClientMessage, RoomSnapshot } from '@shared/room/protocol';
import { BOOTH_MAX } from '@shared/room/reducer';
import type { Starred } from '../lib/useStarred';
import { Icon } from './Icon';
import { ListenControls, PlayerBanner, type ListenProps } from './ListenControls';
import { AddButton, StarButton } from './TrackButtons';
import { TrackArt } from './TrackArt';

type Props = {
    snapshot: RoomSnapshot;
    clock: ClockSync;
    send: (m: ClientMessage) => void;
    listen: ListenProps;
    starred: Starred;
    onError: (message: string) => void;
};

/** The stage header: current track, DJ controls, listening controls, and progress. */
export function NowPlaying({ snapshot, clock, send, listen, starred, onError }: Props) {
    const play = snapshot.nowPlaying;
    const [, tick] = useState(0);

    useEffect(() => {
        const timer = setInterval(() => tick((n) => n + 1), 500);

        return () => clearInterval(timer);
    }, []);

    const inBooth = snapshot.booth.some((seat) => seat.userId === snapshot.me);
    const full = snapshot.booth.length >= BOOTH_MAX;
    const isDj = play?.djId === snapshot.me;
    const queued = play ? snapshot.myQueue.some((t) => t.uri === play.track.uri) : false;
    const duration = play?.track.durationMs ?? 0;
    const position = play
        ? expectedPositionMs({ startedAt: play.startedAt, durationMs: duration }, clock.serverNow(Date.now()))
        : 0;

    return (
        <section className="nowplaying" aria-label="Now playing">
            <div className="np-head">
                <TrackArt url={play?.track.imageUrl} size={96} className="np-art" />
                <div className="np-info">
                    {play ? (
                        <>
                            <h2 data-testid="now-title">{play.track.name}</h2>
                            <p className="np-artist">{play.track.artists.join(', ')}</p>
                            <p className="muted" data-testid="now-dj">
                                DJ: {play.djName}
                            </p>
                        </>
                    ) : (
                        <>
                            <h2 className="np-silent">Silence</h2>
                            <p className="muted">
                                The rats are waiting. Be a DJ with a track in your queue to start the music.
                            </p>
                        </>
                    )}
                </div>
                <div className="np-actions">
                    <div className="btn-row">
                        {inBooth ? (
                            <button type="button" className="danger" onClick={() => send({ type: 'booth.leave' })}>
                                <Icon name="log-out" />
                                <span>Step down</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                className="primary"
                                disabled={full}
                                onClick={() => send({ type: 'booth.join' })}
                            >
                                <Icon name="log-in" />
                                <span>{full ? 'Booth full' : 'Be a DJ'}</span>
                            </button>
                        )}
                        {play && isDj && (
                            <button type="button" onClick={() => send({ type: 'skip', playId: play.playId })}>
                                <Icon name="skip" />
                                <span>Skip</span>
                            </button>
                        )}
                    </div>
                    <ListenControls {...listen} />
                    {play && (
                        <div className="btn-row">
                            <AddButton track={play.track} queued={queued} onError={onError} />
                            <StarButton track={play.track} starred={starred.ids.has(play.track.id)} onToggle={starred.toggle} />
                        </div>
                    )}
                </div>
            </div>
            {play && (
                <div className="progress" aria-hidden="true">
                    <div className="bar">
                        <div className="fill" style={{ width: `${(position / duration) * 100}%` }} />
                    </div>
                    <div className="times">
                        <span>{formatDuration(position)}</span>
                        <span>{formatDuration(duration)}</span>
                    </div>
                </div>
            )}
            <PlayerBanner status={listen.status} onResume={listen.onResume} />
        </section>
    );
}
