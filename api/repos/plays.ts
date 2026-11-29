/** Repository for `plays`: the finished-play history the leaderboard is computed from. */

import { safeAvatarUrl } from '@api/avatar';
import type { EndReason, PlayRecord } from '@shared/room/types';

/** One DJ's all-time standing: points are the sum of thumbs up across their plays. */
export type LeaderboardRow = {
    userId: number;
    displayName: string;
    avatarUrl?: string;
    points: number;
    plays: number;
};

/** One finished play as the history list shows it. */
export type HistoryRow = {
    id: number;
    trackName: string;
    artists: string;
    imageUrl?: string;
    djId: number;
    djName: string;
    endedAt: number;
    ups: number;
    downs: number;
    endReason: EndReason;
};

type HistoryRecord = Omit<HistoryRow, 'imageUrl'> & { imageUrl: string | null };

export const playsRepo = {
    /** Records one finished play. */
    async insert(db: D1Database, play: PlayRecord): Promise<void> {
        await db
            .prepare(
                `INSERT INTO plays (dj_user_id, track_uri, track_name, artists, image_url, started_at, ended_at, ups, downs, end_reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
                play.djId,
                play.track.uri,
                play.track.name,
                play.track.artists.join(', '),
                play.track.imageUrl ?? null,
                play.startedAt,
                play.endedAt,
                play.ups,
                play.downs,
                play.endReason,
            )
            .run();
    },

    /** The most recent finished plays, newest first. */
    async recent(db: D1Database, limit: number): Promise<HistoryRow[]> {
        const { results } = await db
            .prepare(
                `SELECT p.id AS id, p.track_name AS trackName, p.artists AS artists, p.image_url AS imageUrl,
                        p.dj_user_id AS djId, u.display_name AS djName, p.ended_at AS endedAt,
                        p.ups AS ups, p.downs AS downs, p.end_reason AS endReason
                 FROM plays p JOIN users u ON u.id = p.dj_user_id
                 ORDER BY p.ended_at DESC, p.id DESC
                 LIMIT ?`,
            )
            .bind(limit)
            .all<HistoryRecord>();

        return results.map(({ imageUrl, ...row }) => ({ ...row, ...(imageUrl !== null && { imageUrl }) }));
    },

    /** Every DJ with at least one play, by points, then plays, then display name. */
    async leaderboard(db: D1Database): Promise<LeaderboardRow[]> {
        const { results } = await db
            .prepare(
                `SELECT u.id AS userId, u.display_name AS displayName, u.avatar_url AS avatarUrl, SUM(p.ups) AS points, COUNT(*) AS plays
                 FROM plays p JOIN users u ON u.id = p.dj_user_id
                 GROUP BY u.id
                 ORDER BY points DESC, plays DESC, displayName ASC`,
            )
            .all<Omit<LeaderboardRow, 'avatarUrl'> & { avatarUrl: string | null }>();

        // Rows written before the avatar check existed may hold any URL; never pass those on.
        return results.map(({ avatarUrl, ...row }) => {
            const safe = safeAvatarUrl(avatarUrl);

            return { ...row, ...(safe && { avatarUrl: safe }) };
        });
    },
};
