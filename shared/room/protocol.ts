/**
 * The room's WebSocket protocol: message shapes in both directions, plus validation of untrusted
 * client frames. Identity never comes from a frame; `toRoomEvent` stamps the authenticated sender.
 */

import type { ChatMessage, RoomError, RoomErrorCode, RoomEvent, Track, UserId, Vote } from './types';

/** Largest client frame accepted, in UTF-16 characters. */
export const MAX_MESSAGE_CHARS = 4_096;

const TRACK_URI = /^spotify:track:[A-Za-z0-9]{1,64}$/;
const PLAY_ID_MAX = 64;
const MESSAGE_ID_MAX = 64;

/** A message a client sends to the room. */
export type ClientMessage =
    | { type: 'chat'; text: string; quoteId?: string }
    | { type: 'vote'; playId: string; value: Vote | null }
    | { type: 'booth.join' }
    | { type: 'booth.leave' }
    | { type: 'skip'; playId: string }
    | { type: 'queue.remove'; uri: string }
    | { type: 'queue.move'; uri: string; toIndex: number }
    | { type: 'queue.clear' }
    | { type: 'queue.shuffle' };

/** A member as other members see them. */
export type MemberView = { userId: UserId; name: string; avatarUrl?: string };

/** A booth seat: who sits there, whether they are online, and how many tracks they have queued. */
export type BoothSeat = { userId: UserId; name: string; online: boolean; queueLength: number; avatarUrl?: string };

/** The current play as clients see it. */
export type NowPlayingView = { playId: string; track: Track; djId: UserId; djName: string; startedAt: number };

/** The room as one viewer sees it: shared state plus that viewer's own vote and queue. */
export type RoomSnapshot = {
    me: UserId;
    members: MemberView[];
    booth: BoothSeat[];
    nowPlaying?: NowPlayingView;
    tally: { ups: number; downs: number };
    /** Members who gave the current track a thumbs up, by id. */
    upVoters: UserId[];
    myVote?: Vote;
    myQueue: Track[];
};

/** A message the room sends to a client. `serverNow` lets the client estimate its clock offset. */
export type ServerMessage =
    | { type: 'snapshot'; serverNow: number; room: RoomSnapshot }
    | { type: 'chat.history'; serverNow: number; messages: ChatMessage[] }
    | { type: 'chat'; serverNow: number; message: ChatMessage }
    | { type: 'error'; serverNow: number; code: RoomErrorCode; message: string }
    | { type: 'leaderboard'; serverNow: number };

export type ParseResult = { ok: true; message: ClientMessage } | { ok: false; error: RoomError };

/**
 * Validates one raw WebSocket frame from a client.
 *
 * @param raw the frame as received (binary frames are rejected)
 * @returns the typed message with unknown fields dropped, or a `VALIDATION` error
 */
export function parseClientMessage(raw: string | ArrayBuffer): ParseResult {
    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_CHARS) {
        return invalid('message must be a JSON text frame under the size limit');
    }

    let data: unknown;

    try {
        data = JSON.parse(raw);
    } catch {
        return invalid('message is not valid JSON');
    }

    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return invalid('message must be a JSON object');
    }

    const message = toClientMessage(data as Record<string, unknown>);

    return message ? { ok: true, message } : invalid('unrecognized or malformed message');
}

function toClientMessage(m: Record<string, unknown>): ClientMessage | undefined {
    switch (m.type) {
        case 'chat':
            if (typeof m.text !== 'string') {
                return undefined;
            }

            if (m.quoteId === undefined) {
                return { type: 'chat', text: m.text };
            }

            return isMessageId(m.quoteId) ? { type: 'chat', text: m.text, quoteId: m.quoteId } : undefined;
        case 'vote':
            return isPlayId(m.playId) && (m.value === 'up' || m.value === 'down' || m.value === null)
                ? { type: 'vote', playId: m.playId, value: m.value }
                : undefined;
        case 'booth.join':
        case 'booth.leave':
        case 'queue.clear':
        case 'queue.shuffle':
            return { type: m.type };
        case 'skip':
            return isPlayId(m.playId) ? { type: 'skip', playId: m.playId } : undefined;
        case 'queue.remove':
            return isTrackUri(m.uri) ? { type: 'queue.remove', uri: m.uri } : undefined;
        case 'queue.move':
            return isTrackUri(m.uri) && typeof m.toIndex === 'number'
                ? { type: 'queue.move', uri: m.uri, toIndex: m.toIndex }
                : undefined;
        default:
            return undefined;
    }
}

function isPlayId(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= PLAY_ID_MAX;
}

function isMessageId(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= MESSAGE_ID_MAX;
}

function isTrackUri(value: unknown): value is string {
    return typeof value === 'string' && TRACK_URI.test(value);
}

function invalid(message: string): ParseResult {
    return { ok: false, error: { code: 'VALIDATION', message } };
}

/** Turns a validated client message into a room event attributed to the authenticated sender. */
export function toRoomEvent(message: ClientMessage, userId: UserId): RoomEvent {
    switch (message.type) {
        case 'chat':
            return {
                type: 'chat',
                userId,
                text: message.text,
                ...(message.quoteId !== undefined && { quoteId: message.quoteId }),
            };
        case 'vote':
            return { type: 'vote', userId, playId: message.playId, value: message.value };
        case 'booth.join':
            return { type: 'boothJoin', userId };
        case 'booth.leave':
            return { type: 'boothLeave', userId };
        case 'skip':
            return { type: 'skip', userId, playId: message.playId };
        case 'queue.remove':
            return { type: 'queueRemove', userId, uri: message.uri };
        case 'queue.move':
            return { type: 'queueMove', userId, uri: message.uri, toIndex: message.toIndex };
        case 'queue.clear':
            return { type: 'queueClear', userId };
        case 'queue.shuffle':
            return { type: 'queueShuffle', userId };
    }
}
