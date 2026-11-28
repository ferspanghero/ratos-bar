import { expect, test } from '@playwright/test';
import { ORIGIN, chatLog, join, resetRoom } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

test('sign in shows the user in the header and member list', async ({ browser }) => {
    const ana = await join(browser, 'Ana');

    await expect(ana.page.getByRole('list', { name: 'Rats in the room' })).toContainText('Ana');
    await expect(chatLog(ana.page)).toBeVisible();
    // Stays open: a discarded socket's late close event must not flip the indicator.
    await ana.page.waitForTimeout(1_500);
    expect(await ana.page.locator('.conn').getAttribute('title')).toBe('Room connection: open');
});

test('API rejects requests without a session', async ({ request }) => {
    const res = await request.get('/api/me');

    expect(res.status()).toBe(401);
    expect(await res.json()).toEqual({ error: { code: 'UNAUTHENTICATED', message: expect.any(String) } });
});

test('logout returns to sign-in and ends the session', async ({ browser }) => {
    const ana = await join(browser, 'Ana');

    await ana.page.getByRole('button', { name: 'Log out' }).click();

    await expect(ana.page.getByRole('link', { name: 'Sign in with Spotify' })).toBeVisible();
    // In-page fetch: it carries the browser's cookies, so a surviving session would answer 200.
    const status = await ana.page.evaluate(async () => (await fetch('/api/me')).status);
    expect(status).toBe(401);
});

test('signed-out visitor sees the sign-in screen with a failure message', async ({ page }) => {
    await page.goto('/?auth=failed');

    await expect(page.getByRole('alert')).toContainText('Sign-in failed');
    await expect(page.getByRole('link', { name: 'Sign in with Spotify' })).toHaveAttribute('href', '/api/auth/login');
});

test('cross-origin state change is rejected', async ({ request }) => {
    const res = await request.post('/api/test/login', { data: { name: 'Ana' }, headers: { origin: 'https://evil.example' } });

    expect(res.status()).toBe(403);
    expect(ORIGIN).not.toBe('https://evil.example');
});
