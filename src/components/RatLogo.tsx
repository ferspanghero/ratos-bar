/** The Ratos Bar rat (decorative): small ears, long pointed snout, whiskers, and a curling tail. */
export function RatLogo({ size = 32, className }: { size?: number; className?: string }) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 64 64"
            className={className}
            aria-hidden="true"
            focusable="false"
        >
            <path
                d="M47 40 C58 41 62 50 57 57 C54 61 49 60 48 57"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
            />
            <circle cx="20" cy="15" r="7.5" fill="var(--accent)" />
            <circle cx="44" cy="15" r="7.5" fill="var(--accent)" />
            <circle cx="20" cy="15" r="4" fill="var(--accent-ink)" opacity="0.35" />
            <circle cx="44" cy="15" r="4" fill="var(--accent-ink)" opacity="0.35" />
            <path d="M15 26 C15 13 49 13 49 26 C49 38 40 52 32 63 C24 52 15 38 15 26 Z" fill="var(--accent)" />
            <circle cx="25" cy="28" r="2.6" fill="var(--accent-ink)" />
            <circle cx="39" cy="28" r="2.6" fill="var(--accent-ink)" />
            <circle cx="25.8" cy="27.2" r="0.9" fill="var(--text)" />
            <circle cx="39.8" cy="27.2" r="0.9" fill="var(--text)" />
            <circle cx="32" cy="60.5" r="2.8" fill="var(--danger)" />
            <g stroke="var(--text)" strokeWidth="1.1" strokeLinecap="round" opacity="0.7">
                <line x1="28" y1="55" x2="8" y2="50" />
                <line x1="28" y1="57" x2="9" y2="59" />
                <line x1="36" y1="55" x2="56" y2="50" />
                <line x1="36" y1="57" x2="55" y2="59" />
            </g>
        </svg>
    );
}
