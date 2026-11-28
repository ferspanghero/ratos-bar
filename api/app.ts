/** Builds the Hono app. `api/index.ts` serves it; tests build it with injected dependencies. */

import { Hono } from 'hono';
import { log } from '@api/log';
import { authRoutes } from '@api/routes/auth';
import { roomRoutes } from '@api/routes/room';
import { createFakeSpotify } from '@api/spotify/fake';
import type { SpotifyProvider } from '@api/spotify/provider';
import { createRealSpotify } from '@api/spotify/real';
import type { AppEnv, Bindings } from '@api/types';

/** Dependencies the routes read through, so tests control the clock and Spotify. */
export type AppDeps = {
    now: () => number;
    spotify: (env: Bindings) => SpotifyProvider;
};

/** Real Spotify, except in the TEST stage, which uses the in-memory fake. */
export function defaultSpotify(env: Bindings): SpotifyProvider {
    if (env.DEPLOYMENT_STAGE === 'TEST') {
        return createFakeSpotify();
    }

    return createRealSpotify({
        clientId: env.SPOTIFY_CLIENT_ID,
        clientSecret: env.SPOTIFY_CLIENT_SECRET,
        redirectUri: env.SPOTIFY_REDIRECT_URI,
        fetch: (input, init) => fetch(input, init),
    });
}

/** Wires the API routes and the error envelope over the given (or default) dependencies. */
export function buildApp(overrides: Partial<AppDeps> = {}): Hono<AppEnv> {
    const deps: AppDeps = { now: Date.now, spotify: defaultSpotify, ...overrides };
    const app = new Hono<AppEnv>();

    app.route('/api', authRoutes(deps));
    app.route('/api', roomRoutes(deps));

    // Uncaught throws keep the error envelope; the real cause stays in the logs.
    app.onError((err, c) => {
        log.error('unhandled request error', { method: c.req.method, path: c.req.path, err: err.message });

        return c.json({ error: { code: 'INTERNAL', message: 'internal error' } }, 500);
    });

    return app;
}
