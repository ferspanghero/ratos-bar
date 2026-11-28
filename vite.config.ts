import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url)),
            '@shared': fileURLToPath(new URL('./shared', import.meta.url)),
        },
    },
    server: {
        // Spotify rejects `localhost` redirect URIs; loopback IP literals are allowed over plain HTTP.
        host: '127.0.0.1',
        port: 5173,
        strictPort: true,
        proxy: {
            '/api': {
                target: 'http://127.0.0.1:8787',
                ws: true,
            },
        },
    },
    build: {
        outDir: 'dist',
        // No sourcemaps: everything in dist/ is served publicly.
        sourcemap: false,
    },
});
