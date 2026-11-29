/**
 * The room's rules as a pure function: `reduce(state, event, ctx)` returns the next state plus the
 * side effects the Durable Object must execute. Rejected events return the input state unchanged
 * with an `error` for the sender. See `project_files/v1/plan.md` (Room rules) for the rule table.
 */

import type {
    ChatMessage,
    ChatQuote,
    EndReason,
    Effect,
    ReduceContext,
    ReduceResult,
    RoomError,
    RoomEvent,
    RoomState,
    SystemKind,
    Track,
    UserId,
    Vote,
} from './types';

/** Most DJs the booth holds at once. */
export const BOOTH_MAX = 5;
/** Most tracks one member may queue. */
export const QUEUE_MAX = 50;
/** Longest chat message, in characters, after trimming. */
export const CHAT_MAX_LENGTH = 500;
/** Longest quoted text kept with a reply, in characters; longer lines are cut and end in an ellipsis. */
export const QUOTE_MAX_LENGTH = 120;
/** Chat lines the room keeps. */
export const CHAT_HISTORY = 200;
/** Consecutive missed turns after which an offline DJ leaves the booth. */
export const MISSED_TURNS_LIMIT = 2;

/** An empty room: no members, an empty booth, silence. */
export function initialRoomState(): RoomState {
    return { members: {}, booth: [], turn: -1, queues: {}, votes: {}, missedTurns: {}, chat: [] };
}

/**
 * Applies one event to the room.
 *
 * @param state current room state (never mutated)
 * @param event the event, whose `userId` is the authenticated actor
 * @param ctx clock, id generator, and random source
 * @returns the next state and effects, or the unchanged state and an `error` when rejected
 */
export function reduce(state: RoomState, event: RoomEvent, ctx: ReduceContext): ReduceResult {
    const draft = new Draft(state, ctx);
    const error = apply(draft, event);

    if (error) {
        return { state, effects: [], error };
    }

    return draft.result(state);
}

function apply(d: Draft, event: RoomEvent): RoomError | undefined {
    switch (event.type) {
        case 'connect':
            return connect(d, event.userId, event.name, event.avatarUrl);
        case 'disconnect':
            return disconnect(d, event.userId);
        case 'chat':
            return chat(d, event.userId, event.text, event.quoteId);
        case 'vote':
            return vote(d, event.userId, event.playId, event.value);
        case 'boothJoin':
            return boothJoin(d, event.userId);
        case 'boothLeave':
            return boothLeave(d, event.userId);
        case 'skip':
            return skip(d, event.userId, event.playId);
        case 'queueAdd':
            return queueAdd(d, event.userId, event.track);
        case 'queueRemove':
            return queueRemove(d, event.userId, event.uri);
        case 'queueMove':
            return queueMove(d, event.userId, event.uri, event.toIndex);
        case 'queueClear':
            return queueClear(d, event.userId);
        case 'queueShuffle':
            return queueShuffle(d, event.userId);
        case 'alarm':
            return alarm(d);
    }
}

/** A mutable copy of the state plus the effects accumulated while applying one event. */
class Draft {
    readonly s: RoomState;
    readonly ctx: ReduceContext;
    readonly effects: Effect[] = [];
    /** Something in `s` changed (chat included). */
    #dirty = false;
    /** Something recipients see in their snapshot changed. */
    #changed = false;

    constructor(state: RoomState, ctx: ReduceContext) {
        this.s = structuredClone(state);
        this.ctx = ctx;
    }

    /** Marks the room state as changed, so recipients get a fresh snapshot. */
    changed(): void {
        this.#dirty = true;
        this.#changed = true;
    }

    result(original: RoomState): ReduceResult {
        const effects = this.#changed ? [...this.effects, { type: 'broadcast' } as const] : this.effects;

        return { state: this.#dirty ? this.s : original, effects };
    }

    isOnline(userId: UserId): boolean {
        return (this.s.members[key(userId)]?.connections ?? 0) > 0;
    }

    nameOf(userId: UserId): string {
        return this.s.members[key(userId)]?.name ?? `User ${userId}`;
    }

    queueOf(userId: UserId): Track[] {
        return this.s.queues[key(userId)] ?? [];
    }

    postChat(message: Omit<ChatMessage, 'id' | 'at'>): void {
        const full: ChatMessage = { id: this.ctx.newId(), at: this.ctx.now, ...message };
        this.s.chat = [...this.s.chat, full].slice(-CHAT_HISTORY);
        this.#dirty = true;
        this.effects.push({ type: 'chat', message: full });
    }

    system(text: string, sysKind: SystemKind): void {
        this.postChat({ kind: 'system', sysKind, text });
    }
}

function key(userId: UserId): string {
    return String(userId);
}

function err(code: RoomError['code'], message: string): RoomError {
    return { code, message };
}

function connect(d: Draft, userId: UserId, name: string, avatarUrl: string | undefined): undefined {
    const existing = d.s.members[key(userId)];
    d.s.members[key(userId)] = {
        userId,
        name,
        connections: (existing?.connections ?? 0) + 1,
        ...(avatarUrl !== undefined && { avatarUrl }),
    };
    d.changed();
    startIfSilent(d);

    return undefined;
}

function disconnect(d: Draft, userId: UserId): undefined {
    const member = d.s.members[key(userId)];

    if (!member || member.connections === 0) {
        return undefined;
    }

    member.connections -= 1;
    d.changed();
    // One fewer eligible voter can turn existing thumbs down into a majority.
    skipIfVotedOff(d);

    return undefined;
}

function chat(d: Draft, userId: UserId, text: string, quoteId: string | undefined): RoomError | undefined {
    if (!d.isOnline(userId)) {
        return err('FORBIDDEN', 'join the room before chatting');
    }

    const trimmed = text.trim();

    if (trimmed.length === 0 || trimmed.length > CHAT_MAX_LENGTH) {
        return err('VALIDATION', `message must be 1 to ${CHAT_MAX_LENGTH} characters`);
    }

    let quote: ChatQuote | undefined;

    if (quoteId !== undefined) {
        const quoted = d.s.chat.find((m) => m.id === quoteId && m.kind === 'user');

        if (!quoted) {
            return err('NOT_FOUND', 'that message is gone');
        }

        quote = { id: quoted.id, name: quoted.name ?? '', text: shorten(quoted.text) };
    }

    d.postChat({ kind: 'user', userId, name: d.nameOf(userId), text: trimmed, ...(quote && { quote }) });

    return undefined;
}

function shorten(text: string): string {
    const chars = Array.from(text);

    return chars.length > QUOTE_MAX_LENGTH ? `${chars.slice(0, QUOTE_MAX_LENGTH).join('')}…` : text;
}

function vote(d: Draft, userId: UserId, playId: string, value: Vote | null): RoomError | undefined {
    const playing = d.s.nowPlaying;

    if (!playing) {
        return err('CONFLICT', 'nothing is playing');
    }

    if (playing.playId !== playId) {
        return err('CONFLICT', 'that track already ended');
    }

    if (!d.isOnline(userId)) {
        return err('FORBIDDEN', 'join the room before voting');
    }

    if (userId === playing.djId) {
        return err('FORBIDDEN', 'DJs cannot vote on their own track');
    }

    if (value === null) {
        delete d.s.votes[key(userId)];
    } else {
        d.s.votes[key(userId)] = value;
    }

    d.changed();
    skipIfVotedOff(d);

    return undefined;
}

/** Skips the current track when a majority of connected non-DJ members voted it down (a tie stays). */
function skipIfVotedOff(d: Draft): void {
    const playing = d.s.nowPlaying;

    if (!playing) {
        return;
    }

    const voters = Object.values(d.s.members).filter((m) => m.connections > 0 && m.userId !== playing.djId);
    const downs = voters.filter((m) => d.s.votes[key(m.userId)] === 'down').length;

    if (downs > voters.length / 2) {
        d.system('Skipped by vote', 'skip');
        endCurrent(d, 'skipped_vote');
        startNext(d);
    }
}

function boothJoin(d: Draft, userId: UserId): RoomError | undefined {
    if (!d.isOnline(userId)) {
        return err('FORBIDDEN', 'join the room before joining the booth');
    }

    if (d.s.booth.includes(userId)) {
        return undefined;
    }

    if (d.s.booth.length >= BOOTH_MAX) {
        return err('CONFLICT', `the booth holds at most ${BOOTH_MAX} DJs`);
    }

    d.s.booth.push(userId);
    delete d.s.missedTurns[key(userId)];
    d.system(`${d.nameOf(userId)} joined the booth`, 'join');
    d.changed();
    startIfSilent(d);

    return undefined;
}

function boothLeave(d: Draft, userId: UserId): undefined {
    const index = d.s.booth.indexOf(userId);

    if (index === -1) {
        return undefined;
    }

    const wasPlaying = d.s.nowPlaying?.djId === userId;

    removeFromBooth(d, index);
    d.system(`${d.nameOf(userId)} left the booth`, 'leave');

    // Stepping down mid-track ends the DJ's track: the next DJ plays at once (or the room goes quiet).
    if (wasPlaying) {
        endCurrent(d, 'skipped_dj');
        startNext(d);
    }

    d.changed();

    return undefined;
}

function skip(d: Draft, userId: UserId, playId: string): RoomError | undefined {
    const playing = d.s.nowPlaying;

    if (!playing) {
        return err('CONFLICT', 'nothing is playing');
    }

    if (playing.playId !== playId) {
        return err('CONFLICT', 'that track already ended');
    }

    if (playing.djId !== userId) {
        return err('FORBIDDEN', 'only the current DJ can skip');
    }

    d.system(`${d.nameOf(userId)} skipped the track`, 'skip');
    endCurrent(d, 'skipped_dj');
    startNext(d);

    return undefined;
}

function queueAdd(d: Draft, userId: UserId, track: Track): RoomError | undefined {
    const queue = d.queueOf(userId);

    if (queue.some((t) => t.uri === track.uri)) {
        return err('CONFLICT', 'that track is already in your queue');
    }

    if (queue.length >= QUEUE_MAX) {
        return err('CONFLICT', `your queue holds at most ${QUEUE_MAX} tracks`);
    }

    d.s.queues[key(userId)] = [...queue, track];
    d.changed();
    startIfSilent(d);

    return undefined;
}

function queueRemove(d: Draft, userId: UserId, uri: string): RoomError | undefined {
    const queue = d.queueOf(userId);

    if (!queue.some((t) => t.uri === uri)) {
        return err('NOT_FOUND', 'that track is not in your queue');
    }

    d.s.queues[key(userId)] = queue.filter((t) => t.uri !== uri);
    d.changed();

    return undefined;
}

function queueMove(d: Draft, userId: UserId, uri: string, toIndex: number): RoomError | undefined {
    const queue = [...d.queueOf(userId)];
    const from = queue.findIndex((t) => t.uri === uri);

    if (from === -1) {
        return err('NOT_FOUND', 'that track is not in your queue');
    }

    if (!Number.isInteger(toIndex) || toIndex < 0 || toIndex >= queue.length) {
        return err('VALIDATION', 'target position is out of range');
    }

    const [moved] = queue.splice(from, 1);
    queue.splice(toIndex, 0, moved as Track);
    d.s.queues[key(userId)] = queue;
    d.changed();

    return undefined;
}

function queueClear(d: Draft, userId: UserId): undefined {
    if (d.queueOf(userId).length === 0) {
        return undefined;
    }

    d.s.queues[key(userId)] = [];
    d.changed();

    return undefined;
}

/** Fisher-Yates over the user's queue; fewer than two tracks has nothing to reorder. */
function queueShuffle(d: Draft, userId: UserId): undefined {
    const queue = [...d.queueOf(userId)];

    if (queue.length < 2) {
        return undefined;
    }

    for (let i = queue.length - 1; i > 0; i--) {
        const j = Math.floor(d.ctx.random() * (i + 1));
        [queue[i], queue[j]] = [queue[j] as Track, queue[i] as Track];
    }

    d.s.queues[key(userId)] = queue;
    d.changed();

    return undefined;
}

function alarm(d: Draft): undefined {
    const playing = d.s.nowPlaying;

    if (!playing) {
        return undefined;
    }

    // The alarm only says "check now"; the current play's own end time decides. An early or
    // stale alarm re-arms for the real end instead of ending a track that just started.
    const endsAt = playing.startedAt + playing.track.durationMs;

    if (d.ctx.now < endsAt) {
        d.effects.push({ type: 'scheduleAlarm', at: endsAt });

        return undefined;
    }

    endCurrent(d, 'ended');
    startNext(d);

    return undefined;
}

/** Ends the current play, recording it with its vote tallies, and clears the votes. */
function endCurrent(d: Draft, endReason: EndReason): void {
    const playing = d.s.nowPlaying;

    if (!playing) {
        return;
    }

    const votes = Object.values(d.s.votes);
    d.effects.push({
        type: 'recordPlay',
        play: {
            djId: playing.djId,
            track: playing.track,
            startedAt: playing.startedAt,
            endedAt: d.ctx.now,
            ups: votes.filter((v) => v === 'up').length,
            downs: votes.filter((v) => v === 'down').length,
            endReason,
        },
    });
    d.s.votes = {};
    delete d.s.nowPlaying;
    d.changed();
}

function startIfSilent(d: Draft): void {
    if (!d.s.nowPlaying) {
        startNext(d);
    }
}

/**
 * Starts the next eligible DJ's top track, scanning the booth after the last turn. Offline DJs
 * passed over on the way count a missed turn; nothing counts when nobody is eligible.
 */
function startNext(d: Draft): void {
    const { booth } = d.s;
    const passedOffline: UserId[] = [];
    let chosen: UserId | undefined;

    for (let step = 1; step <= booth.length; step++) {
        const candidate = booth[(d.s.turn + step) % booth.length] as UserId;
        const online = d.isOnline(candidate);

        if (online && d.queueOf(candidate).length > 0) {
            chosen = candidate;
            break;
        }

        if (!online) {
            passedOffline.push(candidate);
        }
    }

    if (chosen === undefined) {
        return;
    }

    for (const userId of passedOffline) {
        const missed = (d.s.missedTurns[key(userId)] ?? 0) + 1;

        if (missed >= MISSED_TURNS_LIMIT) {
            removeFromBooth(d, d.s.booth.indexOf(userId));
            d.system(`${d.nameOf(userId)} was removed from the booth (offline)`, 'leave');
        } else {
            d.s.missedTurns[key(userId)] = missed;
        }
    }

    const [track, ...rest] = d.queueOf(chosen) as [Track, ...Track[]];
    const playId = d.ctx.newId();
    // The played track stays in its owner's queue, now at the bottom.
    d.s.queues[key(chosen)] = [...rest, track];
    d.s.turn = d.s.booth.indexOf(chosen);
    delete d.s.missedTurns[key(chosen)];
    d.s.nowPlaying = { playId, track, djId: chosen, startedAt: d.ctx.now };
    d.effects.push({ type: 'scheduleAlarm', at: d.ctx.now + track.durationMs });
    d.system(`Now playing: ${track.name} by ${track.artists.join(', ')} (DJ: ${d.nameOf(chosen)})`, 'play');
    d.changed();
}

/** Removes the DJ at `index`, keeping `turn` pointing just before whoever plays next. */
function removeFromBooth(d: Draft, index: number): void {
    const [userId] = d.s.booth.splice(index, 1);

    if (index <= d.s.turn) {
        d.s.turn -= 1;
    }

    delete d.s.missedTurns[key(userId as UserId)];
}
