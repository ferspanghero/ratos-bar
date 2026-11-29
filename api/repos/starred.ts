/** Repository for `starred`: each user's personal list of starred tracks. */

import type { Track } from '@shared/room/types';

export const starredRepo = {
    /** A user's starred tracks, most recently starred first. */
    async list(db: D1Database, userId: number): Promise<Track[]> {
        const { results } = await db
            .prepare('SELECT track_json FROM starred WHERE user_id = ? ORDER BY starred_at DESC, rowid DESC')
            .bind(userId)
            .all<{ track_json: string }>();

        return results.map((row) => JSON.parse(row.track_json) as Track);
    },

    /** Stars a track; false when it was already starred (the stored copy is left as it was). */
    async add(db: D1Database, userId: number, track: Track, now: number): Promise<boolean> {
        const { meta } = await db
            .prepare('INSERT OR IGNORE INTO starred (user_id, track_id, track_json, starred_at) VALUES (?, ?, ?, ?)')
            .bind(userId, track.id, JSON.stringify(track), now)
            .run();

        return meta.changes === 1;
    },

    /** Unstars a track; false when it was not starred. */
    async remove(db: D1Database, userId: number, trackId: string): Promise<boolean> {
        const { meta } = await db
            .prepare('DELETE FROM starred WHERE user_id = ? AND track_id = ?')
            .bind(userId, trackId)
            .run();

        return meta.changes === 1;
    },
};
