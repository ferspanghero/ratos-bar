/**
 * The room Durable Object's behavior, independent of the Workers runtime: it loads and persists
 * room state, feeds socket frames and alarms through the pure reducer, and executes the resulting
 * effects. `room-do.ts` adapts the runtime's Durable Object API onto this class.
 */

import { log } from '@api/log';
import { playsRepo } from '@api/repos/plays';
import { parseClientMessage, toRoomEvent, type ServerMessage } from '@shared/room/protocol';
import { initialRoomState, reduce } from '@shared/room/reducer';
import { toSnapshot } from '@shared/room/snapshot';
import type { ChatMessage, Effect, PlayRecord, RoomError, RoomEvent, RoomState, Track, UserId } from '@shared/room/types';

/** The subset of a hibernatable WebSocket the room uses. */
export type SocketLike = {
    readonly readyState: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    serializeAttachment(value: unknown): void;
    deserializeAttachment(): unknown;
};

/** The subset of `DurableObjectState` the room uses. */
export type RoomHost = {
    storage: {
        get<T>(key: string): Promise<T | undefined>;
        put(key: string, value: unknown): Promise<void>;
        setAlarm(at: number): Promise<void>;
        deleteAlarm(): Promise<void>;
        deleteAll(): Promise<void>;
    };
    acceptWebSocket(ws: SocketLike): void;
    getWebSockets(): SocketLike[];
};

export type RoomDeps = {
    host: RoomHost;
    db: D1Database;
    now: () => number;
    newId: () => string;
    random: () => number;
};

/** Who a socket belongs to, stored on the socket so it survives hibernation. */
export type SocketUser = { userId: UserId; name: string; avatarUrl?: string };

/** `WebSocket.OPEN`; closing sockets stay listed by the runtime until their close handler runs. */
const OPEN = 1;
const ROOM_KEY = 'room';
const CHAT_KEY = 'chat';

/**
 * The single room's behavior: one instance per Durable Object, holding the loaded state in memory
 * and persisting it after every accepted event.
 */
export class RoomCore {
    readonly #deps: RoomDeps;
    #state: RoomState | undefined;
    /** Sockets whose close was already handled; the runtime may report both close and error. */
    readonly #closed = new WeakSet<SocketLike>();

    constructor(deps: RoomDeps) {
        this.#deps = deps;
    }

    /** Accepts a new socket for an authenticated user and joins them to the room. */
    async open(ws: SocketLike, user: SocketUser): Promise<void> {
        await this.#load();
        this.#deps.host.acceptWebSocket(ws);
        ws.serializeAttachment(user);
        this.#send(ws, { type: 'chat.history', serverNow: this.#deps.now(), messages: this.#current().chat });
        await this.#dispatch(
            {
                type: 'connect',
                userId: user.userId,
                name: user.name,
                ...(user.avatarUrl !== undefined && { avatarUrl: user.avatarUrl }),
            },
            ws,
        );
    }

    /** Handles one client frame from a socket. */
    async message(ws: SocketLike, raw: string | ArrayBuffer): Promise<void> {
        await this.#load();
        const parsed = parseClientMessage(raw);

        if (!parsed.ok) {
            this.#sendError(ws, parsed.error);

            return;
        }

        await this.#dispatch(toRoomEvent(parsed.message, userOf(ws).userId), ws);
    }

    /** Handles a socket closing or erroring; repeat calls for one socket are ignored. */
    async close(ws: SocketLike): Promise<void> {
        if (this.#closed.has(ws)) {
            return;
        }

        this.#closed.add(ws);

        // A fresh load already counts sockets without this one, so only peers need telling.
        if (await this.#load(ws)) {
            await this.#execute([{ type: 'broadcast' }]);

            return;
        }

        await this.#dispatch({ type: 'disconnect', userId: userOf(ws).userId });
    }

    /** Handles the storage alarm; the reducer decides from the current play whether it is due. */
    async alarm(): Promise<void> {
        await this.#load();
        await this.#dispatch({ type: 'alarm' });
    }

    /** Adds a server-validated track to a user's queue. Returns the rejection, if any. */
    async queueAdd(userId: UserId, track: Track): Promise<RoomError | undefined> {
        await this.#load();

        return this.#dispatch({ type: 'queueAdd', userId, track });
    }

    /** Closes every socket a user holds (after they log out); their close handlers update presence. */
    kick(userId: UserId): void {
        for (const ws of this.#deps.host.getWebSockets()) {
            if (userOf(ws).userId === userId) {
                ws.close(4001, 'signed out');
            }
        }
    }

    /** Wipes the room (TEST stage only): closes every socket and deletes all stored state. */
    async reset(): Promise<void> {
        for (const ws of this.#deps.host.getWebSockets()) {
            try {
                ws.close(1012, 'room reset');
            } catch {
                // Already closing; nothing to do.
            }
        }

        await this.#deps.host.storage.deleteAlarm();
        await this.#deps.host.storage.deleteAll();
        this.#state = undefined;
    }

    /**
     * Loads state on first use. Connection counts are rebuilt from the sockets that are actually
     * open, since closes can be missed while the object is evicted.
     *
     * @param closing a socket that is closing and must not be counted
     * @returns true when this call performed the load
     */
    async #load(closing?: SocketLike): Promise<boolean> {
        if (this.#state) {
            return false;
        }

        const { storage } = this.#deps.host;
        const stored = await storage.get<Omit<RoomState, 'chat'>>(ROOM_KEY);
        const chat = (await storage.get<ChatMessage[]>(CHAT_KEY)) ?? [];
        const state: RoomState = { ...(stored ?? initialRoomState()), chat };
        const counts = new Map<UserId, number>();

        for (const ws of this.#deps.host.getWebSockets()) {
            if (ws !== closing) {
                const { userId } = userOf(ws);
                counts.set(userId, (counts.get(userId) ?? 0) + 1);
            }
        }

        for (const member of Object.values(state.members)) {
            member.connections = counts.get(member.userId) ?? 0;
        }

        this.#state = state;

        if (stored) {
            const { chat: _chat, ...room } = state;
            await storage.put(ROOM_KEY, room);
        }

        return true;
    }

    #current(): RoomState {
        return this.#state as RoomState;
    }

    async #dispatch(event: RoomEvent, sender?: SocketLike): Promise<RoomError | undefined> {
        const before = this.#current();
        const result = reduce(before, event, {
            now: this.#deps.now(),
            newId: this.#deps.newId,
            random: this.#deps.random,
        });

        if (result.error) {
            if (sender) {
                this.#sendError(sender, result.error);
            }

            return result.error;
        }

        this.#state = result.state;
        await this.#persist(result.state, before);
        await this.#execute(result.effects);

        return undefined;
    }

    async #persist(next: RoomState, before: RoomState): Promise<void> {
        if (next === before) {
            return;
        }

        const { chat, ...room } = next;
        await this.#deps.host.storage.put(ROOM_KEY, room);

        if (chat !== before.chat) {
            await this.#deps.host.storage.put(CHAT_KEY, chat);
        }
    }

    async #execute(effects: Effect[]): Promise<void> {
        // D1 writes are external I/O, during which the runtime may deliver other events. Arm the
        // alarm and notify sockets first, so a later event can never be overtaken by this one.
        const ordered = [
            ...effects.filter((e) => e.type !== 'recordPlay'),
            ...effects.filter((e) => e.type === 'recordPlay'),
        ];

        for (const effect of ordered) {
            switch (effect.type) {
                case 'chat':
                    this.#sendAll({ type: 'chat', serverNow: this.#deps.now(), message: effect.message });
                    break;
                case 'broadcast':
                    for (const ws of this.#deps.host.getWebSockets()) {
                        const room = toSnapshot(this.#current(), userOf(ws).userId);
                        this.#send(ws, { type: 'snapshot', serverNow: this.#deps.now(), room });
                    }
                    break;
                case 'scheduleAlarm':
                    await this.#deps.host.storage.setAlarm(effect.at);
                    break;
                case 'recordPlay':
                    await this.#recordPlay(effect.play);
                    break;
            }
        }
    }

    async #recordPlay(play: PlayRecord): Promise<void> {
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                await playsRepo.insert(this.#deps.db, play);
                log.info('play recorded', { djId: play.djId, endReason: play.endReason, ups: play.ups });
                // Only now does the leaderboard include this play; clients refetch on this signal.
                this.#sendAll({ type: 'leaderboard', serverNow: this.#deps.now() });

                return;
            } catch (error) {
                log.warn('play record failed', { attempt, djId: play.djId, err: (error as Error).message });
            }
        }
    }

    #sendAll(message: ServerMessage): void {
        for (const ws of this.#deps.host.getWebSockets()) {
            this.#send(ws, message);
        }
    }

    #sendError(ws: SocketLike, error: RoomError): void {
        this.#send(ws, { type: 'error', serverNow: this.#deps.now(), code: error.code, message: error.message });
    }

    #send(ws: SocketLike, message: ServerMessage): void {
        if (ws.readyState === OPEN) {
            ws.send(JSON.stringify(message));
        }
    }
}

function userOf(ws: SocketLike): SocketUser {
    return ws.deserializeAttachment() as SocketUser;
}
