import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
    // The API server reads the same .env; in development Vite proxies /api to it.
    const env = loadEnv(mode, process.cwd(), '');
    return {
        root: 'web',
        plugins: [react(), tailwindcss()],
        build: {
            outDir: '../dist/web',
            emptyOutDir: true,
        },
        server: {
            // Reachable from other devices on the home network (open http://<this machine's IP>:5173 on a phone).
            host: true,
            proxy: {
                '/api': `http://localhost:${env.PORT || 3000}`,
            },
        },
    };
});
