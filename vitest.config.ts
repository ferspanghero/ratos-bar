import { defineConfig } from 'vitest/config';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
    resolve: {
        alias: {
            '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
            '@api': fileURLToPath(new URL('./api', import.meta.url)),
        },
    },
    test: {
        include: ['tst/shared/**/*.test.ts', 'tst/api/**/*.test.ts', 'tst/src/**/*.test.ts'],
        environment: 'node',
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json', 'html'],
            // UI rendering (src/) is E2E-tested by Playwright; pure logic lives in shared/ and api/.
            include: ['shared/**/*.ts', 'api/**/*.ts'],
            exclude: [
                '**/*.d.ts',
                // Worker entry glue: wires bindings into the unit-tested app and RoomDO.
                'tst/**',
                'api/index.ts',
                // Durable Object runtime adapter (WebSocketPair, 101 responses); logic is in room-core.ts.
                'api/room/room-do.ts',
                // Logging is excluded per the logging conventions.
                'api/log.ts',
            ],
            thresholds: {
                lines: 90,
                branches: 90,
            },
        },
    },
});
