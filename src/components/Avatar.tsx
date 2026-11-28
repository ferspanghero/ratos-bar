import { useState } from 'react';
import { initialOf } from '@shared/display';

const TONES = ['#f5a524', '#e08a1e', '#c98a3b', '#d9b26f', '#b5772a', '#e6c07b'];

type Props = { name: string; url?: string | undefined; userId?: number; size?: number; className?: string };

/** Round avatar: the Spotify photo when there is one, otherwise the user's initial on a warm tone. */
export function Avatar({ name, url, userId = 0, size = 40, className = '' }: Props) {
    const [broken, setBroken] = useState(false);

    if (url && !broken) {
        return (
            <img
                className={`avatar ${className}`}
                src={url}
                alt=""
                width={size}
                height={size}
                referrerPolicy="no-referrer"
                onError={() => setBroken(true)}
            />
        );
    }

    return (
        <span
            className={`avatar initial ${className}`}
            style={{ width: size, height: size, fontSize: size * 0.45, background: TONES[userId % TONES.length] ?? '#f5a524' }}
            aria-hidden="true"
        >
            {initialOf(name)}
        </span>
    );
}
