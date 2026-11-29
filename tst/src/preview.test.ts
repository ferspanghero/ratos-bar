import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PREVIEW_MS } from '@shared/playback';
import type { Track } from '@shared/room/types';
import type { PlayerAdapter } from '../../src/lib/player';
import { bindPreviewPlayer, stopPreview, togglePreview } from '../../src/lib/preview';

const track = (id: string, durationMs = 200_000): Track => ({
    id,
    uri: `spotify:track:${id}`,
    name: id,
    artists: ['X'],
    album: 'A',
    durationMs,
});

type Deferred = { resolve: () => void; reject: (e: Error) => void };

/** A player whose preview() calls stay pending until the test settles them. */
function stubPlayer() {
    const pending: Deferred[] = [];
    const calls: string[] = [];
    const player = {
        preview: vi.fn((uri: string, positionMs: number) => {
            calls.push(`preview ${uri} @${positionMs}`);

            return new Promise<void>((resolve, reject) => pending.push({ resolve, reject }));
        }),
        endPreview: vi.fn(() => calls.push('end')),
    } as unknown as PlayerAdapter;

    return { player, pending, calls };
}

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    stopPreview();
    bindPreviewPlayer(undefined);
    vi.useRealTimers();
});

describe('togglePreview', () => {
    test('startsAtThirtyPercentAndEndsAfterThirtySeconds', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);

        // Act
        const started = togglePreview(track('a'));
        pending[0]?.resolve();
        await started;
        vi.advanceTimersByTime(PREVIEW_MS - 1);
        const before = [...calls];
        vi.advanceTimersByTime(1);

        // Assert
        expect(before).toEqual(['preview spotify:track:a @60000']);
        expect(calls).toEqual(['preview spotify:track:a @60000', 'end']);
    });

    test('aSecondClickOnTheSameTrackStopsIt', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);
        const started = togglePreview(track('a'));
        pending[0]?.resolve();
        await started;

        // Act
        await togglePreview(track('a'));

        // Assert
        expect(calls).toEqual(['preview spotify:track:a @60000', 'end']);
    });

    test('switchingTracksNeverReturnsToTheRoomInBetween', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);
        const first = togglePreview(track('a'));
        pending[0]?.resolve();
        await first;

        // Act
        const second = togglePreview(track('b'));
        pending[1]?.resolve();
        await second;

        // Assert
        expect(calls).toEqual(['preview spotify:track:a @60000', 'preview spotify:track:b @60000']);
    });

    test('aStartThatIsSupersededAndThenFailsIsSilentAndLeavesTheNewPreviewAlone', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);
        const first = togglePreview(track('a'));
        const second = togglePreview(track('b'));

        // Act
        pending[0]?.reject(new Error('late failure of the superseded start'));
        await expect(first).resolves.toBeUndefined();
        pending[1]?.resolve();
        await second;

        // Assert
        expect(calls).toEqual(['preview spotify:track:a @60000', 'preview spotify:track:b @60000']);
    });

    test('aFailureOfTheCurrentStartPropagatesAndClearsThePreview', async () => {
        // Arrange
        const { player, pending } = stubPlayer();
        bindPreviewPlayer(player);
        const started = togglePreview(track('a'));

        // Act
        pending[0]?.reject(new Error('Spotify Premium is required to preview.'));

        // Assert
        await expect(started).rejects.toThrow('Premium is required');
        const again = togglePreview(track('a'));
        expect(player.preview).toHaveBeenCalledTimes(2);
        pending[1]?.resolve();
        await again;
    });

    test('stoppingWhileTheStartIsPendingStopsAgainOnceItLands', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);
        const started = togglePreview(track('a'));
        stopPreview();

        // Act
        pending[0]?.resolve();
        await started;

        // Assert
        expect(calls).toEqual(['preview spotify:track:a @60000', 'end', 'end']);
    });

    test('theTimerOfASupersededPreviewDoesNotEndTheNewOne', async () => {
        // Arrange
        const { player, pending, calls } = stubPlayer();
        bindPreviewPlayer(player);
        const first = togglePreview(track('a'));
        pending[0]?.resolve();
        await first;
        vi.advanceTimersByTime(20_000);
        const second = togglePreview(track('b'));
        pending[1]?.resolve();
        await second;

        // Act
        vi.advanceTimersByTime(15_000);

        // Assert
        expect(calls).not.toContain('end');
    });

    test('rejectsWhenThereIsNoPlayer', async () => {
        // Act, Assert
        await expect(togglePreview(track('a'))).rejects.toThrow('not available');
    });

    test('stopPreviewWithNothingPlayingDoesNothing', () => {
        // Arrange
        const { player } = stubPlayer();
        bindPreviewPlayer(player);

        // Act
        stopPreview();

        // Assert
        expect(player.endPreview).not.toHaveBeenCalled();
    });
});
