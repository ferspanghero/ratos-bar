import { createContext, useContext } from 'react';
import type { PlayerStatus } from '../lib/player';

export type PreviewAccess = {
    status: PlayerStatus;
    /** Starts the Spotify player; previews call it from a click, which browsers require for audio. */
    start: () => Promise<void>;
};

/** What a preview button needs to know about the Spotify player, provided by the room screen. */
export const PreviewContext = createContext<PreviewAccess>({ status: 'idle', start: async () => undefined });

export const usePreviewAccess = () => useContext(PreviewContext);

/** Statuses in which a preview can never play, so the button is not offered. */
export const NO_PREVIEW: readonly PlayerStatus[] = ['premium-required', 'auth-error', 'error', 'moved'];
