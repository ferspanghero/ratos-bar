/** Worker bindings and per-request Hono variables. */

import type { User } from '@api/repos/users';

/** Cloudflare bindings and secrets (`wrangler.toml`, the keyring via `scripts/dev-worker.sh`, `wrangler secret put`). */
export type Bindings = {
    DB: D1Database;
    ROOM: DurableObjectNamespace;
    SPOTIFY_CLIENT_ID: string;
    SPOTIFY_CLIENT_SECRET: string;
    /** Registered OAuth redirect URI; its origin is the app origin for Origin checks. */
    SPOTIFY_REDIRECT_URI: string;
    SESSION_SECRET: string;
    /** Base64 of the 32-byte AES-GCM key for stored Spotify tokens. */
    TOKEN_ENC_KEY: string;
    /** `'TEST'` swaps in the fake Spotify provider and the test login route. Unset in production. */
    DEPLOYMENT_STAGE?: string;
};

export type AppEnv = {
    Bindings: Bindings;
    Variables: { user: User };
};
