import { expect, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const ORIGIN = 'http://127.0.0.1:5173';

export type Listener = { context: BrowserContext; page: Page; name: string };

/** Wipes the room and every table so the spec starts from nothing. */
export async function resetRoom(request: APIRequestContext): Promise<void> {
    const res = await request.post('/api/test/reset', { headers: { origin: ORIGIN } });
    expect(res.status()).toBe(204);
}

/** Opens the room as a fresh fake-Spotify user in their own browser context. */
export async function join(browser: Browser, name: string, beforeLoad?: (page: Page) => Promise<void>): Promise<Listener> {
    const context = await browser.newContext();
    const page = await context.newPage();
    const res = await page.request.post('/api/test/login', { data: { name }, headers: { origin: ORIGIN } });
    expect(res.status()).toBe(204);
    await beforeLoad?.(page);
    await page.goto('/');
    await expect(page.getByTestId('me-name')).toHaveText(name);
    await expect(page.getByRole('region', { name: 'My queue' })).toBeVisible();

    return { context, page, name };
}

export async function showQueue(page: Page): Promise<void> {
    await page.getByRole('tab', { name: /^Queue/ }).click();
}

/** Opens the Search tab, searches the fake catalog, and clicks the first result matching `title`. */
export async function searchAndPick(page: Page, title: string): Promise<void> {
    await page.getByRole('tab', { name: /^Search/ }).click();
    await page.getByLabel('Search Spotify').fill(title);
    await page.getByRole('option', { name: new RegExp(title) }).first().click();
}

/** Adds a track through the Search tab, then returns to the Queue tab and checks it is queued. */
export async function addTrack(page: Page, title: string): Promise<void> {
    await searchAndPick(page, title);
    await expect(page.getByRole('option', { name: new RegExp(title) }).first().locator('.pick-mark.done')).toBeVisible();
    await showQueue(page);
    await expect(page.getByLabel('Queued tracks')).toContainText(title);
}

export function queueTitles(page: Page) {
    return page.getByLabel('Queued tracks').locator('.title');
}

export function nowTitle(page: Page) {
    return page.getByTestId('now-title');
}

export function chatLog(page: Page) {
    return page.getByRole('log', { name: 'Chat' });
}

export async function say(page: Page, text: string): Promise<void> {
    await page.getByLabel('Message').fill(text);
    await page.getByRole('button', { name: 'Send' }).click();
}
