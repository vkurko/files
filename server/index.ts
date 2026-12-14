import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

const config = loadConfig();
const app = createApp(config);

const stopMaintenance = app.startMaintenance();

const server = serve({ fetch: app.fetch, hostname: config.host, port: config.port }, info => {
    console.log(`Files: ${config.filesRoot}`);
    console.log(`Cache: ${config.cacheRoot}`);
    console.log(`Data:  ${config.dataRoot}`);
    console.log(`Listening on http://${info.address}:${info.port}`);
    if (!app.auth.hasUsers()) {
        const setup = app.auth.setupCode;
        console.log('');
        console.log('First start: open this app in a browser to create the administrator.');
        if (setup.mode === 'auto') {
            console.log(`Setup code: ${setup.generated()}`);
            console.log(`(also saved in ${setup.filePath}; deleted once the administrator exists)`);
        } else if (setup.mode === 'custom') {
            console.log('Setup code: the value of SETUP_CODE.');
        } else {
            console.log('SETUP_CODE=off: anyone who can open the app can create the administrator.');
        }
        console.log('');
    }
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
        stopMaintenance();
        server.close(() => process.exit(0));
    });
}
