/** WebSocket client for the room, reconnecting with backoff until stopped. */

import { reconnectDelayMs } from '@shared/playback';
import type { ClientMessage, ServerMessage } from '@shared/room/protocol';

export type SocketStatus = 'connecting' | 'open' | 'closed';

export type RoomSocketHandlers = {
    onMessage: (message: ServerMessage, receivedAt: number) => void;
    onStatus: (status: SocketStatus) => void;
    /** The session is gone; the user must sign in again. */
    onUnauthorized: () => void;
};

/** One logical room connection that survives drops by reopening the socket with backoff. */
export class RoomSocket {
    readonly #handlers: RoomSocketHandlers;
    #ws: WebSocket | undefined;
    #attempt = 0;
    #stopped = false;
    #timer: ReturnType<typeof setTimeout> | undefined;

    constructor(handlers: RoomSocketHandlers) {
        this.#handlers = handlers;
    }

    start(): void {
        this.#open();
    }

    stop(): void {
        this.#stopped = true;
        clearTimeout(this.#timer);

        if (this.#ws) {
            // Detach first: a late close event from this socket must not report on a newer one.
            this.#ws.onopen = null;
            this.#ws.onmessage = null;
            this.#ws.onclose = null;
            this.#ws.close();
        }
    }

    /** Sends a message; false when the socket is not open. */
    send(message: ClientMessage): boolean {
        if (this.#ws?.readyState !== WebSocket.OPEN) {
            return false;
        }

        this.#ws.send(JSON.stringify(message));

        return true;
    }

    #open(): void {
        this.#handlers.onStatus('connecting');
        const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
        const ws = new WebSocket(`${scheme}://${location.host}/api/room/ws`);
        this.#ws = ws;

        ws.onopen = () => {
            this.#attempt = 0;
            this.#handlers.onStatus('open');
        };

        ws.onmessage = (event: MessageEvent<string>) => {
            try {
                this.#handlers.onMessage(JSON.parse(event.data) as ServerMessage, Date.now());
            } catch (error) {
                console.warn('[ratos] dropped unreadable room message', error);
            }
        };

        ws.onclose = () => {
            this.#handlers.onStatus('closed');

            if (!this.#stopped) {
                void this.#reconnect();
            }
        };
    }

    async #reconnect(): Promise<void> {
        // A closed upgrade looks the same as a network blip; ask the API whether the session lapsed.
        // A failed probe (offline) just falls through to another reconnect attempt.
        const me = await fetch('/api/me', { credentials: 'same-origin' }).catch(() => undefined);

        if (this.#stopped) {
            return;
        }

        if (me?.status === 401) {
            this.#handlers.onUnauthorized();

            return;
        }

        this.#timer = setTimeout(() => this.#open(), reconnectDelayMs(this.#attempt++));
    }
}
