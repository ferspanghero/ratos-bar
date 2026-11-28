import { RatLogo } from './RatLogo';

type Props = { url?: string | undefined; size: number; className?: string };

/** Album art, or the rat on a dark tile when the track has none. */
export function TrackArt({ url, size, className = '' }: Props) {
    if (url) {
        return (
            <img
                className={`art ${className}`}
                src={url}
                alt=""
                width={size}
                height={size}
                referrerPolicy="no-referrer"
                loading="lazy"
            />
        );
    }

    return (
        <div className={`art art-fallback ${className}`} style={{ width: size, height: size }}>
            <RatLogo size={Math.round(size * 0.6)} />
        </div>
    );
}
