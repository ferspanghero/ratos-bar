/**
 * The Spotify playlists the app keeps on each user's own account: "Ratos Bar Queue" (every track
 * they add to their queue) and "Ratos Bar Favorites" (every track they star). Each is created on
 * first use and its id remembered, so the user's playlists are never searched.
 */

import { log } from '@api/log';
import { SpotifyError, type SpotifyProvider } from '@api/spotify/provider';

export type PlaylistKind = 'favorites' | 'queue';

const NAMES: Record<PlaylistKind, string> = { favorites: 'Ratos Bar Favorites', queue: 'Ratos Bar Queue' };

async function stored(db: D1Database, userId: number, kind: PlaylistKind): Promise<string | undefined> {
    const row = await db
        .prepare('SELECT playlist_id FROM user_playlists WHERE user_id = ? AND kind = ?')
        .bind(userId, kind)
        .first<{ playlist_id: string }>();

    return row?.playlist_id;
}

/**
 * The id of the user's playlist of this kind, creating it on first use.
 *
 * Two first uses at once may each create a playlist on Spotify; the first one stored wins, both
 * callers get its id, and the other playlist is left empty on the user's account.
 */
export async function ensurePlaylist(
    db: D1Database,
    spotify: SpotifyProvider,
    accessToken: string,
    userId: number,
    kind: PlaylistKind,
): Promise<string> {
    const existing = await stored(db, userId, kind);

    if (existing) {
        return existing;
    }

    const created = await spotify.createPlaylist(accessToken, NAMES[kind]);
    await db
        .prepare('INSERT OR IGNORE INTO user_playlists (user_id, kind, playlist_id) VALUES (?, ?, ?)')
        .bind(userId, kind, created)
        .run();

    return (await stored(db, userId, kind)) ?? created;
}

/**
 * Best-effort: appends a track to the user's playlist. A Spotify failure (a missing permission, an
 * outage) is logged and reported as `false`; it never fails the action the user took.
 */
export async function appendToPlaylist(
    db: D1Database,
    spotify: SpotifyProvider,
    accessToken: string,
    userId: number,
    kind: PlaylistKind,
    trackUri: string,
): Promise<boolean> {
    return attempt('append', kind, async () => {
        const id = await ensurePlaylist(db, spotify, accessToken, userId, kind);

        try {
            await spotify.addToPlaylist(accessToken, id, trackUri);
        } catch (error) {
            if (!(error instanceof SpotifyError) || error.kind !== 'not_found') {
                throw error;
            }

            // The user deleted the playlist on Spotify: forget it, make a fresh one, and retry once.
            await db.prepare('DELETE FROM user_playlists WHERE user_id = ? AND kind = ?').bind(userId, kind).run();
            const fresh = await ensurePlaylist(db, spotify, accessToken, userId, kind);
            await spotify.addToPlaylist(accessToken, fresh, trackUri);
        }
    });
}

/** Best-effort: removes a track from the user's playlist, if they have one. */
export async function removeFromPlaylist(
    db: D1Database,
    spotify: SpotifyProvider,
    accessToken: string,
    userId: number,
    kind: PlaylistKind,
    trackUri: string,
): Promise<boolean> {
    return attempt('remove', kind, async () => {
        const id = await stored(db, userId, kind);

        if (id) {
            await spotify.removeFromPlaylist(accessToken, id, trackUri);
        }
    });
}

async function attempt(action: string, kind: PlaylistKind, run: () => Promise<void>): Promise<boolean> {
    try {
        await run();

        return true;
    } catch (error) {
        if (!(error instanceof SpotifyError)) {
            throw error;
        }

        log.warn('playlist sync failed', { action, kind, spotify: error.kind });

        return false;
    }
}
