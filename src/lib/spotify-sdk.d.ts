/** Minimal typings for the parts of the Spotify Web Playback SDK the app uses. */

declare namespace Spotify {
    type TrackRef = { uri: string; id: string | null; linked_from?: { uri: string | null; id: string | null } };

    type PlaybackState = {
        paused: boolean;
        position: number;
        track_window: { current_track: TrackRef };
    };

    type PlayerInit = {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
    };

    type ErrorEvent = { message: string };

    class Player {
        constructor(init: PlayerInit);
        connect(): Promise<boolean>;
        disconnect(): void;
        activateElement(): Promise<void>;
        getCurrentState(): Promise<PlaybackState | null>;
        pause(): Promise<void>;
        resume(): Promise<void>;
        seek(positionMs: number): Promise<void>;
        setVolume(volume: number): Promise<void>;
        addListener(event: 'ready' | 'not_ready', cb: (e: { device_id: string }) => void): boolean;
        addListener(event: 'player_state_changed', cb: (state: PlaybackState | null) => void): boolean;
        addListener(
            event: 'initialization_error' | 'authentication_error' | 'account_error' | 'playback_error',
            cb: (e: ErrorEvent) => void,
        ): boolean;
    }
}

interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: typeof Spotify;
}
