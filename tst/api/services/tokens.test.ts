import { describe, expect, test } from 'vitest';
import { randomBytes } from 'node:crypto';
import { decryptSecret } from '@api/crypto';
import { tokensRepo } from '@api/repos/tokens';
import { usersRepo } from '@api/repos/users';
import { AuthRequiredError, getAccessToken, saveGrant } from '@api/services/tokens';
import { SpotifyError, type SpotifyProvider, type TokenGrant } from '@api/spotify/provider';
import { createFakeSpotify } from '@api/spotify/fake';
import { createTestDb } from '../testdb';

const KEY = randomBytes(32).toString('base64');

/** A provider whose refresh answers with `grant` (or throws `error`) and counts calls. */
function refreshingProvider(outcome: TokenGrant | Error): SpotifyProvider & { refreshes: string[] } {
    const refreshes: string[] = [];

    return {
        ...createFakeSpotify(),
        refreshes,
        async refresh(token: string) {
            refreshes.push(token);
            if (outcome instanceof Error) throw outcome;

            return outcome;
        },
    };
}

async function setup(): Promise<{ db: D1Database; userId: number }> {
    const db = createTestDb();
    const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 0);

    return { db, userId: user.id };
}

describe('saveGrant', () => {
    test('storesEncryptedTokensWithExpiry', async () => {
        // Arrange
        const { db, userId } = await setup();

        // Act
        await saveGrant(db, KEY, userId, { accessToken: 'plain-access', refreshToken: 'rt', expiresInSec: 3600 }, 1_000);

        // Assert
        const stored = await tokensRepo.findByUserId(db, userId);
        expect(stored?.accessExpiresAt).toBe(1_000 + 3_600_000);
        expect(stored?.accessTokenEnc).not.toContain('plain-access');
        expect(await decryptSecret(stored?.refreshTokenEnc ?? '', KEY, `user:${userId}`)).toBe('rt');
    });

    test('rejectsTokensCopiedFromAnotherUsersRow', async () => {
        // Arrange
        const { db, userId } = await setup();
        const other = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp2', displayName: 'Bia' }, 0);
        await saveGrant(db, KEY, userId, { accessToken: 'at', refreshToken: 'rt', expiresInSec: 3600 }, 0);
        await tokensRepo.save(db, other.id, (await tokensRepo.findByUserId(db, userId))!, 0);

        // Act, Assert
        await expect(
            getAccessToken({ db, encKey: KEY, spotify: createFakeSpotify(), userId: other.id, now: 0 }),
        ).rejects.toThrow();
    });

    test('rejectsFirstGrantWithoutRefreshToken', async () => {
        // Arrange
        const { db, userId } = await setup();

        // Act, Assert
        await expect(saveGrant(db, KEY, userId, { accessToken: 'at', expiresInSec: 3600 }, 0)).rejects.toThrow(
            AuthRequiredError,
        );
    });
});

describe('getAccessToken', () => {
    test('returnsCachedTokenWhenMoreThanAMinuteRemains', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'cached', refreshToken: 'rt', expiresInSec: 3600 }, 0);
        const spotify = refreshingProvider(new Error('should not refresh'));
        const now = 3_600_000 - 60_001;

        // Act
        const token = await getAccessToken({ db, encKey: KEY, spotify, userId, now });

        // Assert
        expect(token).toEqual({ accessToken: 'cached', expiresAt: 3_600_000 });
        expect(spotify.refreshes).toEqual([]);
    });

    test('refreshesWhenAMinuteOrLessRemains', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'old', refreshToken: 'rt', expiresInSec: 3600 }, 0);
        const spotify = refreshingProvider({ accessToken: 'new', expiresInSec: 3600 });
        const now = 3_600_000 - 60_000;

        // Act
        const token = await getAccessToken({ db, encKey: KEY, spotify, userId, now });

        // Assert
        expect(token).toEqual({ accessToken: 'new', expiresAt: now + 3_600_000 });
        expect(spotify.refreshes).toEqual(['rt']);
    });

    test('keepsExistingRefreshTokenWhenNoneIsRotated', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'old', refreshToken: 'rt', expiresInSec: 0 }, 0);
        const spotify = refreshingProvider({ accessToken: 'new', expiresInSec: 3600 });

        // Act
        await getAccessToken({ db, encKey: KEY, spotify, userId, now: 10 });

        // Assert
        const stored = await tokensRepo.findByUserId(db, userId);
        expect(await decryptSecret(stored?.refreshTokenEnc ?? '', KEY, `user:${userId}`)).toBe('rt');
        expect(await decryptSecret(stored?.accessTokenEnc ?? '', KEY, `user:${userId}`)).toBe('new');
    });

    test('storesRotatedRefreshToken', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'old', refreshToken: 'rt', expiresInSec: 0 }, 0);
        const spotify = refreshingProvider({ accessToken: 'new', refreshToken: 'rt2', expiresInSec: 3600 });

        // Act
        await getAccessToken({ db, encKey: KEY, spotify, userId, now: 10 });

        // Assert
        const stored = await tokensRepo.findByUserId(db, userId);
        expect(await decryptSecret(stored?.refreshTokenEnc ?? '', KEY, `user:${userId}`)).toBe('rt2');
    });

    test('requiresSignInWhenRefreshTokenIsRevoked', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'old', refreshToken: 'rt', expiresInSec: 0 }, 0);
        const spotify = refreshingProvider(new SpotifyError('invalid_grant', 'revoked'));

        // Act, Assert
        await expect(getAccessToken({ db, encKey: KEY, spotify, userId, now: 10 })).rejects.toThrow(AuthRequiredError);
    });

    test('propagatesOtherRefreshFailures', async () => {
        // Arrange
        const { db, userId } = await setup();
        await saveGrant(db, KEY, userId, { accessToken: 'old', refreshToken: 'rt', expiresInSec: 0 }, 0);
        const spotify = refreshingProvider(new SpotifyError('upstream', 'down'));

        // Act, Assert
        await expect(getAccessToken({ db, encKey: KEY, spotify, userId, now: 10 })).rejects.toMatchObject({
            kind: 'upstream',
        });
    });

    test('requiresSignInWhenUserHasNoTokens', async () => {
        // Arrange
        const { db, userId } = await setup();

        // Act, Assert
        await expect(
            getAccessToken({ db, encKey: KEY, spotify: createFakeSpotify(), userId, now: 0 }),
        ).rejects.toThrow(AuthRequiredError);
    });
});
