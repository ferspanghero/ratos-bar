/** `SpotifyProvider` backed by the real Spotify Accounts service and Web API. */

import { safeAvatarUrl } from '@api/avatar';
import { log } from '@api/log';
import type { Track } from '@shared/room/types';
import { SpotifyError, type SpotifyProfile, type SpotifyProvider, type TokenGrant } from './provider';

const ACCOUNTS_TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
/** Most recently played tracks Spotify returns in one call. */
const RECENT_LIMIT = 50;
/** Development Mode caps search at 10 results per request. */
const SEARCH_LIMIT = 10;

export type RealSpotifyConfig = {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    fetch: typeof fetch;
};

type ApiTrack = {
    id?: unknown;
    uri?: unknown;
    name?: unknown;
    duration_ms?: unknown;
    artists?: { name?: unknown }[];
    album?: { name?: unknown; images?: { url?: unknown }[] };
};

/** Creates the production provider. `fetch` is injected so tests can stand in for the network. */
export function createRealSpotify(config: RealSpotifyConfig): SpotifyProvider {
    async function call(url: string, init: RequestInit): Promise<Response> {
        let response: Response;

        try {
            response = await config.fetch(url, init);
        } catch (error) {
            log.warn('spotify unreachable', { host: new URL(url).host, err: (error as Error).message });
            throw new SpotifyError('upstream', 'Spotify is unreachable');
        }

        if (response.status === 401) {
            throw new SpotifyError('unauthorized', 'Spotify rejected the access token');
        }

        if (response.status === 403) {
            throw new SpotifyError('forbidden', 'Spotify refused the request (missing permission?)');
        }

        if (response.status === 429) {
            const retryAfter = Number(response.headers.get('retry-after'));
            throw new SpotifyError('rate_limited', 'Spotify rate limit reached', retryAfter || undefined);
        }

        return response;
    }

    async function tokenRequest(params: Record<string, string>): Promise<TokenGrant> {
        const response = await call(ACCOUNTS_TOKEN_URL, {
            method: 'POST',
            headers: {
                authorization: `Basic ${btoa(`${config.clientId}:${config.clientSecret}`)}`,
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: new URLSearchParams(params).toString(),
        });
        const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;

        if (response.status === 400 && body.error === 'invalid_grant') {
            throw new SpotifyError('invalid_grant', 'Spotify refused the grant');
        }

        if (!response.ok || typeof body.access_token !== 'string' || typeof body.expires_in !== 'number') {
            throw new SpotifyError('upstream', `Spotify token request failed (${response.status})`);
        }

        return {
            accessToken: body.access_token,
            expiresInSec: body.expires_in,
            ...(typeof body.refresh_token === 'string' && { refreshToken: body.refresh_token }),
        };
    }

    async function apiGet(path: string, accessToken: string): Promise<Response> {
        return call(`${API}${path}`, { headers: { authorization: `Bearer ${accessToken}` } });
    }

    async function apiSend(method: string, path: string, accessToken: string, body: unknown): Promise<Response> {
        return call(`${API}${path}`, {
            method,
            headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    }

    /** A playlist edit's body check; a 404 means the playlist is gone. */
    async function okPlaylistEdit(response: Response): Promise<void> {
        if (response.status === 404) {
            throw new SpotifyError('not_found', 'the playlist no longer exists');
        }

        await okJson(response);
    }

    async function okJson(response: Response): Promise<unknown> {
        if (!response.ok) {
            throw new SpotifyError('upstream', `Spotify request failed (${response.status})`);
        }

        return response.json();
    }

    return {
        exchangeCode: (code, codeVerifier) =>
            tokenRequest({
                grant_type: 'authorization_code',
                code,
                redirect_uri: config.redirectUri,
                code_verifier: codeVerifier,
            }),

        refresh: (refreshToken) => tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken }),

        async getMe(accessToken): Promise<SpotifyProfile> {
            const me = (await okJson(await apiGet('/me', accessToken))) as {
                id?: unknown;
                display_name?: unknown;
                images?: { url?: unknown }[];
            };

            if (typeof me.id !== 'string') {
                throw new SpotifyError('upstream', 'Spotify profile has no id');
            }

            const avatarUrl = safeAvatarUrl(me.images?.[0]?.url);

            return {
                spotifyId: me.id,
                displayName: typeof me.display_name === 'string' && me.display_name ? me.display_name : me.id,
                ...(avatarUrl !== undefined && { avatarUrl }),
            };
        },

        async searchTracks(accessToken, query): Promise<Track[]> {
            const params = new URLSearchParams({ q: query, type: 'track', limit: String(SEARCH_LIMIT) });
            const body = (await okJson(await apiGet(`/search?${params}`, accessToken))) as {
                tracks?: { items?: ApiTrack[] };
            };

            return (body.tracks?.items ?? []).map(mapTrack);
        },

        async getTrack(accessToken, trackId): Promise<Track | undefined> {
            const response = await apiGet(`/tracks/${encodeURIComponent(trackId)}`, accessToken);

            // Spotify answers 400 for a malformed id and 404 for an unknown one.
            if (response.status === 404 || response.status === 400) {
                return undefined;
            }

            return mapTrack((await okJson(response)) as ApiTrack);
        },

        async recentlyPlayed(accessToken): Promise<Track[]> {
            const body = (await okJson(
                await apiGet(`/me/player/recently-played?limit=${RECENT_LIMIT}`, accessToken),
            )) as {
                items?: { track?: ApiTrack | null }[];
            };
            const seen = new Set<string>();
            const tracks: Track[] = [];

            for (const item of body.items ?? []) {
                if (item.track && !seen.has(String(item.track.id))) {
                    seen.add(String(item.track.id));
                    tracks.push(mapTrack(item.track));
                }
            }

            return tracks;
        },

        async createPlaylist(accessToken, name): Promise<string> {
            const body = (await okJson(
                await apiSend('POST', '/me/playlists', accessToken, { name, public: false }),
            )) as {
                id?: unknown;
            };

            if (typeof body.id !== 'string') {
                throw new SpotifyError('upstream', 'Spotify created a playlist without an id');
            }

            return body.id;
        },

        async addToPlaylist(accessToken, playlistId, trackUri): Promise<void> {
            await okPlaylistEdit(
                await apiSend('POST', `/playlists/${encodeURIComponent(playlistId)}/items`, accessToken, {
                    uris: [trackUri],
                }),
            );
        },

        async removeFromPlaylist(accessToken, playlistId, trackUri): Promise<void> {
            await okPlaylistEdit(
                await apiSend('DELETE', `/playlists/${encodeURIComponent(playlistId)}/items`, accessToken, {
                    items: [{ uri: trackUri }],
                }),
            );
        },
    };
}

function mapTrack(t: ApiTrack): Track {
    if (
        typeof t.id !== 'string' ||
        typeof t.uri !== 'string' ||
        typeof t.name !== 'string' ||
        typeof t.duration_ms !== 'number'
    ) {
        throw new SpotifyError('upstream', 'Spotify returned a malformed track');
    }

    const image = t.album?.images?.[0]?.url;

    return {
        id: t.id,
        uri: t.uri,
        name: t.name,
        durationMs: t.duration_ms,
        artists: (t.artists ?? []).flatMap((a) => (typeof a.name === 'string' ? [a.name] : [])),
        album: typeof t.album?.name === 'string' ? t.album.name : '',
        ...(typeof image === 'string' && { imageUrl: image }),
    };
}
