/** Repository for `spotify_tokens`: each user's encrypted Spotify OAuth tokens. */

/** Encrypted token pair plus the access token's expiry (epoch milliseconds). */
export type StoredTokens = {
    refreshTokenEnc: string;
    accessTokenEnc: string;
    accessExpiresAt: number;
};

type Row = { refresh_token_enc: string; access_token_enc: string; access_expires_at: number };

export const tokensRepo = {
    /** Stores (or replaces) a user's tokens. */
    async save(db: D1Database, userId: number, tokens: StoredTokens, now: number): Promise<void> {
        await db
            .prepare(
                `INSERT INTO spotify_tokens (user_id, refresh_token_enc, access_token_enc, access_expires_at, updated_at)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT (user_id) DO UPDATE SET
                   refresh_token_enc = excluded.refresh_token_enc,
                   access_token_enc = excluded.access_token_enc,
                   access_expires_at = excluded.access_expires_at,
                   updated_at = excluded.updated_at`,
            )
            .bind(userId, tokens.refreshTokenEnc, tokens.accessTokenEnc, tokens.accessExpiresAt, now)
            .run();
    },

    /** A user's stored tokens, or undefined when they have never signed in. */
    async findByUserId(db: D1Database, userId: number): Promise<StoredTokens | undefined> {
        const row = await db
            .prepare('SELECT refresh_token_enc, access_token_enc, access_expires_at FROM spotify_tokens WHERE user_id = ?')
            .bind(userId)
            .first<Row>();

        return row
            ? {
                  refreshTokenEnc: row.refresh_token_enc,
                  accessTokenEnc: row.access_token_enc,
                  accessExpiresAt: row.access_expires_at,
              }
            : undefined;
    },
};
