import { expect, test } from '@playwright/test';
import { addTrack, join, queueTitles, resetRoom, showQueue } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

test('search suggests tracks after two characters and adds with the keyboard', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await ana.page.getByRole('tab', { name: /^Search/ }).click();
    const search = ana.page.getByLabel('Search Spotify');

    await search.fill('d');
    await ana.page.waitForTimeout(600);
    await expect(ana.page.getByRole('listbox')).toHaveCount(0);

    await search.fill('daft');
    const options = ana.page.getByRole('option');
    await expect(options.first()).toBeVisible();
    expect(await options.count()).toBeLessThanOrEqual(10);
    const second = (await options.nth(1).locator('.title').textContent()) ?? '';

    await search.press('ArrowDown');
    await search.press('Enter');

    await expect(options.nth(1).locator('.pick-mark.done')).toBeVisible();
    await showQueue(ana.page);
    await expect(queueTitles(ana.page)).toHaveCount(1);
    await expect(queueTitles(ana.page).first()).toContainText(second);
});

test('search says so when nothing matches', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await ana.page.getByRole('tab', { name: /^Search/ }).click();

    await ana.page.getByLabel('Search Spotify').fill('zzzzzz');

    await expect(ana.page.getByText('No tracks found.')).toBeVisible();
});

test('duplicate and over-limit adds are rejected with a message', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Digital Love');

    await ana.page.getByRole('tab', { name: /^Search/ }).click();
    await ana.page.getByLabel('Search Spotify').fill('Digital Love');
    await ana.page.getByRole('option', { name: /Digital Love/ }).click();
    await expect(ana.page.getByRole('alert')).toContainText('already in your queue');
    await showQueue(ana.page);
    await expect(queueTitles(ana.page)).toHaveCount(1);

    // Fill the rest from inside the page: Playwright's API client withholds the Secure session
    // cookie over plain-HTTP 127.0.0.1, while the browser sends it.
    const statuses = await ana.page.evaluate(async () => {
        const out: number[] = [];
        for (let i = 1; i <= 49; i++) {
            const trackId = `fkf${String(i).padStart(2, '0')}`;
            const res = await fetch('/api/queue', { method: 'POST', body: JSON.stringify({ trackId }) });
            out.push(res.status);
        }

        return out;
    });
    expect(statuses.every((s) => s === 204)).toBe(true);
    await expect(queueTitles(ana.page)).toHaveCount(50);

    await ana.page.getByRole('tab', { name: /^Search/ }).click();
    await ana.page.getByLabel('Search Spotify').fill('Filler Track 50');
    await ana.page.getByRole('option', { name: /Filler Track 50/ }).click();
    await expect(ana.page.getByRole('alert')).toContainText('at most 50 tracks');
    await showQueue(ana.page);
    await expect(queueTitles(ana.page)).toHaveCount(50);
});

test('move to top and remove persist across reloads', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    await addTrack(ana.page, 'Heart of Glass');
    await addTrack(ana.page, 'Mamma Mia');

    await ana.page.getByRole('button', { name: 'Move Mamma Mia to top' }).click();
    await expect(queueTitles(ana.page).first()).toContainText('Mamma Mia');
    await expect(ana.page.getByRole('button', { name: 'Move Mamma Mia to top' })).toBeDisabled();
    await ana.page.getByRole('button', { name: 'Remove Rapture' }).click();
    await expect(queueTitles(ana.page)).toHaveCount(2);

    await ana.page.reload();

    await expect(ana.page.getByRole('tab', { name: /^Queue/ })).toContainText('2');
    await expect(queueTitles(ana.page).nth(0)).toContainText('Mamma Mia');
    await expect(queueTitles(ana.page).nth(1)).toContainText('Heart of Glass');
});

test('empty needs a second click, then clears the queue', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    await addTrack(ana.page, 'Heart of Glass');

    await ana.page.getByRole('button', { name: 'Empty queue' }).click();
    await expect(queueTitles(ana.page)).toHaveCount(2);
    await ana.page.getByRole('button', { name: 'Confirm empty queue' }).click();

    await expect(ana.page.getByText('Your queue is empty.')).toBeVisible();
    await expect(ana.page.getByRole('tab', { name: /^Queue/ })).toContainText('0');
    await expect(ana.page.getByRole('button', { name: 'Empty queue' })).toBeDisabled();
});

test('shuffle reorders the queue but keeps every track', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await ana.page.evaluate(async () => {
        for (let i = 1; i <= 12; i++) {
            const trackId = `fkf${String(i).padStart(2, '0')}`;
            await fetch('/api/queue', { method: 'POST', body: JSON.stringify({ trackId }) });
        }
    });
    await expect(queueTitles(ana.page)).toHaveCount(12);
    const before = await queueTitles(ana.page).allTextContents();

    await ana.page.getByRole('button', { name: 'Shuffle queue' }).click();

    // Twelve tracks give 12! orders, so landing on the original one is not a realistic flake.
    await expect.poll(async () => (await queueTitles(ana.page).allTextContents()).join('|')).not.toBe(before.join('|'));
    const after = await queueTitles(ana.page).allTextContents();
    expect([...after].sort()).toEqual([...before].sort());
});
