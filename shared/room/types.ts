/** Room domain types shared by the Worker (reducer, Durable Object) and the SPA (rendering). */

/** Database id of a signed-in user (`users.id`). */
export type UserId = number;

/** A Spotify track as the room stores and plays it. Metadata comes from Spotify, never the client. */
export type Track = {
    id: string;
    uri: string;
    name: string;
    artists: string[];
    album: string;
    imageUrl?: string;
    durationMs: number;
};

/** A user the room has seen. `connections` counts open sockets; zero means offline. */
export type Member = {
    userId: UserId;
    name: string;
    connections: number;
    avatarUrl?: string;
};

/** The track currently playing for everyone. Clients play it at `serverNow - startedAt`. */
export type NowPlaying = {
    playId: string;
    track: Track;
    djId: UserId;
    startedAt: number;
};

export type Vote = 'up' | 'down';

/** The line a reply quotes, copied when the reply is sent so it outlives the original's history slot. */
export type ChatQuote = { id: string; name: string; text: string };

/** What a system chat line is about; it picks the line's icon. */
export type SystemKind = 'join' | 'leave' | 'play' | 'skip' | 'info';

/** A chat line. System lines (booth changes, skips, now playing) carry no author. */
export type ChatMessage = {
    id: string;
    at: number;
    kind: 'user' | 'system';
    /** Set on system lines by the reducer; lines stored before it existed have none. */
    sysKind?: SystemKind;
    userId?: UserId;
    name?: string;
    text: string;
    quote?: ChatQuote;
};

/**
 * The full live state of the room, persisted by the Durable Object.
 *
 * Maps are keyed by `String(userId)` so the state round-trips through JSON unchanged.
 * Invariants: `booth` holds distinct ids of known members (at most `BOOTH_MAX`); `turn` is the
 * booth index of the DJ whose turn came most recently, or -1 when no turn has happened yet.
 */
export type RoomState = {
    members: Record<string, Member>;
    booth: UserId[];
    turn: number;
    queues: Record<string, Track[]>;
    votes: Record<string, Vote>;
    missedTurns: Record<string, number>;
    nowPlaying?: NowPlaying;
    chat: ChatMessage[];
};

/** Why a play ended, as recorded in the play history. */
export type EndReason = 'ended' | 'skipped_vote' | 'skipped_dj';

/** A finished play, written to the play history the leaderboard is computed from. */
export type PlayRecord = {
    djId: UserId;
    track: Track;
    startedAt: number;
    endedAt: number;
    ups: number;
    downs: number;
    endReason: EndReason;
};

/**
 * Everything that can happen to the room. `userId` is always the authenticated actor; `playId` on
 * votes and skips names the play the client acted on, so a late click cannot hit the next track.
 */
export type RoomEvent =
    | { type: 'connect'; userId: UserId; name: string; avatarUrl?: string }
    | { type: 'disconnect'; userId: UserId }
    | { type: 'chat'; userId: UserId; text: string; quoteId?: string }
    | { type: 'vote'; userId: UserId; playId: string; value: Vote | null }
    | { type: 'boothJoin'; userId: UserId }
    | { type: 'boothLeave'; userId: UserId }
    | { type: 'skip'; userId: UserId; playId: string }
    | { type: 'queueAdd'; userId: UserId; track: Track }
    | { type: 'queueRemove'; userId: UserId; uri: string }
    | { type: 'queueMove'; userId: UserId; uri: string; toIndex: number }
    | { type: 'queueClear'; userId: UserId }
    | { type: 'queueShuffle'; userId: UserId }
    | { type: 'alarm' };

/** Side effects the Durable Object executes after a reduction. */
export type Effect =
    | { type: 'broadcast' }
    | { type: 'chat'; message: ChatMessage }
    | { type: 'scheduleAlarm'; at: number }
    | { type: 'recordPlay'; play: PlayRecord };

export type RoomErrorCode = 'VALIDATION' | 'FORBIDDEN' | 'CONFLICT' | 'NOT_FOUND';

/** A rejected event. The state is unchanged and the error goes back to the sender only. */
export type RoomError = { code: RoomErrorCode; message: string };

/** The outcome of applying one event. */
export type ReduceResult = {
    state: RoomState;
    effects: Effect[];
    error?: RoomError;
};

/** Inputs the reducer needs from outside: the clock, an id generator, and randomness. */
export type ReduceContext = {
    now: number;
    newId: () => string;
    /** Uniform in [0, 1), like `Math.random`; injected so shuffles are testable. */
    random: () => number;
};
