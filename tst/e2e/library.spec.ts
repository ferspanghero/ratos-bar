import { expect, test, type Page } from '@playwright/test';
import { addTrack, join, nowTitle, queueTitles, resetRoom, showQueue } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

const searchFor = async (page: Page, term: string) => {
    await page.getByRole('tab', { name: /^Search/ }).click();
    await page.getByLabel('Search Spotify').fill(term);
};

test('hovering a search result shows its album', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'One More Time');

    await expect(ana.page.getByRole('option', { name: /One More Time/ })).toHaveAttribute(
        'title',
        'One More Time (Single)',
    );
});

test('a starred track keeps in the Starred tab across reloads without being queued', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    const star = ana.page.getByRole('button', { name: 'Star Rapture' });

    await star.click();
    await expect(star).toHaveAttribute('aria-pressed', 'true');

    // Starring must not also add the track to the queue.
    await showQueue(ana.page);
    await expect(ana.page.getByText('Your queue is empty.')).toBeVisible();

    await ana.page.reload();
    await ana.page.getByRole('tab', { name: /^Starred/ }).click();
    await expect(ana.page.getByRole('list', { name: 'Starred tracks' })).toContainText('Rapture');
});

test('unstarring removes the track from the Starred tab', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Star Rapture' }).click();
    await ana.page.getByRole('tab', { name: /^Starred/ }).click();

    await ana.page.getByRole('button', { name: 'Star Rapture' }).click();

    await expect(ana.page.getByText('Star a track to keep it here.')).toBeVisible();
});

test('stars are personal', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await searchFor(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Star Rapture' }).click();
    await expect(ana.page.getByRole('button', { name: 'Star Rapture' })).toHaveAttribute('aria-pressed', 'true');

    await bia.page.getByRole('tab', { name: /^Starred/ }).click();

    await expect(bia.page.getByText('Star a track to keep it here.')).toBeVisible();
});

test('a starred track can be queued from the Starred tab', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Star Rapture' }).click();
    await ana.page.getByRole('tab', { name: /^Starred/ }).click();

    await ana.page.getByRole('button', { name: 'Add Rapture to my queue' }).click();

    await expect(ana.page.getByRole('button', { name: 'Add Rapture to my queue' })).toBeDisabled();
    await showQueue(ana.page);
    await expect(queueTitles(ana.page)).toHaveText(['Rapture']);
});

test('the now-playing header has a star', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();
    await expect(nowTitle(ana.page)).toHaveText('Rapture');

    await ana.page.getByRole('region', { name: 'Now playing' }).getByRole('button', { name: 'Star Rapture' }).click();

    await ana.page.getByRole('tab', { name: /^Starred/ }).click();
    await expect(ana.page.getByRole('list', { name: 'Starred tracks' })).toContainText('Rapture');
});

test('the Recent tab lists recently played tracks and queues one', async ({ browser }) => {
    const ana = await join(browser, 'Ana');

    await ana.page.getByRole('tab', { name: /^Recent/ }).click();

    const list = ana.page.getByRole('list', { name: 'Recently played' });
    await expect(list.locator('.title')).toHaveText(['Rapture', 'Heart of Glass', 'Bizarre Love Triangle']);
    await ana.page.getByRole('button', { name: 'Add Heart of Glass to my queue' }).click();
    await showQueue(ana.page);
    await expect(queueTitles(ana.page)).toHaveText(['Heart of Glass']);
});

/** What the test-stage player was asked to do: it has no audio, so it logs `preview <uri> @<ms>` and `end`. */
const previewLog = (page: Page) =>
    page.evaluate(() => (window as unknown as { ratosPreviewLog?: string[] }).ratosPreviewLog ?? []);

test('every track list offers a preview on the album art', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    await searchFor(ana.page, 'Digital Love');
    await ana.page.getByRole('button', { name: 'Star Digital Love' }).click();

    await expect(ana.page.locator('.preview-art').getByRole('button', { name: 'Preview Digital Love' })).toBeVisible();
    await ana.page.getByRole('tab', { name: /^Starred/ }).click();
    await expect(ana.page.locator('.preview-art').getByRole('button', { name: 'Preview Digital Love' })).toBeVisible();
    await ana.page.getByRole('tab', { name: /^Recent/ }).click();
    await expect(ana.page.locator('.preview-art').getByRole('button', { name: 'Preview Heart of Glass' })).toBeVisible();
    await showQueue(ana.page);
    await expect(ana.page.locator('.preview-art').getByRole('button', { name: 'Preview Rapture' })).toBeVisible();
});

test('a preview starts listening, plays from 30% in, stops on a second click, and never queues the track', async ({
    browser,
}) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    const preview = ana.page.getByRole('button', { name: 'Preview Rapture' });

    await preview.click();

    await expect(preview).toHaveAttribute('aria-pressed', 'true');
    await expect(ana.page.getByRole('button', { name: 'Sync' })).toBeVisible();
    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000']);
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'false');
    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000', 'end']);
    await showQueue(ana.page);
    await expect(ana.page.getByText('Your queue is empty.')).toBeVisible();
});

test('starting another preview switches clips without returning to the room', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Daft');
    const first = ana.page.getByRole('button', { name: 'Preview One More Time' });
    const second = ana.page.getByRole('button', { name: 'Preview Around the World' });

    await first.click();
    await second.click();

    await expect(first).toHaveAttribute('aria-pressed', 'false');
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    expect(await previewLog(ana.page)).toEqual([
        'preview spotify:track:fk01 @60000',
        'preview spotify:track:fk02 @60000',
    ]);
});

test('Sync stops a preview and returns to the room', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    const preview = ana.page.getByRole('button', { name: 'Preview Rapture' });
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');

    await ana.page.getByRole('button', { name: 'Sync' }).click();

    await expect(preview).toHaveAttribute('aria-pressed', 'false');
    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000', 'end']);
});

test('leaving the tab stops a preview', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await searchFor(ana.page, 'Rapture');
    const preview = ana.page.getByRole('button', { name: 'Preview Rapture' });
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');

    await showQueue(ana.page);

    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000', 'end']);
});

test('a preview started from the Queue tab stops when leaving it', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    const preview = ana.page.getByLabel('Queued tracks').getByRole('button', { name: 'Preview Rapture' });
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');

    await ana.page.getByRole('tab', { name: /^Search/ }).click();

    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000', 'end']);
});

test('a preview ends by itself after thirty seconds', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await ana.page.clock.install();
    await searchFor(ana.page, 'Rapture');
    const preview = ana.page.getByRole('button', { name: 'Preview Rapture' });
    await preview.click();
    await expect(preview).toHaveAttribute('aria-pressed', 'true');

    await ana.page.clock.fastForward(29_000);
    await expect(preview).toHaveAttribute('aria-pressed', 'true');
    await ana.page.clock.fastForward(2_000);

    await expect(preview).toHaveAttribute('aria-pressed', 'false');
    expect(await previewLog(ana.page)).toEqual(['preview spotify:track:fk11 @60000', 'end']);
});

test('the play history lists a finished play with its DJ and votes', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Quick Jingle');
    await addTrack(ana.page, 'Around the World');
    await ana.page.getByRole('tab', { name: 'History' }).click();
    await expect(ana.page.getByText('Nothing played yet.')).toBeVisible();

    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();
    await expect(nowTitle(ana.page)).toHaveText('Quick Jingle');
    await expect(nowTitle(ana.page)).toHaveText('Around the World', { timeout: 15_000 });

    const row = ana.page.getByRole('region', { name: 'Play history' }).getByRole('listitem').first();
    await expect(row).toContainText('Quick Jingle');
    await expect(row).toContainText('Test Band');
    await expect(row).toContainText('DJ Ana');
});
