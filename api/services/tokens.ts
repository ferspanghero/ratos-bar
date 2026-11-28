/** Stores Spotify tokens encrypted and hands out a valid access token, refreshing when needed. */

import { decryptSecret, encryptSecret } from '@api/crypto';
import { tokensRepo } from '@api/repos/tokens';
import { SpotifyError, type SpotifyProvider, type TokenGrant } from '@api/spotify/provider';

/** Refresh when the cached access token has this little life left (milliseconds). */
const REFRESH_MARGIN_MS = 60_000;

/** Binds a ciphertext to its owner, so a row copied to another user does not decrypt. */
const aad = (userId: number): string => `user:${userId}`;

/** The user must sign in with Spotify again (no tokens, or the refresh token was revoked). */
export class AuthRequiredError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'AuthRequiredError';
    }
}

/**
 * Encrypts and stores a grant. A grant without a refresh token keeps the stored one.
 *
 * @throws AuthRequiredError when there is no refresh token to keep
 */
export async function saveGrant(
    db: D1Database,
    encKey: string,
    userId: number,
    grant: TokenGrant,
    now: number,
): Promise<void> {
    const existing = grant.refreshToken ? undefined : await tokensRepo.findByUserId(db, userId);
    const refreshTokenEnc = grant.refreshToken
        ? await encryptSecret(grant.refreshToken, encKey, aad(userId))
        : existing?.refreshTokenEnc;

    if (!refreshTokenEnc) {
        throw new AuthRequiredError('Spotify returned no refresh token');
    }

    await tokensRepo.save(
        db,
        userId,
        {
            refreshTokenEnc,
            accessTokenEnc: await encryptSecret(grant.accessToken, encKey, aad(userId)),
            accessExpiresAt: now + grant.expiresInSec * 1000,
        },
        now,
    );
}

export type AccessTokenRequest = {
    db: D1Database;
    encKey: string;
    spotify: SpotifyProvider;
    userId: number;
    now: number;
};

/**
 * A Spotify access token for the user, valid for at least another minute.
 *
 * @throws AuthRequiredError when the user has no tokens or Spotify revoked the refresh token
 * @throws SpotifyError for other refresh failures
 */
export async function getAccessToken(req: AccessTokenRequest): Promise<{ accessToken: string; expiresAt: number }> {
    const stored = await tokensRepo.findByUserId(req.db, req.userId);

    if (!stored) {
        throw new AuthRequiredError('no Spotify tokens for this user');
    }

    if (stored.accessExpiresAt - req.now > REFRESH_MARGIN_MS) {
        return {
            accessToken: await decryptSecret(stored.accessTokenEnc, req.encKey, aad(req.userId)),
            expiresAt: stored.accessExpiresAt,
        };
    }

    let grant: TokenGrant;

    try {
        grant = await req.spotify.refresh(await decryptSecret(stored.refreshTokenEnc, req.encKey, aad(req.userId)));
    } catch (error) {
        if (error instanceof SpotifyError && error.kind === 'invalid_grant') {
            throw new AuthRequiredError('Spotify revoked the refresh token');
        }

        throw error;
    }

    await saveGrant(req.db, req.encKey, req.userId, grant, req.now);

    return { accessToken: grant.accessToken, expiresAt: req.now + grant.expiresInSec * 1000 };
}
