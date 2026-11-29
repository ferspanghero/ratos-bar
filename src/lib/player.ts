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
    /**
     * Plays a snippet of a track on this device only, replacing the room's audio here while the room
     * plays on for everyone else. Rejects (with a message fit for a toast) when it cannot play.
     */
    preview(uri: string, positionMs: number): Promise<void>;
    /** Stops a preview and brings this device back in line with the room. */
    endPreview(): void;
    setVolume(volume: number): void;
    stop(): void;
}

const SDK_URL = 'https://sdk.scdn.co/spotify-player.js';
const DRIFT_CHECK_MS = 10_000;
/** How long a preview waits for the player's device to register. */
const DEVICE_WAIT_MS = 5_000;
/** How long after a preview ends an SDK playback error is blamed on the preview, not the room. */
const PREVIEW_SETTLE_MS = 3_000;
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

    /** Records calls on `window.ratosPreviewLog` so E2E specs can assert them (there is no audio). */
    async preview(uri: string, positionMs: number): Promise<void> {
        this.#log(`preview ${uri} @${positionMs}`);
    }

    endPreview(): void {
        this.#log('end');
    }

    #log(entry: string): void {
        const w = window as unknown as { ratosPreviewLog?: string[] };
        w.ratosPreviewLog = [...(w.ratosPreviewLog ?? []), entry];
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
    /** True while a preview owns this device's audio: no resync may start the room's track. */
    #held = false;
    /** Bumped when a preview starts or ends, so a start that was replaced or stopped can tell. */
    #previewGen = 0;
    /** Until this time a `playback_error` is taken to belong to a preview that just ended. */
    #ignoreErrorsUntil = 0;
    #starting: Promise<void> | undefined;
    #stopped = false;
    #timer: ReturnType<typeof setInterval> | undefined;

    constructor(onStatus: (status: PlayerStatus) => void) {
        this.#onStatus = (status) => {
            this.#status = status;
            onStatus(status);
        };
    }

    /** Starts the player once; a second call (a fast double click) waits for the first. */
    start(): Promise<void> {
        this.#starting ??= this.#connect().finally(() => {
            if (!this.#player) {
                this.#starting = undefined;
            }
        });

        return this.#starting;
    }

    async #connect(): Promise<void> {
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
            // A refused preview is reported by its own request, not as the room's track being unavailable.
            if (this.#held || Date.now() < this.#ignoreErrorsUntil) {
                return;
            }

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

    async preview(uri: string, positionMs: number): Promise<void> {
        if (this.#status === 'moved') {
            throw new Error('Playback moved to another device. Press Resume here first.');
        }

        // From here the preview owns this device: no resync may start the room's track under it.
        this.#held = true;
        const gen = ++this.#previewGen;
        const current = () => gen === this.#previewGen;

        try {
            await this.#whenReady();

            if (!current()) {
                return;
            }

            const token = await this.#accessToken();

            if (!current()) {
                return;
            }

            const res = await this.#putPlay(token, uri, positionMs);

            if (!current()) {
                // Stopped while the request was in flight: it may have landed after the stop.
                if (!this.#held) {
                    this.#settle();
                }

                return;
            }

            if (!res.ok) {
                const body = (await res.json().catch(() => undefined)) as { error?: { reason?: string } } | undefined;
                console.warn('[ratos] Spotify refused a preview', { status: res.status, reason: body?.error?.reason });

                throw new Error(
                    classifyPlayFailure(res.status, body?.error?.reason) === 'premium-required'
                        ? 'Spotify Premium is required to preview.'
                        : 'Spotify could not play that preview.',
                );
            }
        } catch (error) {
            // A start that was replaced or stopped meanwhile fails quietly; it no longer owns the device.
            if (!current()) {
                return;
            }

            if (error instanceof ApiError && error.status === 401) {
                this.#onStatus('auth-error');
            }

            this.endPreview();

            throw error;
        }
    }

    endPreview(): void {
        this.#previewGen++;
        this.#held = false;
        this.#settle();
    }

    /**
     * Returns this device to the room after a preview. Pausing comes first because a resync can
     * return early (room silent, track unavailable) and would otherwise leave the snippet playing.
     * Errors the SDK reports for the ended snippet in the next moments are not the room track's.
     */
    #settle(): void {
        this.#ignoreErrorsUntil = Date.now() + PREVIEW_SETTLE_MS;

        if (this.#stopped) {
            return;
        }

        // Pausing a device that is not playing rejects; silence is the goal either way.
        void (async () => {
            await this.#player?.pause().catch(() => undefined);
            await this.#safeResync(true);
        })();
    }

    setVolume(volume: number): void {
        void this.#player?.setVolume(volume);
    }

    stop(): void {
        this.#stopped = true;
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

        if (!player || !this.#deviceId || this.#held) {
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

        // A preview may have taken the device while this was waiting for the state.
        if (this.#held) {
            return;
        }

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

    /** Asks Spotify to play `uri` from `positionMs` on this tab's device. */
    async #putPlay(token: string, uri: string, positionMs: number): Promise<Response> {
        return fetch(
            `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(this.#deviceId ?? '')}`,
            {
                method: 'PUT',
                headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
                body: JSON.stringify({ uris: [uri], position_ms: positionMs }),
            },
        );
    }

    /** Waits for the SDK to register this tab's device (it follows `start()` by a moment). */
    async #whenReady(): Promise<void> {
        for (let waited = 0; !this.#deviceId; waited += 100) {
            if (this.#status === 'premium-required') {
                throw new Error('Spotify Premium is required to preview.');
            }

            if (this.#status === 'auth-error') {
                throw new Error('Spotify sign-in expired. Log out and sign in again.');
            }

            if (this.#status === 'error') {
                throw new Error('The Spotify player could not start. Try a desktop browser, then reload.');
            }

            if (waited >= DEVICE_WAIT_MS) {
                throw new Error('The Spotify player is not ready yet. Try again in a moment.');
            }

            await new Promise((resolve) => setTimeout(resolve, 100));
        }
    }

    async #startTrack(uri: string, positionMs: number): Promise<void> {
        const res = await this.#putPlay(await this.#accessToken(), uri, positionMs);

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
