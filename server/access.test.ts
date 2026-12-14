import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { FolderTree, Listing, Session, TrashItem, User } from '../shared/types.ts';
import { canChange, canEditAt, canSee, rootNames, rootsOf, simplifyGrants } from './access.ts';
import type { FolderGrant } from '../shared/types.ts';
import { jsonHeaders, makeApp } from './testutil.ts';

const edit = (path: string): FolderGrant => ({ path, canEdit: true });
const view = (path: string): FolderGrant => ({ path, canEdit: false });

test('access: folders and what is inside them, never their parents or neighbours', () => {
    const a = { grants: [edit('Family/2026'), edit('Work')] };
    assert.equal(canSee(a, 'Family/2026'), true);
    assert.equal(canSee(a, 'Family/2026/July/a.jpg'), true);
    assert.equal(canSee(a, 'Family'), false);
    assert.equal(canSee(a, ''), false);
    assert.equal(canSee(a, 'Family/2026-old'), false); // shares a prefix
    assert.equal(canSee(a, 'Workshop'), false);
    assert.equal(canChange(a, 'Work'), false); // a granted folder stays where it was given
    assert.equal(canChange(a, 'Work/x'), true);
    assert.deepEqual(rootsOf(a), ['Family/2026', 'Work']);
    assert.equal(canSee({ grants: null }, 'anything'), true);
});

test('access: the deepest grant decides', () => {
    const a = { grants: [view(''), edit('Family/Kids'), view('Family/Kids/Archive')] };
    assert.equal(rootsOf(a), null);
    assert.equal(canEditAt(a, 'Family'), false);
    assert.equal(canEditAt(a, 'Family/Kids/2026'), true);
    assert.equal(canEditAt(a, 'Family/Kids/Archive/old.jpg'), false);
    assert.equal(canChange(a, 'Family/Kids/2026'), true);
    assert.equal(canChange(a, 'Family/Kids'), false); // its folder is view-only
    assert.equal(canChange(a, 'Family/Kids/Archive'), false);
    // An editable folder holding a view-only one can't be moved or deleted as a whole.
    assert.equal(canChange({ grants: [edit(''), view('A/B')] }, 'A'), false);
});

test('access: grant lists are simplified and get unique names', () => {
    assert.deepEqual(simplifyGrants([edit('Work'), edit('Family/2026'), edit('Work/2026'), edit('Work')]), [edit('Family/2026'), edit('Work')]);
    assert.deepEqual(simplifyGrants([view(''), view('A'), edit('A/B')]), [view(''), edit('A/B')]);
    assert.deepEqual(simplifyGrants([view('A'), edit('A')]), [edit('A')]); // the last wins
    assert.deepEqual([...rootNames(['Family/2026', 'Work/2026', 'Trips']).values()], ['2026 (Family)', '2026 (Work)', 'Trips']);
});

const base = mkdtempSync(join(tmpdir(), 'files-access-'));
// Not after(): with the top-level await below, it would run before the later tests.
process.on('exit', () => rmSync(base, { recursive: true, force: true }));
const filesRoot = join(base, 'files');
for (const [dir, file] of [['Family/2026', 'a.txt'], ['Family/2025', 'b.txt'], ['Work/2026', 'c.txt'], ['Secret', 's.txt']]) {
    mkdirSync(join(filesRoot, dir), { recursive: true });
    writeFileSync(join(filesRoot, dir, file), file);
}
const { app, request: asAdmin, post: adminPost } = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: join(base, 'cache'), DATA_ROOT: join(base, 'data') });

/** Creates a user and returns request helpers with their session. */
async function userWith(username: string, folders: FolderGrant[]) {
    const res = await adminPost('/api/users', { username, password: 'password 123', role: 'user', folders });
    assert.equal(res.status, 200, await res.clone().text());
    const login = await app.request('/api/login', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ username, password: 'password 123' }) });
    const cookie = login.headers.get('set-cookie')!.split(';')[0];
    const get = (path: string) => app.request(path, { headers: { Cookie: cookie } });
    const post = (path: string, json: unknown) => app.request(path, { method: 'POST', headers: { ...jsonHeaders, Cookie: cookie }, body: JSON.stringify(json) });
    return { user: await res.json() as User, get, post };
}

const q = encodeURIComponent;

test('a limited user sees their folders side by side at the top, and nothing else', async () => {
    const kid = await userWith('kid', [edit('Family/2026'), edit('Work/2026')]);
    const session = await (await kid.get('/api/session')).json() as Session;
    assert.deepEqual(session.user?.folders, [edit('Family/2026'), edit('Work/2026')]);

    const top = await (await kid.get('/api/list?path=')).json() as Listing;
    assert.deepEqual(top.entries.map(e => [e.name, e.path]), [['2026 (Family)', 'Family/2026'], ['2026 (Work)', 'Work/2026']]);
    const tree = await (await kid.get('/api/tree?path=')).json() as FolderTree;
    assert.deepEqual(tree.folders.map(f => f.path), ['Family/2026', 'Work/2026']);

    assert.equal((await kid.get(`/api/list?path=${q('Family/2026')}`)).status, 200);
    assert.equal((await kid.get(`/api/file?path=${q('Family/2026/a.txt')}`)).status, 200);
    for (const path of ['Family', 'Family/2025', 'Secret']) assert.equal((await kid.get(`/api/list?path=${q(path)}`)).status, 404, path);
    for (const path of ['Secret/s.txt', 'Family/2025/b.txt']) {
        assert.equal((await kid.get(`/api/file?path=${q(path)}`)).status, 404, path);
        assert.equal((await kid.get(`/api/thumb?path=${q(path)}`)).status, 404, path);
        assert.equal((await kid.get(`/api/details?path=${q(path)}`)).status, 404, path);
    }
    assert.equal((await kid.get(`/api/details?path=${q('Family')}`)).status, 404);
    assert.equal((await kid.get(`/api/file?path=${q('Family/2026/../2025/b.txt')}`)).status, 404);
});

test('a limited user changes things inside their folders, but not the folders themselves', async () => {
    const kid = await userWith('kid2', [edit('Family/2026'), edit('Work/2026')]);
    assert.equal((await kid.post('/api/rename', { path: 'Family/2026', name: 'x' })).status, 403);
    assert.equal((await kid.post('/api/delete', { paths: ['Work/2026'] })).status, 403);
    assert.equal((await kid.post('/api/move', { paths: ['Work/2026'], dest: 'Family/2026' })).status, 403);
    assert.notEqual((await kid.post('/api/mkdir', { path: '', name: 'top' })).status, 200);
    assert.equal((await kid.post('/api/mkdir', { path: 'Family', name: 'top' })).status, 404);

    assert.equal((await kid.post('/api/mkdir', { path: 'Family/2026', name: 'New' })).status, 200);
    writeFileSync(join(filesRoot, 'Family/2026/move-me.txt'), 'm');
    assert.equal((await kid.post('/api/move', { paths: ['Family/2026/move-me.txt'], dest: 'Secret' })).status, 404);
    assert.equal((await kid.post('/api/move', { paths: ['Family/2026/move-me.txt'], dest: 'Work/2026' })).status, 200);
    assert.equal((await kid.post('/api/copy', { paths: ['Secret/s.txt'], dest: 'Work/2026' })).status, 404);
    // A granted folder can be copied, just not moved.
    assert.equal((await kid.post('/api/copy', { paths: ['Work/2026'], dest: 'Family/2026/New' })).status, 200);
});

test('the trash shows each user only what was deleted from their folders', async () => {
    const kid = await userWith('kid3', [edit('Family/2026')]);
    writeFileSync(join(filesRoot, 'Family/2026/mine.txt'), 'm');
    writeFileSync(join(filesRoot, 'Secret/theirs.txt'), 't');
    assert.equal((await kid.post('/api/delete', { paths: ['Family/2026/mine.txt'] })).status, 200);
    assert.equal((await adminPost('/api/delete', { paths: ['Secret/theirs.txt'] })).status, 200);

    const mine = await (await kid.get('/api/trash')).json() as TrashItem[];
    assert.deepEqual(mine.map(i => i.name), ['mine.txt']);
    const all = await (await asAdmin('/api/trash')).json() as TrashItem[];
    const theirs = all.find(i => i.name === 'theirs.txt')!;
    assert.equal((await kid.get(`/api/trash/file?id=${theirs.id}`)).status, 404);
    assert.equal((await kid.get(`/api/trash/details?id=${theirs.id}`)).status, 404);
    assert.equal((await kid.post('/api/trash/restore', { ids: [theirs.id], onConflict: 'ask' })).status, 404);
    assert.equal((await kid.post('/api/trash/purge', { ids: [theirs.id] })).status, 404);

    assert.equal((await kid.post('/api/trash/purge', { all: true })).status, 200);
    const left = await (await asAdmin('/api/trash')).json() as TrashItem[];
    assert.ok(left.some(i => i.name === 'theirs.txt'));
    assert.ok(!left.some(i => i.name === 'mine.txt'));
});

test('a view-only user can look but not change anything', async () => {
    const viewer = await userWith('viewer', [view('Family')]);
    assert.equal((await viewer.get(`/api/list?path=${q('Family/2025')}`)).status, 200);
    assert.equal((await viewer.post('/api/mkdir', { path: 'Family', name: 'x' })).status, 403);
    assert.equal((await viewer.post('/api/rename', { path: 'Family/2025/b.txt', name: 'c.txt' })).status, 403);
    assert.equal((await viewer.post('/api/delete', { paths: ['Family/2025/b.txt'] })).status, 403);
    assert.equal((await viewer.post('/api/copy', { paths: ['Family/2025/b.txt'], dest: 'Family' })).status, 403);
    // Emptying the trash removes only what they may change: here, nothing.
    assert.deepEqual(await (await viewer.post('/api/trash/purge', { all: true })).json(), { purged: 0 });
});

test('a user without folders sees an empty top level; admins choose only existing folders', async () => {
    const nobody = await userWith('nobody', []);
    assert.deepEqual((await (await nobody.get('/api/list?path=')).json() as Listing).entries, []);
    assert.equal((await nobody.get(`/api/list?path=${q('Family')}`)).status, 404);

    assert.equal((await adminPost('/api/users', { username: 'x', password: 'password 123', role: 'user', folders: [edit('Nope')] })).status, 400);
    assert.equal((await adminPost('/api/users', { username: 'x', password: 'password 123', role: 'user', folders: [edit('../outside')] })).status, 403);

    const res = await asAdmin(`/api/users/${nobody.user.id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ folders: [view('Secret')] }) });
    const updated = await res.json() as User;
    assert.deepEqual(updated.folders, [view('Secret')]);
    assert.equal((await nobody.get(`/api/file?path=${q('Secret/s.txt')}`)).status, 200);

    // A granted folder removed outside the app is reported to the admin.
    mkdirSync(join(filesRoot, 'Gone'));
    await asAdmin(`/api/users/${nobody.user.id}`, { method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ folders: [edit('Gone'), edit('Secret')] }) });
    rmSync(join(filesRoot, 'Gone'), { recursive: true });
    const users = await (await asAdmin('/api/users')).json() as User[];
    assert.deepEqual(users.find(u => u.id === nobody.user.id)?.missingFolders, ['Gone']);
    assert.deepEqual((await (await nobody.get('/api/list?path=')).json() as Listing).entries.map(e => e.path), ['Secret']);
});

test('mixed rights: view everything, change one folder', async () => {
    mkdirSync(join(filesRoot, 'Family/Kids'), { recursive: true });
    writeFileSync(join(filesRoot, 'Family/Kids/k.txt'), 'k');
    const mixed = await userWith('mixed', [view(''), edit('Family/Kids')]);
    assert.equal((await mixed.get(`/api/file?path=${q('Secret/s.txt')}`)).status, 200);
    assert.equal((await mixed.post('/api/mkdir', { path: 'Family/Kids', name: 'Made' })).status, 200);
    assert.equal((await mixed.post('/api/mkdir', { path: 'Family', name: 'No' })).status, 403);
    assert.equal((await mixed.post('/api/rename', { path: 'Family/2025/b.txt', name: 'x.txt' })).status, 403);
    // Copy from anywhere visible into the editable folder; never move out of a view-only one.
    assert.equal((await mixed.post('/api/copy', { paths: ['Family/2025/b.txt'], dest: 'Family/Kids' })).status, 200);
    assert.equal((await mixed.post('/api/move', { paths: ['Secret/s.txt'], dest: 'Family/Kids' })).status, 403);
    assert.equal((await mixed.post('/api/move', { paths: ['Family/Kids/k.txt'], dest: 'Family' })).status, 403);
    assert.equal((await mixed.post('/api/delete', { paths: ['Family/Kids'] })).status, 403);
    assert.equal((await mixed.post('/api/delete', { paths: ['Family/Kids/k.txt'] })).status, 200);

    // In the trash: restoring needs rights where the item came from.
    writeFileSync(join(filesRoot, 'Family/2025/admin.txt'), 'a');
    assert.equal((await adminPost('/api/delete', { paths: ['Family/2025/admin.txt'] })).status, 200);
    const items = await (await mixed.get('/api/trash')).json() as TrashItem[];
    const theirs = items.find(i => i.name === 'admin.txt')!;
    const mine = items.find(i => i.name === 'k.txt')!;
    assert.equal((await mixed.post('/api/trash/restore', { ids: [theirs.id], onConflict: 'ask' })).status, 403);
    assert.equal((await mixed.post('/api/trash/purge', { all: true })).status, 200);
    const left = await (await asAdmin('/api/trash')).json() as TrashItem[];
    assert.ok(left.some(i => i.id === theirs.id));
    assert.ok(!left.some(i => i.id === mine.id));
});
