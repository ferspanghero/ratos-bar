/** Repository for `users`: one row per Spotify account that has signed in. */

/**
 * A signed-in user. `id` is the app's stable identity; `spotifyId` links the Spotify account;
 * `sessionVersion` must match a session token's for that token to be valid.
 */
export type User = {
    id: number;
    spotifyId: string;
    displayName: string;
    avatarUrl?: string;
    sessionVersion: number;
};

type Row = {
    id: number;
    spotify_id: string;
    display_name: string;
    avatar_url: string | null;
    session_version: number;
};

const COLUMNS = 'id, spotify_id, display_name, avatar_url, session_version';

function mapRow(row: Row): User {
    return {
        id: row.id,
        spotifyId: row.spotify_id,
        displayName: row.display_name,
        ...(row.avatar_url !== null && { avatarUrl: row.avatar_url }),
        sessionVersion: row.session_version,
    };
}

export const usersRepo = {
    /**
     * Creates the user for a Spotify account, or refreshes its profile and login time.
     *
     * @param now epoch milliseconds for `created_at` / `last_login_at`
     */
    async upsertBySpotifyId(
        db: D1Database,
        profile: { spotifyId: string; displayName: string; avatarUrl?: string },
        now: number,
    ): Promise<User> {
        const row = await db
            .prepare(
                `INSERT INTO users (spotify_id, display_name, avatar_url, created_at, last_login_at)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT (spotify_id) DO UPDATE SET
                   display_name = excluded.display_name,
                   avatar_url = excluded.avatar_url,
                   last_login_at = excluded.last_login_at
                 RETURNING ${COLUMNS}`,
            )
            .bind(profile.spotifyId, profile.displayName, profile.avatarUrl ?? null, now, now)
            .first<Row>();

        /* v8 ignore next */
        if (!row) throw new Error('user upsert returned no row');

        return mapRow(row);
    },

    /** Revokes every session the user holds. */
    async bumpSessionVersion(db: D1Database, id: number): Promise<void> {
        await db.prepare('UPDATE users SET session_version = session_version + 1 WHERE id = ?').bind(id).run();
    },

    /** The user with this id, or undefined when none exists. */
    async findById(db: D1Database, id: number): Promise<User | undefined> {
        const row = await db.prepare(`SELECT ${COLUMNS} FROM users WHERE id = ?`).bind(id).first<Row>();

        return row ? mapRow(row) : undefined;
    },
};
