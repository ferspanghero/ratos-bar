/**
 * Playwright config. Starts wrangler dev (:8787, forced into the TEST stage so the fake Spotify
 * provider and test-only routes are live) and the Vite dev server (:5173) that proxies /api to it.
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tst/e2e',
    timeout: 45_000,
    expect: { timeout: 8_000 },
    // Every spec shares the single room, so specs run one at a time and reset it first.
    workers: 1,
    fullyParallel: false,
    use: {
        baseURL: 'http://127.0.0.1:5173',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
    },
    webServer: [
        {
            command: 'npm run dev:worker:e2e',
            url: 'http://127.0.0.1:8787/api/me',
            // Never reuse a dev worker: it may not be in the TEST stage.
            reuseExistingServer: false,
            timeout: 120_000,
            stdout: 'pipe',
            stderr: 'pipe',
        },
        {
            command: 'npm run dev',
            url: 'http://127.0.0.1:5173',
            reuseExistingServer: false,
            timeout: 60_000,
            stdout: 'pipe',
            stderr: 'pipe',
        },
    ],
    projects: [
        {
            name: 'firefox',
            use: { browserName: 'firefox', viewport: { width: 1280, height: 800 } },
        },
    ],
});
