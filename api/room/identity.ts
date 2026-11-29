/** Reads who is connecting from the headers the Worker sets after checking the session. */

import type { SocketUser } from './room-core';

/** The connecting user; the avatar is left out when absent. */
export function socketUserFrom(headers: Headers): SocketUser {
    const avatarUrl = decodeURIComponent(headers.get('x-room-user-avatar') ?? '');

    return {
        userId: Number(headers.get('x-room-user-id')),
        name: decodeURIComponent(headers.get('x-room-user-name') ?? ''),
        ...(avatarUrl && { avatarUrl }),
    };
}
