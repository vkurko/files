import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import type { Listing, TrashItem } from '../shared/types.ts';
import { makeApp } from './testutil.ts';

const base = mkdtempSync(join(tmpdir(), 'files-trash-'));
const filesRoot = join(base, 'files');
const cacheRoot = join(base, 'cache');
const f = (...p: string[]) => join(filesRoot, ...p);
const { request, post, app } = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: cacheRoot, DATA_ROOT: join(base, 'data'), SHOW_DOTFILES: 'true' });

const put = (rel: string, content = rel) => {
    mkdirSync(join(filesRoot, rel, '..'), { recursive: true });
    writeFileSync(f(rel), content);
};
const trashList = async () => (await (await request('/api/trash')).json()) as TrashItem[];
const names = async (path = '') => ((await (await request(`/api/list?path=${encodeURIComponent(path)}`)).json()) as Listing).entries.map(e => e.name).sort();

beforeEach(async () => {
    await post('/api/trash/purge', { all: true });
    rmSync(filesRoot, { recursive: true, force: true });
    rmSync(cacheRoot, { recursive: true, force: true });
    put('a/photo.jpg', 'A');
    put('a/sub/deep.jpg', 'D');
    put('b.txt', 'B');
});
after(() => rmSync(base, { recursive: true, force: true }));

test('delete moves to the trash, which is never listed or reachable directly', async () => {
    const res = await post('/api/delete', { paths: ['a/photo.jpg', 'a/sub', 'a/sub/deep.jpg'] });
    assert.equal(res.status, 200);
    assert.deepEqual(await names('a'), []);
    assert.deepEqual(await names(), ['a', 'b.txt']); // .trash hidden even with SHOW_DOTFILES

    const items = await trashList();
    assert.deepEqual(items.map(i => [i.originalPath, i.kind, i.deletedBy]).sort(), [
        ['a/photo.jpg', 'image', 'admin'],
        ['a/sub', 'dir', 'admin'], // the file inside was covered by deleting its folder
    ]);
    assert.ok(items.every(i => i.expiresAt! - i.deletedAt === 30 * 86_400_000));

    assert.equal((await request('/api/list?path=.trash')).status, 404);
    assert.equal((await request(`/api/file?path=${encodeURIComponent(`.trash/${items[0].id}/photo.jpg`)}`)).status, 404);
    assert.equal((await post('/api/move', { paths: ['b.txt'], dest: '.trash' })).status, 404);
    assert.equal((await post('/api/delete', { paths: ['.trash'] })).status, 404);
});

test('restore puts items back, recreating missing folders', async () => {
    await post('/api/delete', { paths: ['a/sub/deep.jpg'] });
    rmSync(f('a'), { recursive: true });
    const [item] = await trashList();
    const res = await post('/api/trash/restore', { ids: [item.id] });
    assert.equal(res.status, 200);
    assert.equal(readFileSync(f('a', 'sub', 'deep.jpg'), 'utf8'), 'D');
    assert.deepEqual(await trashList(), []);
    assert.ok(!existsSync(join(filesRoot, '.trash', String(item.id))));
});

test('ids are never reused, so cached thumbnails cannot show another item', async () => {
    await post('/api/delete', { paths: ['b.txt'] });
    const [first] = await trashList();
    await post('/api/trash/restore', { ids: [first.id] });
    await post('/api/delete', { paths: ['b.txt'] });
    const [second] = await trashList();
    assert.ok(second.id > first.id);
});

test('restore asks when the name is taken again', async () => {
    await post('/api/delete', { paths: ['b.txt'] });
    put('b.txt', 'new');
    const [item] = await trashList();
    let res = await post('/api/trash/restore', { ids: [item.id] });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { conflicts: ['b.txt'] });
    res = await post('/api/trash/restore', { ids: [item.id], onConflict: 'rename' });
    assert.deepEqual(await res.json(), { restored: ['b (1).txt'] });
    assert.equal(readFileSync(f('b.txt'), 'utf8'), 'new');
    assert.equal(readFileSync(f('b (1).txt'), 'utf8'), 'B');
});

test('purge deletes for good; expired items go by themselves', async () => {
    await post('/api/delete', { paths: ['b.txt', 'a'] });
    const items = await trashList();
    const b = items.find(i => i.name === 'b.txt')!;
    assert.equal((await post('/api/trash/purge', { ids: [b.id] })).status, 200);
    assert.ok(!existsSync(join(filesRoot, '.trash', String(b.id))));

    // Make the remaining item look 31 days old.
    app.db.prepare('UPDATE trash SET deleted_at = ?').run(Date.now() - 31 * 86_400_000);
    assert.equal(await app.trash.purgeExpired(), 1);
    assert.deepEqual(await trashList(), []);

    // 0 = keep forever.
    await request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashRetentionDays: 0 }) });
    put('c.txt');
    await post('/api/delete', { paths: ['c.txt'] });
    app.db.prepare('UPDATE trash SET deleted_at = 0').run();
    assert.equal(await app.trash.purgeExpired(), 0);
    assert.equal((await trashList())[0].expiresAt, null);
    await request('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashRetentionDays: 30 }) });
});

test('thumbnails follow items into the trash and back', async () => {
    execFileSync('vips', ['gaussnoise', f('pic.jpg'), '400', '300']);
    assert.equal((await request('/api/thumb?path=pic.jpg')).status, 200);
    await post('/api/delete', { paths: ['pic.jpg'] });
    const [item] = await trashList();
    assert.ok(existsSync(join(cacheRoot, 'thumb', '.trash', String(item.id), 'pic.jpg.webp')));
    assert.equal((await request(`/api/trash/thumb?id=${item.id}`)).status, 200);

    // Cleaning the cache keeps thumbnails of trashed files.
    await post('/api/cache/cleanup', { mode: 'unused' });
    assert.ok(existsSync(join(cacheRoot, 'thumb', '.trash', String(item.id), 'pic.jpg.webp')));

    // Viewable and downloadable while in the trash, with byte ranges (video seeking).
    const file = await request(`/api/trash/file?id=${item.id}`, { headers: { Range: 'bytes=0-9' } });
    assert.equal(file.status, 206);
    const download = await request(`/api/trash/file?id=${item.id}&download`);
    assert.match(download.headers.get('content-disposition')!, /^attachment/);
    assert.equal((await request(`/api/trash/preview?id=${item.id}`)).status, 200);
    assert.equal((await request('/api/trash/file?id=999999')).status, 404);

    await post('/api/trash/restore', { ids: [item.id] });
    assert.ok(existsSync(join(cacheRoot, 'thumb', 'pic.jpg.webp')));
});

test('very long names still get a thumbnail, and keep it through cleanup', async () => {
    // 240 bytes: a valid name, but name + ".webp" + temp suffix would exceed the 255-byte limit.
    let name = '';
    while (Buffer.byteLength(name + 'я.jpg') <= 240) name += 'я';
    name += '.jpg';
    assert.ok(Buffer.byteLength(name) > 230 && Buffer.byteLength(name) <= 255);
    execFileSync('vips', ['gaussnoise', f(name), '300', '200']);
    assert.equal((await request(`/api/thumb?path=${encodeURIComponent(name)}`)).status, 200);
    await post('/api/cache/cleanup', { mode: 'unused' });
    const before = Date.now();
    assert.equal((await request(`/api/thumb?path=${encodeURIComponent(name)}`)).status, 200);
    assert.ok(Date.now() - before < 50, 'served from cache, not regenerated');
});

test('after a database reset, leftovers in .trash are listed again and ids do not collide', async () => {
    // As if the database had been reset: folders 1 and 7 exist, the index knows nothing about them.
    mkdirSync(join(filesRoot, '.trash', '1'), { recursive: true });
    writeFileSync(join(filesRoot, '.trash', '1', 'old.txt'), 'OLD');
    mkdirSync(join(filesRoot, '.trash', '7', 'Old folder'), { recursive: true });
    mkdirSync(join(filesRoot, '.trash', '8'), { recursive: true }); // empty: removed

    await app.trash.reconcile();
    const listed = (await trashList()).map(i => [i.id, i.originalPath, i.kind]).sort();
    assert.deepEqual(listed, [[1, 'old.txt', 'file'], [7, 'Old folder', 'dir']]);
    assert.ok(!existsSync(join(filesRoot, '.trash', '8')));

    // New deletions get fresh ids and work.
    const res = await post('/api/delete', { paths: ['b.txt'] });
    assert.equal(res.status, 200);
    const { ids } = await res.json() as { ids: number[] };
    assert.ok(ids[0] > 7);

    // An adopted item restores to the root.
    await post('/api/trash/restore', { ids: [1] });
    assert.equal(readFileSync(f('old.txt'), 'utf8'), 'OLD');
});

test('a read-only server never deletes anything from the trash folder', async () => {
    const { app: ro } = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: join(base, 'ro-cache'), DATA_ROOT: join(base, 'ro-data'), READ_ONLY: 'true' });
    mkdirSync(join(filesRoot, '.trash', '50', 'old.jpg'), { recursive: true });
    mkdirSync(join(filesRoot, '.trash', '51'), { recursive: true }); // empty
    await ro.trash.reconcile();
    ro.db.prepare('UPDATE trash SET deleted_at = 0').run(); // long expired
    assert.equal(await ro.trash.purgeExpired(), 0);
    assert.ok(existsSync(join(filesRoot, '.trash', '50', 'old.jpg')));
    assert.ok(existsSync(join(filesRoot, '.trash', '51')));
});

test('a folder mounted from another disk gets its own trash, so deleting never crosses disks', async () => {
    // Pretend `a` is a separate disk mounted inside FILES_ROOT.
    const real = app.trash.deviceOf;
    app.trash.deviceOf = async abs => (abs === f('a') || abs.startsWith(f('a') + '/') ? 2 : 1);
    try {
        execFileSync('vips', ['gaussnoise', f('a', 'sub', 'pic.jpg'), '400', '300']);
        assert.equal((await request('/api/thumb?path=a/sub/pic.jpg')).status, 200);
        assert.equal((await post('/api/delete', { paths: ['a/sub/pic.jpg', 'b.txt'] })).status, 200);
        const items = await trashList();
        const pic = items.find(i => i.name === 'pic.jpg')!;
        const b = items.find(i => i.name === 'b.txt')!;
        assert.ok(existsSync(f('a', '.trash', String(pic.id), 'pic.jpg')));
        assert.ok(existsSync(f('.trash', String(b.id), 'b.txt')));
        assert.ok(existsSync(join(cacheRoot, 'thumb', 'a', '.trash', String(pic.id), 'pic.jpg.webp')));
        assert.deepEqual(await names('a'), ['photo.jpg', 'sub']); // its .trash is hidden too
        assert.equal((await request('/api/list?path=a/.trash')).status, 404);
        assert.equal((await request(`/api/trash/thumb?id=${pic.id}`)).status, 200);

        await post('/api/cache/cleanup', { mode: 'unused' });
        assert.ok(existsSync(join(cacheRoot, 'thumb', 'a', '.trash', String(pic.id), 'pic.jpg.webp')));

        await post('/api/trash/restore', { ids: [pic.id] });
        assert.ok(existsSync(f('a', 'sub', 'pic.jpg')));
        assert.ok(existsSync(join(cacheRoot, 'thumb', 'a', 'sub', 'pic.jpg.webp')));

        // The mounted folder itself cannot be moved to a trash.
        assert.equal((await post('/api/delete', { paths: ['a'] })).status, 409);
        assert.ok(existsSync(f('a', 'photo.jpg')));

        await post('/api/trash/purge', { ids: [b.id] });
        assert.ok(!existsSync(f('.trash', String(b.id))));
    } finally {
        app.trash.deviceOf = real;
    }
});

test('after a database reset, leftovers count from now and keep their folder', async () => {
    mkdirSync(f('a', '.trash', '90'), { recursive: true });
    writeFileSync(f('a', '.trash', '90', 'old.jpg'), 'OLD');
    // Photos keep their own date when moved to the trash: years old.
    execFileSync('touch', ['-t', '201001010000', f('a', '.trash', '90', 'old.jpg')]);
    await app.trash.reconcile();
    assert.equal(await app.trash.purgeExpired(), 0);
    const [item] = await trashList();
    assert.equal(item.originalPath, 'a/old.jpg');
    assert.ok(Date.now() - item.deletedAt < 60_000);
    await post('/api/trash/restore', { ids: [90] });
    assert.equal(readFileSync(f('a', 'old.jpg'), 'utf8'), 'OLD');
});
