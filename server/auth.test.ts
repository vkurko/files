import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import type { Session, User } from '../shared/types.ts';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { SETUP_CODE_FILE } from './setupcode.ts';
import { ADMIN, jsonHeaders, makeApp } from './testutil.ts';

const base = mkdtempSync(join(tmpdir(), 'files-auth-'));
let n = 0;
/** A fresh app with its own files, cache and database. */
function fresh() {
    const dir = join(base, String(n++));
    mkdirSync(join(dir, 'files'), { recursive: true });
    writeFileSync(join(dir, 'files', 'a.txt'), 'A');
    return { dir, vars: { FILES_ROOT: join(dir, 'files'), CACHE_ROOT: join(dir, 'cache'), DATA_ROOT: join(dir, 'data'), SETUP_CODE: 'off' } };
}
after(() => rmSync(base, { recursive: true, force: true }));

const post = (app: { request: (p: string, i?: RequestInit) => Response | Promise<Response> }, path: string, json: unknown, cookie?: string) =>
    app.request(path, { method: 'POST', headers: { ...jsonHeaders, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(json) });
const cookieOf = (res: Response) => res.headers.get('set-cookie')!.split(';')[0];

test('before setup: nothing but the session state is reachable', async () => {
    const app = createApp(loadConfig(fresh().vars));
    assert.deepEqual(await (await app.request('/api/session')).json(), { user: null, setupRequired: true, setupCode: 'off' } satisfies Session);
    for (const path of ['/api/list?path=', '/api/file?path=a.txt', '/api/thumb?path=a.txt', '/api/trash', '/api/info']) {
        assert.equal((await app.request(path)).status, 401, path);
    }
    assert.equal((await post(app, '/api/login', ADMIN)).status, 401);
});

test('setup creates exactly one admin, and only once', async () => {
    const app = createApp(loadConfig(fresh().vars));
    assert.equal((await post(app, '/api/setup', { username: 'a', password: 'short' })).status, 400);

    // Simultaneous requests: one wins, the rest are refused.
    const results = await Promise.all(['one', 'two', 'three'].map(username =>
        post(app, '/api/setup', { username, password: 'long enough pw' })));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 403, 403]);

    const res = await post(app, '/api/setup', { username: 'late', password: 'long enough pw' });
    assert.equal(res.status, 403);
    assert.equal(app.auth.hasUsers(), true);
});

test('SETUP_CODE must be auto, off or a code of at least 8 characters', () => {
    const { vars } = fresh();
    assert.throws(() => loadConfig({ ...vars, SETUP_CODE: undefined as unknown as string }), /SETUP_CODE is required/);
    assert.throws(() => loadConfig({ ...vars, SETUP_CODE: 'short' }), /at least 8/);
    assert.equal(loadConfig({ ...vars, SETUP_CODE: 'OFF' }).setupCode.mode, 'off');
    assert.equal(loadConfig({ ...vars, SETUP_CODE: ' Auto ' }).setupCode.mode, 'auto');
    assert.deepEqual(loadConfig({ ...vars, SETUP_CODE: ' my secret code ' }).setupCode, { mode: 'custom', code: 'my secret code' });
});

test('SETUP_CODE=auto: generated code in the data folder, kept across restarts, deleted after setup', async () => {
    const { dir, vars } = fresh();
    const auto = { ...vars, SETUP_CODE: 'auto' };
    const app = createApp(loadConfig(auto));
    const file = join(dir, 'data', SETUP_CODE_FILE);
    const code = readFileSync(file, 'utf8').trim();
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    assert.equal(createApp(loadConfig(auto)).auth.setupCode.generated(), code, 'a restart keeps the code');
    assert.equal(((await (await app.request('/api/session')).json()) as Session).setupCode, 'auto');

    const admin = { username: 'boss', password: 'long enough pw' };
    assert.equal((await post(app, '/api/setup', admin)).status, 403);
    assert.equal((await post(app, '/api/setup', { ...admin, code: 'AAAA-BBBB-CCCC' })).status, 403);
    assert.equal(app.auth.hasUsers(), false);
    // Case, spaces and dashes don't matter.
    const typed = code.toLowerCase().replaceAll('-', ' ');
    assert.equal((await post(app, '/api/setup', { ...admin, code: typed })).status, 200);
    assert.equal(existsSync(file), false);
    assert.equal(((await (await app.request('/api/session')).json()) as Session).setupCode, undefined);
});

test('SETUP_CODE=<code>: only that code creates the administrator; guessing is slowed down', async () => {
    const app = createApp(loadConfig({ ...fresh().vars, SETUP_CODE: 'Our Home 2026' }));
    const admin = { username: 'boss', password: 'long enough pw' };
    assert.equal(((await (await app.request('/api/session')).json()) as Session).setupCode, 'custom');
    assert.equal((await post(app, '/api/setup', { ...admin, code: 'our home 2026' })).status, 403, 'case matters');
    for (let i = 0; i < 4; i++) await post(app, '/api/setup', { ...admin, code: `guess ${i}` });
    assert.equal((await post(app, '/api/setup', { ...admin, code: 'Our Home 2026' })).status, 429, 'even the right code waits');
    assert.equal(app.auth.hasUsers(), false);
});

test('login, session cookie, logout', async () => {
    const { app } = await makeApp(fresh().vars);
    assert.equal((await post(app, '/api/login', { ...ADMIN, password: 'nope nope' })).status, 401);
    const res = await post(app, '/api/login', { username: 'ADMIN', password: ADMIN.password }); // case-insensitive name
    assert.equal(res.status, 200);
    const setCookie = res.headers.get('set-cookie')!;
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const cookie = cookieOf(res);

    const session = await (await app.request('/api/session', { headers: { Cookie: cookie } })).json() as Session;
    assert.equal(session.user?.username, 'admin');
    assert.equal((await app.request('/api/list?path=', { headers: { Cookie: cookie } })).status, 200);

    assert.equal((await post(app, '/api/logout', {}, cookie)).status, 200);
    assert.equal((await app.request('/api/list?path=', { headers: { Cookie: cookie } })).status, 401);
});

test('repeated wrong passwords are slowed down', async () => {
    const { app } = await makeApp(fresh().vars);
    const statuses = [];
    for (let i = 0; i < 7; i++) statuses.push((await post(app, '/api/login', { ...ADMIN, password: `wrong ${i}` })).status);
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429, 429]);
    // Even the right password is refused while locked out.
    assert.equal((await post(app, '/api/login', ADMIN)).status, 429);
});

test('changing the password needs the current one and signs out other sessions', async () => {
    const { app, post: authed } = await makeApp(fresh().vars);
    const other = cookieOf(await post(app, '/api/login', ADMIN));
    assert.equal((await authed('/api/password', { current: 'wrong pass', password: 'new password 1' })).status, 403);
    assert.equal((await authed('/api/password', { current: ADMIN.password, password: 'new password 1' })).status, 200);
    assert.equal((await app.request('/api/info', { headers: { Cookie: other } })).status, 401);
    assert.equal((await post(app, '/api/login', { ...ADMIN, password: 'new password 1' })).status, 200);
});

test('users: admin manages them, a user cannot administrate, at least one admin remains', async () => {
    const { app, post: authed, request } = await makeApp(fresh().vars);
    const created = await (await authed('/api/users', { username: 'Мама', password: 'mama password', role: 'user' })).json() as User;
    assert.equal(created.role, 'user');
    assert.equal((await authed('/api/users', { username: 'мама', password: 'other password', role: 'user' })).status, 409);
    assert.equal((await authed('/api/users', { username: 'bad name!', password: 'whatever pw', role: 'user' })).status, 400);

    const userCookie = cookieOf(await post(app, '/api/login', { username: 'Мама', password: 'mama password' }));
    const asUser = (path: string, init: RequestInit = {}) =>
        app.request(path, { ...init, headers: { ...jsonHeaders, Cookie: userCookie, ...(init.headers as object) } });
    assert.equal((await asUser('/api/list?path=')).status, 200);
    assert.equal((await asUser('/api/users')).status, 403);
    assert.equal((await asUser('/api/cache')).status, 403);
    assert.equal((await asUser('/api/settings', { method: 'PUT', body: JSON.stringify({ trashRetentionDays: 1 }) })).status, 403);

    const users = await (await request('/api/users')).json() as User[];
    const admin = users.find(u => u.role === 'admin')!;
    // Your own password: only through /api/password, which asks for the current one.
    const own = await request(`/api/users/${admin.id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ password: 'no current needed' }) });
    assert.equal(own.status, 403);
    assert.equal((await request(`/api/users/${admin.id}`, { method: 'DELETE', headers: jsonHeaders })).status, 400); // self
    const demote = await request(`/api/users/${admin.id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ role: 'user' }) });
    assert.equal(demote.status, 400); // last admin

    // Resetting a user's password signs them out.
    await request(`/api/users/${created.id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ password: 'reset password' }) });
    assert.equal((await asUser('/api/list?path=')).status, 401);
    assert.equal((await request(`/api/users/${created.id}`, { method: 'DELETE', headers: jsonHeaders })).status, 200);
});

test('a restarted app keeps users and needs no setup', async () => {
    const { vars } = fresh();
    await makeApp(vars);
    const again = createApp(loadConfig(vars));
    assert.equal((await post(again, '/api/setup', { username: 'x', password: 'long enough pw' })).status, 403);
    assert.equal((await post(again, '/api/login', ADMIN)).status, 200);
});
