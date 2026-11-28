import { expect, test, type WebSocketRoute } from '@playwright/test';
import { addTrack, chatLog, join, resetRoom, say } from './helpers';

test.beforeEach(async ({ request }) => resetRoom(request));

test('chat reaches everyone; empty and over-long messages are rejected', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');

    await say(ana.page, 'hi');
    await expect(chatLog(bia.page)).toContainText('Ana: hi');

    await say(ana.page, '   ');
    await say(ana.page, 'x'.repeat(501));
    await expect(ana.page.getByRole('alert')).toContainText('1 to 500 characters');
    await expect(chatLog(bia.page).locator('li.user')).toHaveCount(1);
});

test('newcomers see the chat history', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await say(ana.page, 'one');
    await say(ana.page, 'two');
    await say(ana.page, 'three');
    await expect(chatLog(ana.page).locator('li.user')).toHaveCount(3);

    const caio = await join(browser, 'Caio');

    await expect(chatLog(caio.page).locator('li.user')).toHaveText(['Ana: one', 'Ana: two', 'Ana: three']);
});

test('a dropped socket reconnects and resyncs the room', async ({ browser }) => {
    const routes: WebSocketRoute[] = [];
    const bia = await join(browser, 'Bia', async (page) => {
        await page.routeWebSocket(/\/api\/room\/ws$/, (ws) => {
            routes.push(ws);
            ws.connectToServer();
        });
    });
    const ana = await join(browser, 'Ana');
    await expect(bia.page.getByRole('list', { name: 'Rats in the room' })).toContainText('Ana');

    await routes[0]?.close();
    await addTrack(ana.page, 'Rapture');
    await ana.page.getByRole('button', { name: 'Be a DJ' }).click();

    await expect.poll(() => routes.length).toBeGreaterThan(1);
    await expect(bia.page.getByTestId('now-title')).toHaveText('Rapture');
    await expect(bia.page.getByTitle('Room connection: open')).toBeVisible();
    await say(bia.page, 'back');
    await expect(chatLog(ana.page)).toContainText('Bia: back');
});

test('a long chat never makes the page itself scrollable', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    for (let i = 1; i <= 40; i++) await say(ana.page, `line ${i}`);
    await expect(chatLog(ana.page).locator('li.user')).toHaveCount(40);

    const overflow = await ana.page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

    expect(overflow).toBeLessThanOrEqual(0);
});
