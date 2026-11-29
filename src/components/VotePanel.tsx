import { needleAngle } from '@shared/display';
import type { ClientMessage, RoomSnapshot } from '@shared/room/protocol';
import type { Vote } from '@shared/room/types';
import { Icon } from './Icon';

type Props = { snapshot: RoomSnapshot; send: (m: ClientMessage) => void };

/** Half-circle dial; the needle leans toward thumbs up or down with the room's votes. */
function Dial({ angle }: { angle: number }) {
    return (
        <svg className="dial" viewBox="0 0 200 110" aria-hidden="true" focusable="false">
            <path
                className="dial-nope"
                d="M20 100 A80 80 0 0 1 100 20"
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
            />
            <path
                className="dial-dope"
                d="M100 20 A80 80 0 0 1 180 100"
                fill="none"
                strokeWidth="6"
                strokeLinecap="round"
            />
            <g className="needle" style={{ transform: `rotate(${angle}deg)`, transformOrigin: '100px 100px' }}>
                <line x1="100" y1="100" x2="100" y2="34" strokeWidth="3" strokeLinecap="round" />
            </g>
            <circle className="dial-hub" cx="100" cy="100" r="7" />
        </svg>
    );
}

/** Thumbs down and up with the vote dial between them. The DJ cannot vote on their own track. */
export function VotePanel({ snapshot, send }: Props) {
    const play = snapshot.nowPlaying;
    const voters = snapshot.members.filter((m) => m.userId !== play?.djId).length;
    const angle = play ? needleAngle(snapshot.tally.ups, snapshot.tally.downs, voters) : 0;
    const disabled = !play || play.djId === snapshot.me;
    const vote = (value: Vote) => {
        if (play) {
            send({ type: 'vote', playId: play.playId, value: snapshot.myVote === value ? null : value });
        }
    };

    return (
        <section className="votepanel" aria-label="Votes">
            <Dial angle={angle} />
            <button
                type="button"
                className={`vote nope${snapshot.myVote === 'down' ? ' on' : ''}`}
                aria-label={`Thumbs down, ${snapshot.tally.downs} so far`}
                aria-pressed={snapshot.myVote === 'down'}
                disabled={disabled}
                onClick={() => vote('down')}
            >
                <Icon name="thumbs-down" size={26} />
                <span className="vote-label">Nope</span>
                <span className="vote-count" data-testid="downs">
                    {snapshot.tally.downs}
                </span>
            </button>
            <button
                type="button"
                className={`vote dope${snapshot.myVote === 'up' ? ' on' : ''}`}
                aria-label={`Thumbs up, ${snapshot.tally.ups} so far`}
                aria-pressed={snapshot.myVote === 'up'}
                disabled={disabled}
                onClick={() => vote('up')}
            >
                <Icon name="thumbs-up" size={26} />
                <span className="vote-label">Dope</span>
                <span className="vote-count" data-testid="ups">
                    {snapshot.tally.ups}
                </span>
            </button>
        </section>
    );
}
