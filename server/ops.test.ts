import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { CacheStats, CleanupResult, TransferResponse } from '../shared/types.ts';
import { loadConfig } from './config.ts';
import { makeApp } from './testutil.ts';

// File operations against a scratch folder, rebuilt before every test.
const base = mkdtempSync(join(tmpdir(), 'files-ops-'));
const filesRoot = join(base, 'files');
const cacheRoot = join(base, 'cache');
// The database lives outside `base`, which is wiped before every test.
const dataBase = mkdtempSync(join(tmpdir(), 'files-ops-data-'));
const rw = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: cacheRoot, DATA_ROOT: join(dataBase, 'rw') });
const ro = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: cacheRoot, DATA_ROOT: join(dataBase, 'ro'), READ_ONLY: 'true' });

const f = (...p: string[]) => join(filesRoot, ...p);
const put = (rel: string, content = rel) => {
    mkdirSync(join(filesRoot, rel, '..'), { recursive: true });
    writeFileSync(f(rel), content);
};

function post(path: string, json: unknown, headers: Record<string, string> = {}, target = rw) {
    return target.post(path, json, headers);
}

beforeEach(() => {
    rmSync(base, { recursive: true, force: true });
    put('a/photo.jpg', 'A');
    put('a/sub/deep.jpg', 'D');
    put('b/photo.jpg', 'B');
    put('b/other.jpg', 'O');
    mkdirSync(cacheRoot, { recursive: true });
});

after(() => {
    rmSync(base, { recursive: true, force: true });
    rmSync(dataBase, { recursive: true, force: true });
});

test('mkdir and rename, with validation', async () => {
    assert.equal((await post('/api/mkdir', { path: 'a', name: 'Новая папка' })).status, 200);
    assert.ok(existsSync(f('a', 'Новая папка')));
    assert.equal((await post('/api/mkdir', { path: 'a', name: 'Новая папка' })).status, 409);
    for (const name of ['', '..', 'x/y', '.hidden', '@eaDir']) {
        assert.equal((await post('/api/mkdir', { path: 'a', name })).status, 400, name);
    }

    const res = await post('/api/rename', { path: 'a/photo.jpg', name: 'renamed.jpg' });
    assert.deepEqual(await res.json(), { path: 'a/renamed.jpg' });
    assert.equal(readFileSync(f('a', 'renamed.jpg'), 'utf8'), 'A');
    assert.equal((await post('/api/rename', { path: 'a/renamed.jpg', name: 'sub' })).status, 409);
    assert.equal((await post('/api/rename', { path: '', name: 'x' })).status, 400); // root
});

test('move asks on conflict and changes nothing until told', async () => {
    let res = await post('/api/move', { paths: ['a/photo.jpg', 'a/sub'], dest: 'b' });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { conflicts: ['photo.jpg'] });
    assert.ok(existsSync(f('a', 'photo.jpg')) && existsSync(f('a', 'sub')));

    res = await post('/api/move', { paths: ['a/photo.jpg', 'a/sub'], dest: 'b', onConflict: 'skip' });
    const body = await res.json() as TransferResponse;
    assert.ok('results' in body);
    assert.deepEqual(body.results.map(r => r.status), ['skipped', 'done']);
    assert.equal(readFileSync(f('b', 'photo.jpg'), 'utf8'), 'B'); // untouched
    assert.equal(readFileSync(f('b', 'sub', 'deep.jpg'), 'utf8'), 'D');
    assert.ok(!existsSync(f('a', 'sub')));
});

test('keep both renames to "name (1).ext"', async () => {
    const res = await post('/api/move', { paths: ['a/photo.jpg'], dest: 'b', onConflict: 'rename' });
    const body = await res.json() as TransferResponse;
    assert.ok('results' in body);
    assert.equal(body.results[0].to, 'b/photo (1).jpg');
    assert.equal(readFileSync(f('b', 'photo (1).jpg'), 'utf8'), 'A');
    assert.equal(readFileSync(f('b', 'photo.jpg'), 'utf8'), 'B');
});

test('copy folders recursively; copy into the same folder makes a copy', async () => {
    let res = await post('/api/copy', { paths: ['a'], dest: 'b' });
    assert.equal(res.status, 200);
    assert.equal(readFileSync(f('b', 'a', 'sub', 'deep.jpg'), 'utf8'), 'D');
    assert.ok(existsSync(f('a', 'photo.jpg'))); // source kept

    res = await post('/api/copy', { paths: ['b/other.jpg'], dest: 'b' });
    assert.equal(res.status, 409);
    res = await post('/api/copy', { paths: ['b/other.jpg'], dest: 'b', onConflict: 'rename' });
    assert.ok(existsSync(f('b', 'other (1).jpg')));
});

test('refuses moving a folder into itself, escaping the root, and duplicates', async () => {
    assert.equal((await post('/api/move', { paths: ['a'], dest: 'a/sub' })).status, 400);
    assert.equal((await post('/api/copy', { paths: ['a'], dest: 'a' })).status, 400);
    assert.equal((await post('/api/move', { paths: ['../cache'], dest: 'b' })).status, 403);
    assert.equal((await post('/api/move', { paths: ['a/photo.jpg'], dest: '..' })).status, 403);
    assert.equal((await post('/api/move', { paths: ['a/photo.jpg', 'b/photo.jpg'], dest: 'a/sub' })).status, 400);
    assert.equal((await post('/api/move', { paths: ['nope.jpg'], dest: 'b' })).status, 404);
    // Moving into the folder it is already in is a no-op.
    const res = await post('/api/move', { paths: ['a/photo.jpg'], dest: 'a' });
    assert.equal(res.status, 200);
    assert.ok(existsSync(f('a', 'photo.jpg')));
});

test('moving keeps cached thumbnails with the file', async () => {
    const thumb = join(cacheRoot, 'thumb', 'a', 'photo.jpg.webp');
    mkdirSync(join(thumb, '..'), { recursive: true });
    writeFileSync(thumb, 'thumb');
    await post('/api/move', { paths: ['a/photo.jpg'], dest: 'a/sub' });
    assert.ok(!existsSync(thumb));
    assert.equal(readFileSync(join(cacheRoot, 'thumb', 'a', 'sub', 'photo.jpg.webp'), 'utf8'), 'thumb');
});

test('refuses cross-site requests, non-JSON bodies and writes in read-only mode', async () => {
    assert.equal((await post('/api/mkdir', { path: '', name: 'x' }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await post('/api/mkdir', { path: '', name: 'x' }, { 'Sec-Fetch-Site': 'same-site' })).status, 403);
    assert.equal((await post('/api/mkdir', { path: '', name: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
    assert.equal((await post('/api/mkdir', { path: '', name: 'x' }, {}, ro)).status, 403);
    assert.ok(!existsSync(f('x')));
});

test('cache cleanup removes only what is no longer needed', async () => {
    const cached = (rel: string, mtimeOf?: string) => {
        const path = join(cacheRoot, rel);
        mkdirSync(join(path, '..'), { recursive: true });
        writeFileSync(path, 'xx');
        if (mtimeOf) utimesSync(path, new Date(), statSync(f(mtimeOf)).mtime);
        return path;
    };
    const keep = cached('thumb/a/photo.jpg.webp', 'a/photo.jpg');
    const orphan = cached('thumb/gone/x.jpg.webp');
    const stale = cached('preview/b/photo.jpg.webp');
    utimesSync(stale, new Date(), new Date(2001, 0, 1)); // the source has changed since
    const oldLayout = cached('a/photo.jpg/224.webp');
    const oldTemp = cached('thumb/b/other.jpg.webp.0123456789ab.tmp.webp');
    utimesSync(oldTemp, new Date(0), new Date(0));
    const freshTemp = cached('thumb/b/x.jpg.webp.abcdefabcdef.tmp.webp');

    const stats = await (await rw.request('/api/cache')).json() as CacheStats;
    assert.deepEqual(stats.thumb, { files: 4, bytes: 8 });
    assert.deepEqual(stats.other, { files: 1, bytes: 2 });

    const res = await post('/api/cache/cleanup', { mode: 'unused' });
    assert.deepEqual(await res.json() as CleanupResult, { files: 4, bytes: 8 });
    assert.ok(existsSync(keep) && existsSync(freshTemp));
    for (const p of [orphan, stale, oldLayout, oldTemp]) assert.ok(!existsSync(p), p);
    assert.ok(!existsSync(join(cacheRoot, 'thumb', 'gone')), 'empty folders pruned');
    assert.ok(!existsSync(join(cacheRoot, 'a')));

    await post('/api/cache/cleanup', { mode: 'all' });
    assert.ok(!existsSync(keep));
    assert.ok(existsSync(filesRoot) && existsSync(f('a', 'photo.jpg')), 'files untouched');
});

test('config refuses a cache folder that overlaps the files', () => {
    const d = { DATA_ROOT: '/srv/app-data', SETUP_CODE: 'off' };
    assert.throws(() => loadConfig({ ...d, FILES_ROOT: '/data', CACHE_ROOT: '/data/cache' }));
    assert.throws(() => loadConfig({ ...d, FILES_ROOT: '/data/photos', CACHE_ROOT: '/data' }));
    assert.throws(() => loadConfig({ ...d, FILES_ROOT: '/data', CACHE_ROOT: '/data' }));
    assert.throws(() => loadConfig({ ...d, FILES_ROOT: '/data', CACHE_ROOT: '/' }));
    assert.doesNotThrow(() => loadConfig({ ...d, FILES_ROOT: '/data/photos', CACHE_ROOT: '/data/photos-cache' }));
});
