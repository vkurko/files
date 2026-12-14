import { createApp } from './app.ts';
import { loadConfig } from './config.ts';

export const ADMIN = { username: 'admin', password: 'correct horse' };

export const jsonHeaders = { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin' };

/** An app with an admin already set up, and `request` that sends the admin's session cookie. */
export async function makeApp(vars: Record<string, string>) {
    const app = createApp(loadConfig({ SETUP_CODE: 'off', ...vars }));
    const res = await app.request('/api/setup', {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify(ADMIN),
    });
    if (res.status !== 200) throw new Error(`setup failed: ${res.status} ${await res.text()}`);
    const cookie = res.headers.get('set-cookie')!.split(';')[0];
    const request = (path: string, init: RequestInit = {}) =>
        app.request(path, { ...init, headers: { Cookie: cookie, ...(init.headers as Record<string, string>) } });
    const post = (path: string, json: unknown, headers: Record<string, string> = {}) =>
        request(path, { method: 'POST', headers: { ...jsonHeaders, ...headers }, body: JSON.stringify(json) });
    return { app, request, post, cookie };
}
