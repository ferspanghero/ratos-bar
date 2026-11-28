/** Addresses the app's single listening room. */

import type { Bindings } from '@api/types';

/** The Durable Object stub for the one room, addressed by a fixed name. */
export function roomStub(env: Bindings): DurableObjectStub {
    return env.ROOM.get(env.ROOM.idFromName('main'));
}
