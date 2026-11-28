import { describe, expect, test } from 'vitest';
import { tokensRepo } from '@api/repos/tokens';
import { usersRepo } from '@api/repos/users';
import { createTestDb } from '../testdb';

describe('tokensRepo', () => {
    test('savesAndReadsTokens', async () => {
        // Arrange
        const db = createTestDb();
        const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 1);
        const tokens = { refreshTokenEnc: 'r1', accessTokenEnc: 'a1', accessExpiresAt: 5000 };

        // Act
        await tokensRepo.save(db, user.id, tokens, 1);

        // Assert
        expect(await tokensRepo.findByUserId(db, user.id)).toEqual(tokens);
    });

    test('overwritesTokensOnRepeatSave', async () => {
        // Arrange
        const db = createTestDb();
        const user = await usersRepo.upsertBySpotifyId(db, { spotifyId: 'sp1', displayName: 'Ana' }, 1);
        await tokensRepo.save(db, user.id, { refreshTokenEnc: 'r1', accessTokenEnc: 'a1', accessExpiresAt: 5000 }, 1);
        const next = { refreshTokenEnc: 'r2', accessTokenEnc: 'a2', accessExpiresAt: 9000 };

        // Act
        await tokensRepo.save(db, user.id, next, 2);

        // Assert
        expect(await tokensRepo.findByUserId(db, user.id)).toEqual(next);
    });

    test('returnsUndefinedWhenUserHasNoTokens', async () => {
        // Arrange
        const db = createTestDb();

        // Act
        const found = await tokensRepo.findByUserId(db, 1);

        // Assert
        expect(found).toBeUndefined();
    });
});
