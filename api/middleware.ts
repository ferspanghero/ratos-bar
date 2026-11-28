/** Request guards: session authentication and same-origin enforcement. */

import type { Context, MiddlewareHandler } from 'hono';
import { apiError } from '@api/http';
import { usersRepo } from '@api/repos/users';
import { readSession } from '@api/session';
import type { AppEnv } from '@api/types';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Whether test-only routes are live: the TEST stage AND a loopback host, so a stray
 * `DEPLOYMENT_STAGE` on a deployed Worker still cannot expose them.
 */
export function isTestStage(c: Context<AppEnv>): boolean {
    return c.env.DEPLOYMENT_STAGE === 'TEST' && LOOPBACK.has(new URL(c.req.url).hostname);
}

/** The app's own origin, taken from the registered OAuth redirect URI. */
export function appOrigin(c: Context<AppEnv>): string {
    return new URL(c.env.SPOTIFY_REDIRECT_URI).origin;
}

/** Whether the request's `Origin` header names the app itself. */
export function isSameOrigin(c: Context<AppEnv>): boolean {
    return c.req.header('origin') === appOrigin(c);
}

/**
 * Rejects state-changing requests from other origins (CSRF defense on top of `SameSite=Lax`).
 * A missing `Origin` is rejected too; browsers always send it on cross-site and POST requests.
 */
export const requireOrigin: MiddlewareHandler<AppEnv> = async (c, next) => {
    if (!isSameOrigin(c)) {
        return apiError(c, 403, 'FORBIDDEN', 'cross-origin request rejected');
    }

    await next();

    return undefined;
};

/**
 * Builds the session guard; it loads the signed-in user into `c.var.user`. A session issued before
 * the user's last logout (an older session version) is rejected.
 */
export function requireUser(now: () => number): MiddlewareHandler<AppEnv> {
    return async (c, next) => {
        const session = await readSession(c, now());
        const user = session ? await usersRepo.findById(c.env.DB, session.uid) : undefined;

        if (!user || user.sessionVersion !== session?.sv) {
            return apiError(c, 401, 'UNAUTHENTICATED', 'sign in with Spotify');
        }

        c.set('user', user);
        await next();

        return undefined;
    };
}
