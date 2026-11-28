/** Issues and reads the session cookie. */

import type { Context } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { signToken, verifyToken } from '@api/crypto';
import type { User } from '@api/repos/users';
import type { AppEnv } from '@api/types';

export const SESSION_COOKIE = 'rb_session';
const SESSION_TTL_MS = 30 * 24 * 3_600_000;

/** A verified session: the user it names and the session version it was issued under. */
export type SessionClaims = { uid: number; sv: number };

/** Sets a signed 30-day session cookie bound to the user's current session version. */
export async function startSession(c: Context<AppEnv>, user: User, now: number): Promise<void> {
    const token = await signToken(
        { typ: 'session', uid: user.id, sv: user.sessionVersion, exp: now + SESSION_TTL_MS },
        c.env.SESSION_SECRET,
    );
    setCookie(c, SESSION_COOKIE, token, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: SESSION_TTL_MS / 1000,
    });
}

/** The claims of a valid, unexpired session cookie, or undefined. */
export async function readSession(c: Context<AppEnv>, now: number): Promise<SessionClaims | undefined> {
    const token = getCookie(c, SESSION_COOKIE);
    const payload = token ? await verifyToken(token, c.env.SESSION_SECRET, now) : undefined;
    const claims = payload as { typ?: unknown; uid?: unknown; sv?: unknown } | undefined;

    if (claims?.typ !== 'session' || typeof claims.uid !== 'number' || typeof claims.sv !== 'number') {
        return undefined;
    }

    return { uid: claims.uid, sv: claims.sv };
}
