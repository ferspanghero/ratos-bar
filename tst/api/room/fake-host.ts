import type { RoomHost, SocketLike } from '@api/room/room-core';
import type { ServerMessage } from '@shared/room/protocol';

/** A WebSocket stand-in that records frames; sending on a closed socket throws like the runtime. */
export class FakeSocket implements SocketLike {
    readonly sent: string[] = [];
    closed = false;
    closeCode: number | undefined;
    sendAttempts = 0;
    #attachment: unknown;

    /** WebSocket.OPEN (1) until closed, then WebSocket.CLOSED (3). */
    get readyState(): number {
        return this.closed ? 3 : 1;
    }

    send(data: string): void {
        this.sendAttempts++;
        if (this.closed) throw new Error('WebSocket is closed');
        this.sent.push(data);
    }

    close(code?: number): void {
        this.closed = true;
        this.closeCode = code;
    }

    serializeAttachment(value: unknown): void {
        this.#attachment = structuredClone(value);
    }

    deserializeAttachment(): unknown {
        return structuredClone(this.#attachment);
    }

    messages(): ServerMessage[] {
        return this.sent.map((s) => JSON.parse(s) as ServerMessage);
    }

    last<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }> | undefined {
        return this.messages()
            .filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type)
            .at(-1);
    }
}

/**
 * A Durable Object host stand-in. Storage structured-clones values like the real one (so stored
 * objects cannot be mutated through a reference), and a socket stays listed until it is removed.
 */
export class FakeHost implements RoomHost {
    readonly data = new Map<string, unknown>();
    sockets: FakeSocket[] = [];
    alarmAt: number | undefined;

    readonly storage = {
        get: async <T>(key: string): Promise<T | undefined> => structuredClone(this.data.get(key)) as T | undefined,
        put: async (key: string, value: unknown): Promise<void> => {
            this.data.set(key, structuredClone(value));
        },
        setAlarm: async (at: number): Promise<void> => {
            this.alarmAt = at;
        },
        deleteAlarm: async (): Promise<void> => {
            this.alarmAt = undefined;
        },
        deleteAll: async (): Promise<void> => {
            this.data.clear();
        },
    };

    acceptWebSocket(ws: SocketLike): void {
        this.sockets.push(ws as FakeSocket);
    }

    getWebSockets(): SocketLike[] {
        return [...this.sockets];
    }

    drop(ws: FakeSocket): void {
        ws.closed = true;
        this.sockets = this.sockets.filter((s) => s !== ws);
    }
}
