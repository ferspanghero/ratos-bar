import { initialRoomState, reduce } from '@shared/room/reducer';
import type { ReduceResult, RoomEvent, RoomState, Track, UserId } from '@shared/room/types';

/** Builds a deterministic test track; the id doubles as the URI suffix. */
export function track(id: string, durationMs = 180_000): Track {
    return {
        id,
        uri: `spotify:track:${id}`,
        name: `Song ${id}`,
        artists: [`Artist ${id}`],
        album: `Album ${id}`,
        durationMs,
    };
}

/** Drives the reducer with a controllable clock and sequential ids, keeping the latest state. */
export class Harness {
    state: RoomState = initialRoomState();
    now = 1_000;
    /** The reducer's source of randomness; tests replace it to pin a shuffle. */
    random: () => number = () => 0;
    last: ReduceResult = { state: this.state, effects: [] };
    #ids = 0;

    apply(event: RoomEvent): ReduceResult {
        this.last = reduce(this.state, event, {
            now: this.now,
            newId: () => `id${++this.#ids}`,
            random: () => this.random(),
        });
        this.state = this.last.state;

        return this.last;
    }

    connect(userId: UserId, name = `U${userId}`, avatarUrl?: string): ReduceResult {
        return this.apply({ type: 'connect', userId, name, ...(avatarUrl !== undefined && { avatarUrl }) });
    }

    clearQueue(userId: UserId): ReduceResult {
        return this.apply({ type: 'queueClear', userId });
    }

    shuffle(userId: UserId): ReduceResult {
        return this.apply({ type: 'queueShuffle', userId });
    }

    disconnect(userId: UserId): ReduceResult {
        return this.apply({ type: 'disconnect', userId });
    }

    add(userId: UserId, ...ids: string[]): ReduceResult {
        let result = this.last;
        for (const id of ids) {
            result = this.apply({ type: 'queueAdd', userId, track: track(id) });
        }

        return result;
    }

    join(userId: UserId): ReduceResult {
        return this.apply({ type: 'boothJoin', userId });
    }

    leave(userId: UserId): ReduceResult {
        return this.apply({ type: 'boothLeave', userId });
    }

    /** Votes on the current play (or on a given play id). */
    vote(userId: UserId, value: 'up' | 'down' | null, playId = this.currentPlayId()): ReduceResult {
        return this.apply({ type: 'vote', userId, playId, value });
    }

    /** Skips the current play (or a given play id). */
    skip(userId: UserId, playId = this.currentPlayId()): ReduceResult {
        return this.apply({ type: 'skip', userId, playId });
    }

    /** Advances the clock to the end of the current track, then fires the alarm. */
    alarm(): ReduceResult {
        const playing = this.state.nowPlaying;

        if (playing) {
            this.now = Math.max(this.now, playing.startedAt + playing.track.durationMs);
        }

        return this.apply({ type: 'alarm' });
    }

    currentPlayId(): string {
        return this.state.nowPlaying?.playId ?? 'none';
    }

    playingId(): string | undefined {
        return this.state.nowPlaying?.track.id;
    }

    queueIds(userId: UserId): string[] {
        return (this.state.queues[String(userId)] ?? []).map((t) => t.id);
    }

    effectTypes(): string[] {
        return this.last.effects.map((e) => e.type);
    }
}
