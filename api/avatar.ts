/** Profile photo URLs: the room's browsers load them, so only a short https Spotify image URL is accepted. */

const MAX_LENGTH = 512;
const HOST_SUFFIXES = ['scdn.co', 'spotifycdn.com', 'fbsbx.com', 'facebook.com'];

/** The URL when it is a short https URL on a known image host, otherwise undefined. */
export function safeAvatarUrl(url: unknown): string | undefined {
    if (typeof url !== 'string' || url.length > MAX_LENGTH) {
        return undefined;
    }

    try {
        const parsed = new URL(url);
        const { protocol, hostname } = parsed;
        const known = HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
        const plain = !parsed.username && !parsed.password && !parsed.port;

        // The parser normalizes (trims, strips tabs and newlines): return what it checked.
        return protocol === 'https:' && known && plain && parsed.href.length <= MAX_LENGTH ? parsed.href : undefined;
    } catch {
        return undefined;
    }
}
