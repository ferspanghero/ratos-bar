import { expect, test } from '@playwright/test';
import { addTrack, chatLog, join, nowTitle, resetRoom } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

test('a majority of thumbs down skips the track; a tie does not', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    const caio = await join(browser, 'Caio');
    await addTrack(ana.page, 'Rapture');
    await addTrack(ana.page, 'Heart of Glass');
    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();
    await expect(nowTitle(caio.page)).toHaveText('Rapture');

    await bia.page.getByRole('button', { name: 'Thumbs down' }).click();
    await expect(caio.page.getByTestId('downs')).toHaveText('1');
    await expect(nowTitle(caio.page)).toHaveText('Rapture');

    await caio.page.getByRole('button', { name: 'Thumbs down' }).click();

    await expect(nowTitle(ana.page)).toHaveText('Heart of Glass');
    await expect(chatLog(ana.page)).toContainText('Skipped by vote');
});

test('the DJ cannot vote on their own track', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');

    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();

    await expect(nowTitle(ana.page)).toHaveText('Rapture');
    await expect(ana.page.getByRole('button', { name: 'Thumbs up' })).toBeDisabled();
    await expect(ana.page.getByRole('button', { name: 'Thumbs down' })).toBeDisabled();
});

test('thumbs up earn the DJ points on the leaderboard', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await addTrack(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();
    await expect(nowTitle(bia.page)).toHaveText('Rapture');
    await bia.page.getByRole('tab', { name: 'Cheese board' }).click();

    await bia.page.getByRole('button', { name: 'Thumbs up' }).click();
    await expect(bia.page.getByRole('button', { name: 'Thumbs up' })).toHaveAttribute('aria-pressed', 'true');
    await expect(ana.page.getByTestId('ups')).toHaveText('1');
    await ana.page.getByRole('button', { name: 'Skip' }).click();

    const board = bia.page.getByRole('region', { name: 'Leaderboard' });
    await expect(board).toContainText('Ana');
    await expect(board.locator('.points')).toHaveText('1');
});

test('a thumbs up puts a badge on the voter for everyone', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await addTrack(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();
    await expect(nowTitle(bia.page)).toHaveText('Rapture');
    const biaRow = ana.page.getByRole('list', { name: 'Rats in the room' }).getByRole('listitem').filter({ hasText: 'Bia' });
    await expect(biaRow.locator('.dope-badge')).toHaveCount(0);

    await bia.page.getByRole('button', { name: 'Thumbs up' }).click();

    await expect(biaRow.locator('.dope-badge')).toBeVisible();
});
