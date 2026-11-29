import { useState } from 'react';
import { initialOf, toneOf } from '@shared/display';

type Props = { name: string; url?: string | undefined; userId?: number; size?: number; className?: string };

/** Round avatar: the Spotify photo when there is one, otherwise the user's initial on a warm tone. */
export function Avatar({ name, url, userId = 0, size = 40, className = '' }: Props) {
    // Remember which URL failed, so a new URL gets its own try.
    const [brokenUrl, setBrokenUrl] = useState<string>();

    if (url && url !== brokenUrl) {
        return (
            <img
                className={`avatar ${className}`}
                src={url}
                alt=""
                width={size}
                height={size}
                referrerPolicy="no-referrer"
                onError={() => setBrokenUrl(url)}
            />
        );
    }

    return (
        <span
            className={`avatar initial ${className}`}
            style={{ width: size, height: size, fontSize: size * 0.45, background: toneOf(userId) }}
            aria-hidden="true"
        >
            {initialOf(name)}
        </span>
    );
}
