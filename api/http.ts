/** Shared HTTP helpers: the error envelope, body parsing, and Spotify failure mapping. */

import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { log } from '@api/log';
import { AuthRequiredError } from '@api/services/tokens';
import { SpotifyError } from '@api/spotify/provider';
import type { AppEnv } from '@api/types';

export type ApiErrorCode =
    | 'UNAUTHENTICATED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'VALIDATION'
    | 'CONFLICT'
    | 'RATE_LIMITED'
    | 'UPSTREAM'
    | 'INTERNAL';

/** Responds with the standard `{ error: { code, message } }` envelope. */
export function apiError(
    c: Context<AppEnv>,
    status: ContentfulStatusCode,
    code: ApiErrorCode,
    message: string,
): Response {
    return c.json({ error: { code, message } }, status);
}

/** Parses a JSON request body; undefined when it is absent or malformed. */
export async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown> | undefined> {
    try {
        const body: unknown = await c.req.json();

        return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Maps a sign-in or Spotify failure onto the error envelope.
 *
 * @throws the original error when it is neither, so `app.onError` reports it as INTERNAL
 */
export function spotifyFailure(c: Context<AppEnv>, error: unknown): Response {
    if (error instanceof AuthRequiredError) {
        return apiError(c, 401, 'UNAUTHENTICATED', 'sign in with Spotify again');
    }

    if (!(error instanceof SpotifyError)) {
        throw error;
    }

    log.warn('spotify call failed', { path: c.req.path, kind: error.kind });

    switch (error.kind) {
        case 'unauthorized':
        case 'invalid_grant':
            return apiError(c, 401, 'UNAUTHENTICATED', 'sign in with Spotify again');
        case 'forbidden':
            return apiError(c, 403, 'FORBIDDEN', 'Spotify refused this request: log out and sign in again to grant permissions');
        case 'not_found':
            return apiError(c, 404, 'NOT_FOUND', 'not found on Spotify');
        case 'rate_limited':
            if (error.retryAfterSec !== undefined) {
                c.header('retry-after', String(error.retryAfterSec));
            }

            return apiError(c, 429, 'RATE_LIMITED', 'Spotify is busy, slow down');
        case 'upstream':
            return apiError(c, 502, 'UPSTREAM', 'Spotify is unavailable');
    }
}
