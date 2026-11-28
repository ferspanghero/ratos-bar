/**
 * Crypto primitives over Web Crypto (available in Workers and Node 22+): HMAC-signed expiring
 * tokens for cookies, AES-GCM encryption for stored Spotify tokens, and PKCE for OAuth.
 */

const encoder = new TextEncoder();
const IV_BYTES = 12;
const AES_KEY_BYTES = 32;

/**
 * Signs a payload into `<base64url-json>.<base64url-hmac>`.
 *
 * @param payload JSON-serializable data; `exp` (epoch milliseconds) bounds its lifetime
 */
export async function signToken(payload: { exp: number } & Record<string, unknown>, secret: string): Promise<string> {
    const data = toBase64Url(encoder.encode(JSON.stringify(payload)));

    return `${data}.${await hmac(data, secret)}`;
}

/**
 * Verifies a token from `signToken`.
 *
 * @returns the payload (callers must narrow it), or undefined when malformed, forged, or expired
 */
export async function verifyToken(token: string, secret: string, now: number): Promise<unknown> {
    const [data, sig, extra] = token.split('.');

    if (!data || !sig || extra !== undefined) {
        return undefined;
    }

    if (!constantTimeEqual(sig, await hmac(data, secret))) {
        return undefined;
    }

    let payload: unknown;

    try {
        payload = JSON.parse(new TextDecoder().decode(fromBase64Url(data)));
    } catch {
        return undefined;
    }

    const exp = (payload as { exp?: unknown } | null)?.exp;

    return typeof exp === 'number' && exp > now ? payload : undefined;
}

/**
 * Encrypts a secret with AES-GCM-256 under a fresh random IV.
 *
 * @param keyB64 base64 of exactly 32 key bytes
 * @param context additional authenticated data (e.g. the owning row); decryption needs the same
 * @returns base64 of `iv || ciphertext`
 */
export async function encryptSecret(plain: string, keyB64: string, context = ''): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const key = await aesKey(keyB64);
    const sealed = new Uint8Array(
        await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv, additionalData: encoder.encode(context) },
            key,
            encoder.encode(plain),
        ),
    );
    const out = new Uint8Array(IV_BYTES + sealed.length);
    out.set(iv);
    out.set(sealed, IV_BYTES);

    return toBase64(out);
}

/**
 * Decrypts a value from `encryptSecret`. Throws when the key or context is wrong or the data was
 * altered.
 */
export async function decryptSecret(sealedB64: string, keyB64: string, context = ''): Promise<string> {
    const bytes = fromBase64(sealedB64);
    const key = await aesKey(keyB64);
    const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, IV_BYTES), additionalData: encoder.encode(context) },
        key,
        bytes.slice(IV_BYTES),
    );

    return new TextDecoder().decode(plain);
}

/** A PKCE code verifier and its S256 challenge. */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
    const verifier = randomToken(48);
    const digest = await crypto.subtle.digest('SHA-256', encoder.encode(verifier));

    return { verifier, challenge: toBase64Url(new Uint8Array(digest)) };
}

/** A random URL-safe string from `bytes` random bytes. */
export function randomToken(bytes = 16): string {
    return toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

async function aesKey(keyB64: string): Promise<CryptoKey> {
    const raw = fromBase64(keyB64);

    if (raw.length !== AES_KEY_BYTES) {
        throw new Error(`token encryption key must be ${AES_KEY_BYTES} bytes`);
    }

    return crypto.subtle.importKey('raw', raw as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function hmac(data: string, secret: string): Promise<string> {
    const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
        'sign',
    ]);

    return toBase64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(data))));
}

function constantTimeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) {
        return false;
    }

    let diff = 0;

    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }

    return diff === 0;
}

function toBase64(bytes: Uint8Array): string {
    let binary = '';

    for (const b of bytes) {
        binary += String.fromCharCode(b);
    }

    return btoa(binary);
}

function fromBase64(s: string): Uint8Array {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

function toBase64Url(bytes: Uint8Array): string {
    return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
    return fromBase64(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
}
