/**
 * Local playback, kept in step with the room. The Spotify implementation plays in this tab through
 * the Web Playback SDK; the no-op implementation stands in during TEST-stage E2E runs.
 */

import { ClockSync, classifyPlayFailure, clearsOnSuccess, expectedPositionMs, syncAction } from '@shared/playback';
import type { NowPlayingView } from '@shared/room/protocol';
import { ApiError, api } from './api';

export type PlayerStatus =
    | 'idle'
    | 'starting'
    | 'ready'
    | 'premium-required'
    | 'auth-error'
    | 'unavailable'
    | 'moved'
    | 'error';

export interface PlayerAdapter {
    /** Starts playback in this tab; call from a click handler (browsers gate audio on a gesture). */
    start(): Promise<void>;
    /** Tells the player what the room is playing now (undefined means silence). */
    sync(play: NowPlayingView | undefined, clock: ClockSync): void;
    /** Takes playback back after another device took over. */
    resume(): void;
    setVolume(volume: number): void;
    stop(): void;
}

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const DRIFT_CHECK_MS = 10_000;
const TOKEN_MARGIN_MS = 60_000;
let sdkReady: Promise<void> | undefined;

/** Loads the Web Playback SDK once; safe to call early so Start listening stays inside the gesture. */
export function loadSpotifySdk(): Promise<void> {
    sdkReady ??= new Promise<void>((resolve, reject) => {
        window.onSpotifyWebPlaybackSDKReady = () => resolve();
        const script = document.createElement('script');
        script.src = SDK_URL;
        script.async = true;
        script.onerror = () => reject(new Error('Spotify player failed to load'));
        document.head.appendChild(script);
    });

    return sdkReady;
}

/** Builds the player for this session: real Spotify playback, or the no-op stand-in for E2E. */
export function createPlayer(kind: 'spotify' | 'noop', onStatus: (status: PlayerStatus) => void): PlayerAdapter {
    return kind === 'spotify' ? new SpotifyPlayer(onStatus) : new NoopPlayer(onStatus);
}

class NoopPlayer implements PlayerAdapter {
    readonly #onStatus: (status: PlayerStatus) => void;

    constructor(onStatus: (status: PlayerStatus) => void) {
        this.#onStatus = onStatus;
    }

    async start(): Promise<void> {
        this.#onStatus('ready');
    }

    sync(): void {}

    resume(): void {
        this.#onStatus('ready');
    }

    setVolume(): void {}

    stop(): void {}
}

class SpotifyPlayer implements PlayerAdapter {
    readonly #onStatus: (status: PlayerStatus) => void;
    #player: Spotify.Player | undefined;
    #deviceId: string | undefined;
    #token: { accessToken: string; expiresAt: number } | undefined;
    #play: NowPlayingView | undefined;
    #clock = new ClockSync();
    #unavailablePlayId: string | undefined;
    /** The play this device was last seen playing; a takeover is only reported after that. */
    #heardPlayId: string | undefined;
    #status: PlayerStatus = 'idle';
    #timer: ReturnType<typeof setInterval> | undefined;

    constructor(onStatus: (status: PlayerStatus) => void) {
        this.#onStatus = (status) => {
            this.#status = status;
            onStatus(status);
        };
    }

    async start(): Promise<void> {
        this.#onStatus('starting');

        try {
            await loadSpotifySdk();
        } catch {
            this.#onStatus('error');

            return;
        }

        const player = new window.Spotify!.Player({
            name: 'Ratos Bar',
            getOAuthToken: (cb) => {
                this.#accessToken()
                    .then(cb)
                    .catch(() => this.#onStatus('auth-error'));
            },
            volume: 0.8,
        });
        player.addListener('ready', ({ device_id }) => {
            this.#deviceId = device_id;
            this.#onStatus('ready');
            void this.#safeResync(true);
        });
        player.addListener('not_ready', () => {
            this.#deviceId = undefined;
        });
        player.addListener('account_error', () => this.#onStatus('premium-required'));
        player.addListener('authentication_error', () => this.#onStatus('auth-error'));
        player.addListener('initialization_error', () => this.#onStatus('error'));
        player.addListener('playback_error', () => {
            this.#unavailablePlayId = this.#play?.playId;
            this.#onStatus('unavailable');
        });
        this.#player = player;
        await player.activateElement();

        if (!(await player.connect())) {
            this.#onStatus('error');

            return;
        }

        this.#timer = setInterval(() => void this.#safeResync(false), DRIFT_CHECK_MS);
    }

    sync(play: NowPlayingView | undefined, clock: ClockSync): void {
        const changed = play?.playId !== this.#play?.playId;
        this.#play = play;
        this.#clock = clock;

        if (changed) {
            if (this.#unavailablePlayId !== undefined) {
                this.#unavailablePlayId = undefined;
                this.#onStatus('ready');
            }

            // After a takeover, leave the other device alone until the user clicks Resume here.
            if (this.#status !== 'moved') {
                void this.#safeResync(true);
            }
        }
    }

    resume(): void {
        this.#onStatus('ready');
        void this.#safeResync(true);
    }

    setVolume(volume: number): void {
        void this.#player?.setVolume(volume);
    }

    stop(): void {
        clearInterval(this.#timer);
        this.#player?.disconnect();
    }

    /** Runs a resync, surfacing failures as a status banner instead of an unhandled rejection. */
    async #safeResync(force: boolean): Promise<void> {
        try {
            await this.#resync(force);
        } catch (error) {
            console.warn('[ratos] playback sync failed', error);
            this.#onStatus(error instanceof ApiError && error.status === 401 ? 'auth-error' : 'error');
        }
    }

    /**
     * Brings this tab in line with the room. A forced sync (track change, device ready, resume)
     * starts the track here; a periodic one that finds this device inactive reports a takeover.
     */
    async #resync(force: boolean): Promise<void> {
        const player = this.#player;
        const play = this.#play;

        if (!player || !this.#deviceId) {
            return;
        }

        if (!play) {
            // Pausing a device that is not playing rejects; silence is the goal either way.
            await player.pause().catch(() => undefined);

            return;
        }

        if (play.playId === this.#unavailablePlayId) {
            return;
        }

        const target = {
            uri: play.track.uri,
            positionMs: expectedPositionMs(
                { startedAt: play.startedAt, durationMs: play.track.durationMs },
                this.#clock.serverNow(Date.now()),
            ),
        };

        if (target.positionMs >= play.track.durationMs) {
            return;
        }

        const state = await player.getCurrentState();

        // Only a device that was playing this track can have had it taken away. Otherwise the
        // periodic check falls through and retries the start (e.g. after a "device not found").
        if (!state && !force && this.#heardPlayId === play.playId) {
            this.#onStatus('moved');

            return;
        }

        if (state) {
            this.#heardPlayId = play.playId;
        }

        const current = state?.track_window.current_track;
        const local = current
            ? {
                  uris: [current.uri, current.linked_from?.uri].filter((u): u is string => typeof u === 'string'),
                  positionMs: state.position,
              }
            : undefined;
        const action = syncAction(local, target);

        if (action === 'play') {
            await this.#startTrack(target.uri, target.positionMs);
        } else if (action === 'seek') {
            await player.seek(target.positionMs);
        } else if (state?.paused) {
            await player.resume();
        }
    }

    async #startTrack(uri: string, positionMs: number): Promise<void> {
        const token = await this.#accessToken();
        const res = await fetch(
            `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.#deviceId ?? '')}`,
            {
                method: 'PUT',
                headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
                body: JSON.stringify({ uris: [uri], position_ms: positionMs }),
            },
        );

        if (!res.ok) {
            const body = (await res.json().catch(() => undefined)) as { error?: { reason?: string } } | undefined;
            const reason = body?.error?.reason;
            const failure = classifyPlayFailure(res.status, reason);
            console.warn('[ratos] Spotify refused to play this track', { status: res.status, reason });

            if (failure === 'unavailable') {
                // Skip the track for this listener; the next track starts normally.
                this.#unavailablePlayId = this.#play?.playId;
            }

            this.#onStatus(failure);
        } else if (clearsOnSuccess(this.#status)) {
            this.#onStatus('ready');
        }
    }

    async #accessToken(): Promise<string> {
        if (!this.#token || this.#token.expiresAt - Date.now() < TOKEN_MARGIN_MS) {
            this.#token = await api.spotifyToken();
        }

        return this.#token.accessToken;
    }
}
