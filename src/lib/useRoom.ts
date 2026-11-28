/** React state for the room socket: latest snapshot, chat, connection status, server errors. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ClockSync } from '@shared/playback';
import type { ClientMessage, RoomSnapshot } from '@shared/room/protocol';
import { CHAT_HISTORY } from '@shared/room/reducer';
import type { ChatMessage } from '@shared/room/types';
import { RoomSocket, type SocketStatus } from './roomSocket';

export type RoomConnection = {
    snapshot: RoomSnapshot | undefined;
    chat: ChatMessage[];
    status: SocketStatus;
    /** Increments whenever a finished play has been recorded. */
    leaderboardVersion: number;
    clock: ClockSync;
    send: (message: ClientMessage) => void;
};

/** Connects to the room for the component's lifetime and exposes its live state. */
export function useRoom(onUnauthorized: () => void, onError: (message: string) => void): RoomConnection {
    const [snapshot, setSnapshot] = useState<RoomSnapshot>();
    const [chat, setChat] = useState<ChatMessage[]>([]);
    const [status, setStatus] = useState<SocketStatus>('connecting');
    const [leaderboardVersion, setLeaderboardVersion] = useState(0);
    const clock = useRef(new ClockSync()).current;
    const socket = useRef<RoomSocket>();
    const callbacks = useRef({ onUnauthorized, onError });
    callbacks.current = { onUnauthorized, onError };

    useEffect(() => {
        const s = new RoomSocket({
            onMessage: (message, receivedAt) => {
                clock.observe(message.serverNow, receivedAt);

                switch (message.type) {
                    case 'snapshot':
                        setSnapshot(message.room);
                        break;
                    case 'chat.history':
                        setChat(message.messages);
                        break;
                    case 'chat':
                        setChat((prev) => [...prev, message.message].slice(-CHAT_HISTORY));
                        break;
                    case 'error':
                        callbacks.current.onError(message.message);
                        break;
                    case 'leaderboard':
                        setLeaderboardVersion((v) => v + 1);
                        break;
                }
            },
            onStatus: setStatus,
            onUnauthorized: () => callbacks.current.onUnauthorized(),
        });
        socket.current = s;
        s.start();

        return () => s.stop();
    }, [clock]);

    const send = useCallback((message: ClientMessage) => {
        if (!socket.current?.send(message)) {
            callbacks.current.onError('Not connected to the room yet. Retrying...');
        }
    }, []);

    return { snapshot, chat, status, leaderboardVersion, clock, send };
}
