/** The Spotify operations the Worker needs, behind one interface so tests and E2E use a fake. */

import type { Track } from '@shared/room/types';

/** Tokens from an authorization-code exchange or refresh. Spotify may omit a rotated refresh token. */
export type TokenGrant = {
    accessToken: string;
    refreshToken?: string;
    expiresInSec: number;
};

/** The profile fields the app keeps from `GET /me`. */
export type SpotifyProfile = {
    spotifyId: string;
    displayName: string;
    avatarUrl?: string;
};

export type SpotifyErrorKind = 'unauthorized' | 'invalid_grant' | 'rate_limited' | 'upstream';

/** A failed Spotify call, classified so routes can map it to the API error envelope. */
export class SpotifyError extends Error {
    readonly kind: SpotifyErrorKind;
    readonly retryAfterSec: number | undefined;

    constructor(kind: SpotifyErrorKind, message: string, retryAfterSec?: number) {
        super(message);
        this.name = 'SpotifyError';
        this.kind = kind;
        this.retryAfterSec = retryAfterSec;
    }
}

/** Everything the Worker asks of Spotify; implemented by the real client and the TEST-stage fake. */
export interface SpotifyProvider {
    /** Exchanges an OAuth authorization code (with its PKCE verifier) for tokens. */
    exchangeCode(code: string, codeVerifier: string): Promise<TokenGrant>;
    /** Trades a refresh token for a fresh access token; `invalid_grant` when it was revoked. */
    refresh(refreshToken: string): Promise<TokenGrant>;
    /** The signed-in user's profile. */
    getMe(accessToken: string): Promise<SpotifyProfile>;
    /** Up to 10 tracks matching a search query. */
    searchTracks(accessToken: string, query: string): Promise<Track[]>;
    /** One track by Spotify id, or undefined when it does not exist. */
    getTrack(accessToken: string, trackId: string): Promise<Track | undefined>;
}
