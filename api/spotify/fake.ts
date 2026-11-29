/**
 * In-memory `SpotifyProvider` for the TEST deployment stage (E2E runs). Identity rides in the
 * access token itself, and search runs over a fixed catalog. Never used in production.
 */

import type { Track } from '@shared/room/types';
import { SpotifyError, type SpotifyProvider } from './provider';

const PREFIX = 'fake:';

function fixture(id: string, name: string, artist: string, durationMs = 200_000): Track {
    return {
        id,
        uri: `spotify:track:${id}`,
        name,
        artists: [artist],
        album: `${name} (Single)`,
        durationMs,
    };
}

/** Filler tracks ("Filler Track 01".."60") so E2E specs can fill a queue to its limit. */
const FILLER = Array.from({ length: 60 }, (_, i) => {
    const n = String(i + 1).padStart(2, '0');

    return fixture(`fkf${n}`, `Filler Track ${n}`, 'Filler Band');
});

/** The fake catalog. One very short track lets E2E specs watch a track end on its own. */
export const FAKE_CATALOG: readonly Track[] = Object.freeze([
    fixture('fk01', 'One More Time', 'Daft Punk'),
    fixture('fk02', 'Around the World', 'Daft Punk'),
    fixture('fk03', 'Digital Love', 'Daft Punk'),
    fixture('fk04', 'Harder Better Faster Stronger', 'Daft Punk'),
    fixture('fk05', 'Aguas de Marco', 'Elis Regina'),
    fixture('fk06', 'Mas Que Nada', 'Jorge Ben'),
    fixture('fk07', 'Taj Mahal', 'Jorge Ben'),
    fixture('fk08', 'Garota de Ipanema', 'Astrud Gilberto'),
    fixture('fk09', 'Dancing Queen', 'ABBA'),
    fixture('fk10', 'Mamma Mia', 'ABBA'),
    fixture('fk11', 'Rapture', 'Blondie'),
    fixture('fk12', 'Heart of Glass', 'Blondie'),
    fixture('fk13', 'Bizarre Love Triangle', 'New Order'),
    fixture('fk14', 'Quick Jingle', 'Test Band', 4_000),
    ...FILLER,
]);

/** The access token the fake issues for a display name. */
export function fakeAccessToken(name: string): string {
    return `${PREFIX}${encodeURIComponent(name)}`;
}

function nameFromToken(token: string): string {
    if (!token.startsWith(PREFIX)) {
        throw new SpotifyError('unauthorized', 'not a fake token');
    }

    return decodeURIComponent(token.slice(PREFIX.length));
}

/** What the fake remembers about a playlist: its name and the track URIs in it, in order. */
export type FakePlaylists = Map<string, { name: string; uris: string[] }>;

/** The tracks the fake reports as recently played, newest first. */
const RECENT_IDS = ['fk11', 'fk12', 'fk13'];

/**
 * Creates the TEST-stage provider: tokens encode the user, search filters `FAKE_CATALOG`.
 *
 * @param playlists where created playlists are kept, so a test can read back what was added
 */
export function createFakeSpotify(playlists: FakePlaylists = new Map()): SpotifyProvider {
    let created = 0;

    return {
        async exchangeCode() {
            throw new SpotifyError('upstream', 'the fake provider signs in through /api/test/login');
        },

        async refresh(refreshToken) {
            return { accessToken: fakeAccessToken(nameFromToken(refreshToken)), expiresInSec: 3600 };
        },

        async getMe(accessToken) {
            const name = nameFromToken(accessToken);

            return { spotifyId: `fake-${name.toLowerCase().replace(/\s+/g, '-')}`, displayName: name };
        },

        async searchTracks(accessToken, query) {
            nameFromToken(accessToken);
            const q = query.toLowerCase();

            return FAKE_CATALOG.filter((t) => `${t.name} ${t.artists.join(' ')}`.toLowerCase().includes(q)).slice(
                0,
                10,
            );
        },

        async getTrack(accessToken, trackId) {
            nameFromToken(accessToken);

            return FAKE_CATALOG.find((t) => t.id === trackId);
        },

        async recentlyPlayed(accessToken) {
            nameFromToken(accessToken);

            return FAKE_CATALOG.filter((t) => RECENT_IDS.includes(t.id));
        },

        async createPlaylist(accessToken, name) {
            nameFromToken(accessToken);
            const id = `fakepl${++created}`;
            playlists.set(id, { name, uris: [] });

            return id;
        },

        async addToPlaylist(accessToken, playlistId, trackUri) {
            nameFromToken(accessToken);
            const playlist = playlists.get(playlistId) ?? { name: '', uris: [] };
            playlist.uris.push(trackUri);
            playlists.set(playlistId, playlist);
        },

        async removeFromPlaylist(accessToken, playlistId, trackUri) {
            nameFromToken(accessToken);
            const playlist = playlists.get(playlistId);

            if (playlist) {
                playlist.uris = playlist.uris.filter((u) => u !== trackUri);
            }
        },
    };
}
