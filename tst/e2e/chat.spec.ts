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

    await expect(chatLog(caio.page).locator('li.user')).toHaveText([/Ana: one$/, 'Ana: two', 'Ana: three']);
    // The first line of a group also carries the author's avatar initial, which is hidden from screen readers.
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

test('web links in chat are clickable and nothing else is', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');

    await say(ana.page, 'try https://example.com/rats, or javascript:alert(1) or www.example.org');

    const link = chatLog(bia.page).getByRole('link', { name: 'https://example.com/rats' });
    await expect(link).toHaveAttribute('href', 'https://example.com/rats');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(chatLog(bia.page).getByRole('link')).toHaveCount(1);
});

test('each author has a name color and an avatar on the first line of a group', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await say(ana.page, 'one');
    await say(ana.page, 'two');

    const lines = chatLog(ana.page).locator('li.user');
    await expect(lines).toHaveCount(2);
    await expect(lines.first().locator('.avatar')).toHaveCount(1);
    await expect(lines.nth(1).locator('.avatar')).toHaveCount(0);
    await expect(lines.first().locator('.author')).toHaveAttribute('style', /color/);
});

test('a reply carries the quoted line, and the quote can be cancelled', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');
    await say(ana.page, 'this one slaps');
    await expect(chatLog(bia.page)).toContainText('this one slaps');

    await bia.page.getByRole('button', { name: 'Reply to Ana' }).click();
    await expect(bia.page.getByText('Replying to Ana')).toBeVisible();
    await bia.page.getByRole('button', { name: 'Cancel reply' }).click();
    await expect(bia.page.getByText('Replying to Ana')).toHaveCount(0);

    await bia.page.getByRole('button', { name: 'Reply to Ana' }).click();
    await say(bia.page, 'agreed');

    await expect(bia.page.getByText('Replying to Ana')).toHaveCount(0);
    for (const page of [ana.page, bia.page]) {
        await expect(chatLog(page).locator('blockquote.quote')).toHaveText('Ana this one slaps');
    }
});

test('typing @ offers rats to mention, and the named rat sees the line highlighted', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');

    await ana.page.getByLabel('Message').fill('hey @bi');
    await ana.page.getByRole('button', { name: '@Bia' }).click();
    await expect(ana.page.getByLabel('Message')).toHaveValue('hey @Bia ');
    await ana.page.getByLabel('Message').press('Enter');

    await expect(chatLog(bia.page).locator('li.user.mentioned mark.mention')).toHaveText('@Bia');
    await expect(chatLog(ana.page).locator('mark.mention')).toHaveText('@Bia');
    await expect(chatLog(ana.page).locator('li.user.mentioned')).toHaveCount(0);
});

test('Tab completes the first match once, and a rat mentioning themselves is not highlighted', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    await join(browser, 'Bia');
    const box = ana.page.getByLabel('Message');

    await box.fill('@bi');
    await box.press('Tab');
    await expect(box).toHaveValue('@Bia ');
    await expect(ana.page.getByLabel('Mention a rat')).toHaveCount(0);

    await box.fill('note to @Ana');
    await box.press('Enter');
    await expect(chatLog(ana.page).locator('mark.mention')).toHaveText('@Ana');
    await expect(chatLog(ana.page).locator('li.user.mentioned')).toHaveCount(0);
});

test('new lines do not pull the reader down while reading older ones', async ({ browser }) => {
    const ana = await join(browser, 'Ana');
    const bia = await join(browser, 'Bia');

    for (let i = 0; i < 40; i++) {
        await say(ana.page, `line ${i}`);
    }

    const log = chatLog(bia.page);
    await expect(log.locator('li.user')).toHaveCount(40);
    await log.evaluate((el) => el.scrollTo({ top: 0 }));
    await say(ana.page, 'late line');
    await expect(log.locator('li.user').last()).toContainText('late line');

    expect(await log.evaluate((el) => el.scrollTop)).toBeLessThan(50);
});
