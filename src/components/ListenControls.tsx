import { useState } from 'react';
import type { PlayerStatus } from '../lib/player';
import { Icon } from './Icon';

export type ListenProps = {
    status: PlayerStatus;
    onStart: () => void;
    onResume: () => void;
    onVolume: (volume: number) => void;
};

const BANNERS: Partial<Record<PlayerStatus, string>> = {
    'premium-required': 'Spotify Premium is required to listen. You can still chat, vote and DJ.',
    'auth-error': 'Spotify sign-in expired. Log out and sign in again to listen.',
    unavailable: 'This track is unavailable for you. You will pick up at the next track.',
    error: 'The Spotify player could not start. Try a desktop browser, then reload.',
};

/** Start listening (a click browsers require before audio), then Sync and volume. */
export function ListenControls({ status, onStart, onResume, onVolume }: ListenProps) {
    const [volume, setVolume] = useState(0.8);
    const [open, setOpen] = useState(false);

    if (status === 'idle' || status === 'starting') {
        return (
            <div className="btn-row">
                <button type="button" className="primary" onClick={onStart} disabled={status === 'starting'}>
                    <Icon name="volume" />
                    <span>{status === 'starting' ? 'Starting...' : 'Start listening'}</span>
                </button>
            </div>
        );
    }

    return (
        <div className="btn-row">
            <button type="button" onClick={onResume} title="Re-sync with the room">
                <Icon name="sync" />
                <span>Sync</span>
            </button>
            <div className="volume">
                <button type="button" aria-label="Volume" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
                    <Icon name="volume" />
                </button>
                {open && (
                    <div className="volume-pop">
                        <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={volume}
                            aria-label="Volume level"
                            onChange={(e) => {
                                setVolume(Number(e.target.value));
                                onVolume(Number(e.target.value));
                            }}
                        />
                    </div>
                )}
            </div>
        </div>
    );
}

/** Explains a player problem; chat, votes, queue and booth keep working underneath. */
export function PlayerBanner({ status, onResume }: Pick<ListenProps, 'status' | 'onResume'>) {
    const text = BANNERS[status];

    if (status === 'moved') {
        return (
            <p className="banner" role="status">
                Playback moved to another device.{' '}
                <button type="button" onClick={onResume}>
                    <span>Resume here</span>
                </button>
            </p>
        );
    }

    return text ? (
        <p className="banner" role="status">
            {text}
        </p>
    ) : null;
}
