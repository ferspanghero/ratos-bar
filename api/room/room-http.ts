/** The room's internal HTTP surface (reachable only through the ROOM binding). */

import type { RoomErrorCode } from '@shared/room/types';
import type { RoomCore } from './room-core';

const STATUS: Record<RoomErrorCode, number> = { VALIDATION: 400, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409 };

/**
 * Handles `POST /queue` with `{ userId, track }` (authenticated and Spotify-validated by the
 * Worker), `POST /kick` with `{ userId }` (after a logout), and `POST /reset`, which the Worker
 * exposes only in the TEST stage. Anything else is a 404.
 */
export async function handleRoomRequest(core: RoomCore, request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;

    if (path === '/reset' && request.method === 'POST') {
        await core.reset();

        return new Response(null, { status: 204 });
    }

    if (path === '/kick' && request.method === 'POST') {
        const body = (await request.json().catch(() => undefined)) as { userId?: unknown } | undefined;

        if (typeof body?.userId !== 'number') {
            return Response.json({ error: { code: 'VALIDATION', message: 'malformed kick request' } }, { status: 400 });
        }

        core.kick(body.userId);

        return new Response(null, { status: 204 });
    }

    if (path !== '/queue' || request.method !== 'POST') {
        return new Response(null, { status: 404 });
    }

    const body = (await request.json().catch(() => undefined)) as { userId?: unknown; track?: unknown } | undefined;

    if (typeof body?.userId !== 'number' || typeof body.track !== 'object' || body.track === null) {
        return Response.json({ error: { code: 'VALIDATION', message: 'malformed queue request' } }, { status: 400 });
    }

    const error = await core.queueAdd(body.userId, body.track as Parameters<RoomCore['queueAdd']>[1]);

    return error ? Response.json({ error }, { status: STATUS[error.code] }) : new Response(null, { status: 204 });
}
