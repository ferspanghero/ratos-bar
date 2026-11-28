import { expect, test, type Page } from '@playwright/test';
import { addTrack, chatLog, join, nowTitle, queueTitles, resetRoom, searchAndPick, showQueue } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

const booth = (page: Page) => page.getByRole('region', { name: 'DJ booth' });
const joinBooth = (page: Page) => page.getByRole('button', { name: 'Be a DJ' }).click();
const skip = (page: Page) => page.getByRole('button', { name: 'Skip' }).click();

test('joining the booth with a queue starts your top track', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'One More Time');
    await addTrack(ana.page, 'Digital Love');

    await joinBooth(ana.page);

    await expect(nowTitle(ana.page)).toHaveText('One More Time');
    await expect(ana.page.getByTestId('now-dj')).toHaveText('DJ: Ana');
    await expect(queueTitles(ana.page)).toHaveCount(1);
    await expect(ana.page.getByText('Up next')).toBeVisible();
    await expect(queueTitles(ana.page).first()).toContainText('Digital Love');
});

test('turns rotate between DJs', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await addTrack(ana.page, 'Rapture');
    await addTrack(ana.page, 'Heart of Glass');
    await addTrack(bia.page, 'Mamma Mia');
    await joinBooth(ana.page);
    await joinBooth(bia.page);
    await expect(nowTitle(bia.page)).toHaveText('Rapture');

    await skip(ana.page);
    await expect(nowTitle(ana.page)).toHaveText('Mamma Mia');
    await expect(ana.page.getByTestId('now-dj')).toHaveText('DJ: Bia');

    await skip(bia.page);
    await expect(nowTitle(bia.page)).toHaveText('Heart of Glass');
});

test('a DJ with an empty queue is skipped', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await joinBooth(ana.page);
    await addTrack(bia.page, 'Taj Mahal');

    await joinBooth(bia.page);

    await expect(nowTitle(ana.page)).toHaveText('Taj Mahal');
    await expect(ana.page.getByTestId('now-dj')).toHaveText('DJ: Bia');
});

test('the room is silent until a DJ has a track, then starts by itself', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await joinBooth(ana.page);
    await expect(ana.page.getByRole('region', { name: 'Now playing' })).toContainText('Silence');

    // In a silent booth the track starts at once, so it never lingers in the queue.
    await searchAndPick(ana.page, 'Mas Que Nada');

    await expect(nowTitle(ana.page)).toHaveText('Mas Que Nada');
});

test('leaving the booth mid-track lets the track finish', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await addTrack(ana.page, 'Quick Jingle');
    await addTrack(bia.page, 'Dancing Queen');
    await joinBooth(ana.page);
    await joinBooth(bia.page);
    await expect(nowTitle(bia.page)).toHaveText('Quick Jingle');

    await ana.page.getByRole('button', { name: 'Step down' }).click();

    await expect(booth(bia.page)).not.toContainText('Ana');
    await expect(nowTitle(bia.page)).toHaveText('Quick Jingle');
    await expect(nowTitle(bia.page)).toHaveText('Dancing Queen', { timeout: 15_000 });
    await expect(booth(bia.page)).not.toContainText('Ana');
});

test('an offline DJ is removed after two missed turns and keeps their queue', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await addTrack(ana.page, 'Rapture');
    await addTrack(ana.page, 'Heart of Glass');
    await addTrack(bia.page, 'Mamma Mia');
    await addTrack(bia.page, 'Dancing Queen');
    await addTrack(bia.page, 'Taj Mahal');
    await joinBooth(ana.page);
    await joinBooth(bia.page);
    await expect(nowTitle(bia.page)).toHaveText('Rapture');

    await ana.context.close();
    await expect(booth(bia.page)).toContainText('offline');
    // Ana's track keeps playing; Bia is the only voter, so one thumbs down skips it.
    await bia.page.getByRole('button', { name: 'Thumbs down' }).click();
    await expect(nowTitle(bia.page)).toHaveText('Mamma Mia');
    await skip(bia.page);
    await expect(nowTitle(bia.page)).toHaveText('Dancing Queen');
    await skip(bia.page);

    await expect(chatLog(bia.page)).toContainText('Ana was removed from the booth (offline)');
    await expect(booth(bia.page)).not.toContainText('Ana');
    const back = await join(browser, 'Ana');
    await showQueue(back.page);
    await expect(queueTitles(back.page)).toHaveCount(1);
    await expect(queueTitles(back.page).first()).toContainText('Heart of Glass');
});

test('a track ends on its own and the play is recorded', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Quick Jingle');
    await addTrack(ana.page, 'Around the World');

    await ana.page.getByRole('tab', { name: 'Cheese board' }).click();
    await joinBooth(ana.page);
    await expect(nowTitle(ana.page)).toHaveText('Quick Jingle');

    await expect(nowTitle(ana.page)).toHaveText('Around the World', { timeout: 15_000 });
    await expect(ana.page.getByRole('region', { name: 'Leaderboard' })).toContainText('Ana');
});
