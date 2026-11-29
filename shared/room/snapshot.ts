/** Builds the per-viewer view of the room that the Durable Object broadcasts after every change. */

import type { RoomSnapshot } from './protocol';
import type { RoomState, UserId } from './types';

/**
 * Projects the room state for one viewer: online members, booth seats with queue lengths, the
 * current play with vote tallies, the viewer's own vote and queue (queues of others are never included), and who gave the
 * current track a thumbs up (`upVoters`, public to the room).
 */
export function toSnapshot(state: RoomState, viewerId: UserId): RoomSnapshot {
    const nameOf = (userId: UserId): string => state.members[String(userId)]?.name ?? `User ${userId}`;
    const votes = Object.values(state.votes);
    const playing = state.nowPlaying;
    const myVote = state.votes[String(viewerId)];
    const avatarOf = (userId: UserId): { avatarUrl?: string } => {
        const url = state.members[String(userId)]?.avatarUrl;

        return url === undefined ? {} : { avatarUrl: url };
    };

    return {
        me: viewerId,
        members: Object.values(state.members)
            .filter((m) => m.connections > 0)
            .map((m) => ({ userId: m.userId, name: m.name, ...avatarOf(m.userId) }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        booth: state.booth.map((userId) => ({
            userId,
            name: nameOf(userId),
            online: (state.members[String(userId)]?.connections ?? 0) > 0,
            queueLength: state.queues[String(userId)]?.length ?? 0,
            ...avatarOf(userId),
        })),
        ...(playing && {
            nowPlaying: {
                playId: playing.playId,
                track: playing.track,
                djId: playing.djId,
                djName: nameOf(playing.djId),
                startedAt: playing.startedAt,
            },
        }),
        tally: { ups: votes.filter((v) => v === 'up').length, downs: votes.filter((v) => v === 'down').length },
        upVoters: Object.entries(state.votes)
            .filter(([, vote]) => vote === 'up')
            .map(([id]) => Number(id))
            .sort((a, b) => a - b),
        ...(myVote && { myVote }),
        myQueue: state.queues[String(viewerId)] ?? [],
    };
}
