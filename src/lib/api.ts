/** Typed client for the Worker's HTTP API, unwrapping the `{ error: { code, message } }` envelope. */

import type { EndReason, Track } from '@shared/room/types';

export type Me = { id: number; displayName: string; avatarUrl?: string; testStage?: true };
export type LeaderboardRow = { userId: number; displayName: string; avatarUrl?: string; points: number; plays: number };

export type HistoryRow = {
    id: number;
    trackName: string;
    artists: string;
    imageUrl?: string;
    djId: number;
    djName: string;
    endedAt: number;
    ups: number;
    downs: number;
    endReason: EndReason;
};

export class ApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(status: number, code: string, message: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
    }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(path, {
        ...init,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', ...init.headers },
    });

    if (res.status === 204) {
        return undefined as T;
    }

    const body = (await res.json().catch(() => undefined)) as
        | { error?: { code?: string; message?: string } }
        | undefined;

    if (!res.ok) {
        throw new ApiError(
            res.status,
            body?.error?.code ?? 'UNKNOWN',
            body?.error?.message ?? `request failed (${res.status})`,
        );
    }

    return body as T;
}

export const api = {
    me: () => request<Me>('/api/me'),
    logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
    search: (q: string, signal: AbortSignal) =>
        request<{ tracks: Track[] }>(`/api/search?q=${encodeURIComponent(q)}`, { signal }),
    queueAdd: (trackId: string) => request<void>('/api/queue', { method: 'POST', body: JSON.stringify({ trackId }) }),
    leaderboard: () => request<{ rows: LeaderboardRow[] }>('/api/leaderboard'),
    starred: () => request<{ tracks: Track[] }>('/api/starred'),
    star: (trackId: string) =>
        request<{ track: Track }>(`/api/starred/${encodeURIComponent(trackId)}`, { method: 'PUT' }),
    unstar: (trackId: string) => request<void>(`/api/starred/${encodeURIComponent(trackId)}`, { method: 'DELETE' }),
    recent: () => request<{ tracks: Track[] }>('/api/recent'),
    history: () => request<{ rows: HistoryRow[] }>('/api/history'),
    spotifyToken: () => request<{ accessToken: string; expiresAt: number }>('/api/spotify/token'),
};
