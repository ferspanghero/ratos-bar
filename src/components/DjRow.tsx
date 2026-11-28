import type { RoomSnapshot } from '@shared/room/protocol';
import { Avatar } from './Avatar';
import { DopeBadge } from './DopeBadge';

/** The DJs in the booth, the current one ringed; a badge marks who gave the track a thumbs up. */
export function DjRow({ snapshot }: { snapshot: RoomSnapshot }) {
    const djId = snapshot.nowPlaying?.djId;
    const dope = new Set(snapshot.upVoters);

    return (
        <section className="djrow" aria-label="DJ booth">
            {snapshot.booth.length === 0 ? (
                <p className="muted">No rats on the decks yet.</p>
            ) : (
                <ul className="djs">
                    {snapshot.booth.map((seat) => (
                        <li
                            key={seat.userId}
                            className={`dj${seat.userId === djId ? ' current' : ''}${seat.online ? '' : ' offline'}`}
                            title={`${seat.name}: ${seat.queueLength} queued`}
                        >
                            <div className="avatar-wrap">
                                <Avatar name={seat.name} url={seat.avatarUrl} userId={seat.userId} size={54} />
                                {dope.has(seat.userId) && <DopeBadge />}
                            </div>
                            <span className="dj-name">{seat.name}</span>
                            {!seat.online && <span className="dj-status">offline</span>}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
