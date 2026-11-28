import { describe, expect, test } from 'vitest';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
    createPkcePair,
    decryptSecret,
    encryptSecret,
    randomToken,
    signToken,
    verifyToken,
} from '@api/crypto';

const SECRET = 'test-session-secret-that-is-long-enough';
const KEY = randomBytes(32).toString('base64');

describe('signToken and verifyToken', () => {
    test('roundTripsPayloadBeforeExpiry', async () => {
        // Arrange
        const token = await signToken({ uid: 7, exp: 2_000 }, SECRET);

        // Act
        const payload = await verifyToken(token, SECRET, 1_999);

        // Assert
        expect(payload).toEqual({ uid: 7, exp: 2_000 });
    });

    test('rejectsTokenAtExpiry', async () => {
        // Arrange
        const token = await signToken({ uid: 7, exp: 2_000 }, SECRET);

        // Act
        const payload = await verifyToken(token, SECRET, 2_000);

        // Assert
        expect(payload).toBeUndefined();
    });

    test('rejectsTokenSignedWithAnotherSecret', async () => {
        // Arrange
        const token = await signToken({ uid: 7, exp: 2_000 }, 'other-secret');

        // Act
        const payload = await verifyToken(token, SECRET, 1);

        // Assert
        expect(payload).toBeUndefined();
    });

    test('rejectsTamperedPayload', async () => {
        // Arrange
        const token = await signToken({ uid: 7, exp: 2_000 }, SECRET);
        const forged = Buffer.from(JSON.stringify({ uid: 1, exp: 2_000 })).toString('base64url');
        const tampered = `${forged}.${token.split('.')[1]}`;

        // Act
        const payload = await verifyToken(tampered, SECRET, 1);

        // Assert
        expect(payload).toBeUndefined();
    });

    test.each(['', 'abc', 'a.b.c', '.sig', 'data.'])('rejectsMalformedToken %j', async (token) => {
        // Act
        const payload = await verifyToken(token, SECRET, 1);

        // Assert
        expect(payload).toBeUndefined();
    });

    test('rejectsSignedPayloadWithoutExpiry', async () => {
        // Arrange
        const token = await signToken({ uid: 7 } as unknown as { exp: number }, SECRET);

        // Act
        const payload = await verifyToken(token, SECRET, 1);

        // Assert
        expect(payload).toBeUndefined();
    });

    test('rejectsValidlySignedNonJsonPayload', async () => {
        // Arrange
        const data = Buffer.from('not json').toString('base64url');
        const sig = createHmac('sha256', SECRET).update(data).digest('base64url');

        // Act
        const payload = await verifyToken(`${data}.${sig}`, SECRET, 1);

        // Assert
        expect(payload).toBeUndefined();
    });
});

describe('encryptSecret and decryptSecret', () => {
    test('roundTripsPlaintext', async () => {
        // Arrange
        const plain = 'refresh-token-value';

        // Act
        const sealed = await encryptSecret(plain, KEY);

        // Assert
        expect(sealed).not.toContain(plain);
        expect(await decryptSecret(sealed, KEY)).toBe(plain);
    });

    test('usesFreshIvPerEncryption', async () => {
        // Act
        const a = await encryptSecret('same', KEY);
        const b = await encryptSecret('same', KEY);

        // Assert
        expect(a).not.toBe(b);
    });

    test('throwsOnTamperedCiphertext', async () => {
        // Arrange
        const sealed = Buffer.from(await encryptSecret('value', KEY), 'base64');
        sealed[sealed.length - 1] = (sealed[sealed.length - 1] ?? 0) ^ 1;

        // Act, Assert
        await expect(decryptSecret(sealed.toString('base64'), KEY)).rejects.toThrow();
    });

    test('throwsWithWrongKey', async () => {
        // Arrange
        const sealed = await encryptSecret('value', KEY);

        // Act, Assert
        await expect(decryptSecret(sealed, randomBytes(32).toString('base64'))).rejects.toThrow();
    });

    test('bindsCiphertextToItsContext', async () => {
        // Arrange
        const sealed = await encryptSecret('value', KEY, 'user:1');

        // Act, Assert
        expect(await decryptSecret(sealed, KEY, 'user:1')).toBe('value');
        await expect(decryptSecret(sealed, KEY, 'user:2')).rejects.toThrow();
    });

    test('rejectsKeyOfWrongLength', async () => {
        // Act, Assert
        await expect(encryptSecret('value', randomBytes(16).toString('base64'))).rejects.toThrow(/32 bytes/);
    });
});

describe('createPkcePair', () => {
    test('derivesS256ChallengeFromVerifier', async () => {
        // Act
        const { verifier, challenge } = await createPkcePair();

        // Assert
        expect(verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/);
        expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    });
});

describe('randomToken', () => {
    test('returnsDistinctUrlSafeValues', () => {
        // Act
        const a = randomToken();
        const b = randomToken();

        // Assert
        expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(a).not.toBe(b);
    });
});
