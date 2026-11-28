/**
 * Runtime adapter for the room Durable Object: maps the Workers Durable Object API (WebSocket
 * hibernation handlers, alarms, fetch) onto `RoomCore`. Logic lives in `RoomCore`; this file is
 * glue around runtime-only APIs (`WebSocketPair`, 101 responses), so it is excluded from coverage.
 */

import type { Bindings } from '@api/types';
import { RoomCore, type RoomHost } from './room-core';
import { handleRoomRequest } from './room-http';

export class RoomDO implements DurableObject {
    readonly #core: RoomCore;

    constructor(ctx: DurableObjectState, env: Bindings) {
        this.#core = new RoomCore({
            host: ctx as unknown as RoomHost,
            db: env.DB,
            now: () => Date.now(),
            newId: () => crypto.randomUUID(),
            random: () => Math.random(),
        });
    }

    async fetch(request: Request): Promise<Response> {
        if (new URL(request.url).pathname !== '/ws') {
            return handleRoomRequest(this.#core, request);
        }

        const userId = Number(request.headers.get('x-room-user-id'));
        const name = decodeURIComponent(request.headers.get('x-room-user-name') ?? '');
        const avatarUrl = decodeURIComponent(request.headers.get('x-room-user-avatar') ?? '');
        const { 0: client, 1: server } = new WebSocketPair();
        await this.#core.open(server, { userId, name, ...(avatarUrl && { avatarUrl }) });

        return new Response(null, { status: 101, webSocket: client });
    }

    async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
        await this.#core.message(ws, message);
    }

    async webSocketClose(ws: WebSocket, code: number): Promise<void> {
        await this.#core.close(ws);

        try {
            ws.close(code === 1005 ? 1000 : code, 'closing');
        } catch {
            // Already closed by the runtime; nothing left to do.
        }
    }

    async webSocketError(ws: WebSocket): Promise<void> {
        await this.#core.close(ws);
    }

    async alarm(): Promise<void> {
        await this.#core.alarm();
    }
}
