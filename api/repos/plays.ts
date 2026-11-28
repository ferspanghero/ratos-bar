/** Repository for `plays`: the finished-play history the leaderboard is computed from. */

import type { PlayRecord } from '@shared/room/types';

/** One DJ's all-time standing: points are the sum of thumbs up across their plays. */
export type LeaderboardRow = {
    userId: number;
    displayName: string;
    points: number;
    plays: number;
};

export const playsRepo = {
    /** Records one finished play. */
    async insert(db: D1Database, play: PlayRecord): Promise<void> {
        await db
            .prepare(
                `INSERT INTO plays (dj_user_id, track_uri, track_name, artists, started_at, ended_at, ups, downs, end_reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
                play.djId,
                play.track.uri,
                play.track.name,
                play.track.artists.join(', '),
                play.startedAt,
                play.endedAt,
                play.ups,
                play.downs,
                play.endReason,
            )
            .run();
    },

    /** Every DJ with at least one play, by points, then plays, then display name. */
    async leaderboard(db: D1Database): Promise<LeaderboardRow[]> {
        const { results } = await db
            .prepare(
                `SELECT u.id AS userId, u.display_name AS displayName, SUM(p.ups) AS points, COUNT(*) AS plays
                 FROM plays p JOIN users u ON u.id = p.dj_user_id
                 GROUP BY u.id
                 ORDER BY points DESC, plays DESC, displayName ASC`,
            )
            .all<LeaderboardRow>();

        return results;
    },
};
