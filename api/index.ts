/** Cloudflare Worker entry point: the Hono API under `/api/*` and the room Durable Object class. */

import { buildApp } from '@api/app';
import type { Bindings } from '@api/types';

export { RoomDO } from '@api/room/room-do';

const app = buildApp();

export default {
    fetch: (request: Request, env: Bindings, ctx: ExecutionContext): Response | Promise<Response> =>
        app.fetch(request, env, ctx),
};
