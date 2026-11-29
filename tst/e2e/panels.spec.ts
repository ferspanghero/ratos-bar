import { expect, test } from '@playwright/test';
import { addTrack, join, resetRoom } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

test('tabs move with the arrow keys and each has a panel', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const queueTab = ana.page.getByRole('tab', { name: /Queue/ });

    await queueTab.focus();
    await queueTab.press('ArrowRight');

    const search = ana.page.getByRole('tab', { name: 'Search' });
    await expect(search).toHaveAttribute('aria-selected', 'true');
    expect(await ana.page.evaluate(() => document.activeElement?.id)).toBe('queuepanel-tab-search');
    await expect(ana.page.getByRole('tabpanel', { name: 'Search' })).toBeVisible();

    await search.press('End');
    await expect(ana.page.getByRole('tab', { name: 'Recent' })).toHaveAttribute('aria-selected', 'true');
});

test('the search query survives a tab switch', async ({ browser }) => {
    const ana = await join(browser, 'Ana');

    await ana.page.getByRole('tab', { name: 'Search' }).click();
    await ana.page.getByLabel('Search Spotify').fill('Rapture');
    await expect(ana.page.getByRole('option').first()).toBeVisible();
    await ana.page.getByRole('tab', { name: 'Starred' }).click();
    await ana.page.getByRole('tab', { name: 'Search' }).click();

    await expect(ana.page.getByLabel('Search Spotify')).toHaveValue('Rapture');
    await expect(ana.page.getByRole('option').first()).toBeVisible();
});

test('an armed Sure? disarms by itself', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await addTrack(ana.page, 'Rapture');
    await ana.page.getByRole('tab', { name: /Queue/ }).click();

    await ana.page.getByRole('button', { name: 'Empty queue' }).click();
    await expect(ana.page.getByRole('button', { name: /Sure\?/ })).toBeVisible();
    await expect(ana.page.getByRole('button', { name: 'Empty queue', exact: true })).toBeVisible({ timeout: 6_000 });
    await expect(ana.page.getByRole('button', { name: /Sure\?/ })).toHaveCount(0);
});

test('the phone nav marks the current section as pressed', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await ana.page.setViewportSize({ width: 390, height: 800 });
    const nav = ana.page.getByRole('navigation', { name: 'Sections' });

    await expect(nav.getByRole('button', { name: 'Room' })).toHaveAttribute('aria-pressed', 'true');
});
