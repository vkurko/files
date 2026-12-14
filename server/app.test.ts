import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import type { FolderTree, Listing } from '../shared/types.ts';
import { makeApp } from './testutil.ts';

// Integration tests: need `vips` and `ffmpeg` on PATH.
const base = mkdtempSync(join(tmpdir(), 'files-test-'));
const filesRoot = join(base, 'photos');
const cacheRoot = join(base, 'photos-cache'); // shares a prefix with filesRoot on purpose
const { request, post } = await makeApp({ FILES_ROOT: filesRoot, CACHE_ROOT: cacheRoot, DATA_ROOT: join(base, 'data'), CONVERT_CONCURRENCY: '2' });

const q = (p: string) => encodeURIComponent(p);

before(() => {
    mkdirSync(join(filesRoot, 'Поездка #1'), { recursive: true });
    mkdirSync(join(filesRoot, '@eaDir'));
    mkdirSync(cacheRoot);
    writeFileSync(join(cacheRoot, 'secret.txt'), 'secret');
    writeFileSync(join(filesRoot, '.DS_Store'), '');
    writeFileSync(join(filesRoot, 'Отчёт "final".txt'), '0123456789');
    writeFileSync(join(filesRoot, 'broken.jpg'), 'not an image');
    execFileSync('vips', ['gaussnoise', join(filesRoot, 'Поездка #1', 'wide [1].jpg'), '1280', '720']);
    execFileSync('vips', ['gaussnoise', join(filesRoot, 'tall.heic'), '600', '900']);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:duration=2:rate=10',
        '-pix_fmt', 'yuv420p', join(filesRoot, 'clip.mp4')]);
    symlinkSync(join(filesRoot, 'Поездка #1'), join(filesRoot, 'link'));
});

after(() => rmSync(base, { recursive: true, force: true }));

test('lists a folder, hides service files, follows symlinked folders', async () => {
    const res = await request('/api/list?path=');
    assert.equal(res.status, 200);
    const body = await res.json() as Listing;
    const byName = Object.fromEntries(body.entries.map(e => [e.name, e]));
    assert.deepEqual(Object.keys(byName).sort(), ['broken.jpg', 'clip.mp4', 'link', 'tall.heic', 'Отчёт "final".txt', 'Поездка #1'].sort());
    assert.equal(byName['link'].kind, 'dir');
    assert.equal(byName['clip.mp4'].kind, 'video');
    assert.equal(byName['tall.heic'].preview, true);
    assert.equal(byName['Отчёт "final".txt'].kind, 'file');
});

test('rejects paths outside the root, including the prefix-sharing cache folder', async () => {
    for (const path of ['../photos-cache/secret.txt', '../photos-cache', '/../../etc/passwd']) {
        const res = await request(`/api/file?path=${q(path)}`);
        assert.equal(res.status, 403, path);
    }
    assert.equal((await request(`/api/list?path=${q('@eaDir')}`)).status, 404);
    assert.equal((await request(`/api/list?path=${q('nope')}`)).status, 404);
    assert.equal((await request(`/api/list?path=${q('clip.mp4')}`)).status, 404);
});

test('downloads files with non-ASCII names', async () => {
    const res = await request(`/api/file?path=${q('Отчёт "final".txt')}&download`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition')!, /^attachment; .*filename\*=UTF-8''%D0%9E/);
    assert.equal(await res.text(), '0123456789');
});

test('serves byte ranges', async () => {
    const path = `/api/file?path=${q('Отчёт "final".txt')}`;
    let res = await request(path, { headers: { Range: 'bytes=2-4' } });
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), 'bytes 2-4/10');
    assert.equal(await res.text(), '234');

    res = await request(path, { headers: { Range: 'bytes=-3' } });
    assert.equal(await res.text(), '789');

    res = await request(path, { headers: { Range: 'bytes=50-' } });
    assert.equal(res.status, 416);

    const etag = (await request(path)).headers.get('etag')!;
    res = await request(path, { headers: { 'If-None-Match': etag } });
    assert.equal(res.status, 304);
});

function webpSize(buf: Buffer) {
    const file = join(base, 'probe.webp');
    writeFileSync(file, buf);
    const [w, h] = execFileSync('vipsheader', ['-f', 'width', file]).toString().trim()
        .concat('x', execFileSync('vipsheader', ['-f', 'height', file]).toString().trim()).split('x').map(Number);
    return { w, h };
}

test('thumbnails cover a square of the configured size', async () => {
    const wide = await request(`/api/thumb?path=${q('Поездка #1/wide [1].jpg')}`);
    assert.equal(wide.status, 200, await wide.clone().text());
    assert.equal(wide.headers.get('content-type'), 'image/webp');
    assert.deepEqual(webpSize(Buffer.from(await wide.arrayBuffer())), { w: 569, h: 320 });

    const tall = await request(`/api/thumb?path=${q('tall.heic')}`);
    assert.equal(tall.status, 200);
    assert.deepEqual(webpSize(Buffer.from(await tall.arrayBuffer())), { w: 320, h: 480 });

    // A clip shorter than the one-second seek still gets a thumbnail (its first frame).
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=10', '-t', '0.5',
        '-pix_fmt', 'yuv420p', join(filesRoot, 'short.mp4')]);
    const short = await request(`/api/thumb?path=${q('short.mp4')}`);
    assert.equal(short.status, 200, 'short clip');

    // 1280x720 video: the old code compared sizes as strings and got this one wrong.
    const video = await request(`/api/thumb?path=${q('clip.mp4')}`);
    assert.equal(video.status, 200);
    assert.deepEqual(webpSize(Buffer.from(await video.arrayBuffer())), { w: 569, h: 320 });
});

test('preview converts HEIC, keeps size limit', async () => {
    const res = await request(`/api/preview?path=${q('tall.heic')}`);
    assert.equal(res.status, 200);
    assert.deepEqual(webpSize(Buffer.from(await res.arrayBuffer())), { w: 600, h: 900 }); // never upscaled
});

test('concurrent requests for one thumbnail share one conversion', async () => {
    const results = await Promise.all(
        Array.from({ length: 5 }, () => request(`/api/thumb?path=${q('link/wide [1].jpg')}`)),
    );
    const bodies = await Promise.all(results.map(r => r.arrayBuffer()));
    assert.ok(results.every(r => r.status === 200));
    assert.ok(bodies.every(b => b.byteLength === bodies[0].byteLength && b.byteLength > 0));
});

test('a broken image gives 415 and does not crash the server', async () => {
    const res = await request(`/api/thumb?path=${q('broken.jpg')}`);
    assert.equal(res.status, 415);
    // Remembered: second request answers without spawning vips again.
    assert.equal((await request(`/api/thumb?path=${q('broken.jpg')}`)).status, 415);
    assert.equal((await request('/api/list')).status, 200);
});

test('cache is refreshed when the source changes', async () => {
    const path = `/api/thumb?path=${q('tall.heic')}`;
    const first = Buffer.from(await (await request(path)).arrayBuffer());
    execFileSync('vips', ['gaussnoise', join(filesRoot, 'tall.heic'), '900', '600']);
    const second = Buffer.from(await (await request(path)).arrayBuffer());
    assert.deepEqual(webpSize(first), { w: 320, h: 480 });
    assert.deepEqual(webpSize(second), { w: 480, h: 320 });
    assert.ok(readFileSync(join(cacheRoot, 'thumb', 'tall.heic.webp')).length > 0);
});

test('tree lists folders only, marks which have subfolders', async () => {
    mkdirSync(join(filesRoot, 'Поездка #1', 'День 2'), { recursive: true });
    const res = await request('/api/tree?path=');
    assert.equal(res.status, 200);
    const body = await res.json() as FolderTree;
    const byName = Object.fromEntries(body.folders.map(f => [f.name, f.hasChildren]));
    // @eaDir is hidden; files are not listed; the symlinked folder is.
    assert.deepEqual(byName, { 'Поездка #1': true, link: true });

    const nested = await (await request(`/api/tree?path=${q('Поездка #1')}`)).json() as FolderTree;
    assert.deepEqual(nested.folders, [{ name: 'День 2', hasChildren: false }]);
    assert.equal((await request(`/api/tree?path=${q('clip.mp4')}`)).status, 404);
});

test('a source with a fractional mtime is not regenerated or cleaned up', async () => {
    const file = join(filesRoot, 'fraction.jpg');
    execFileSync('vips', ['gaussnoise', file, '400', '300']);
    // .9355 ms: Stats.mtime rounds this up to the next millisecond.
    utimesSync(file, new Date(), 1700000000.2739355);
    const path = `/api/thumb?path=${q('fraction.jpg')}`;
    assert.equal((await request(path)).status, 200);
    const cached = join(cacheRoot, 'thumb', 'fraction.jpg.webp');
    const first = statSync(cached).ino;
    assert.equal((await request(path)).status, 200);
    assert.equal(statSync(cached).ino, first, 'served from cache, not regenerated');

    const res = await post('/api/cache/cleanup', { mode: 'unused' });
    assert.equal(res.status, 200);
    assert.ok(existsSync(cached), 'kept by cleanup');
});

test('details give sizes of photos and videos, the item count of folders', async () => {
    const info = async (p: string) => (await request(`/api/details?path=${q(p)}`)).json();
    assert.deepEqual(await info('Поездка #1/wide [1].jpg'), { width: 1280, height: 720 });
    const heic = await info('tall.heic') as { width: number; height: number };
    assert.ok(heic.width > 0 && heic.height > 0, 'HEIC size is read'); // an earlier test rewrites it as 900×600
    const clip = await info('clip.mp4') as { width: number; height: number; duration: number; videoCodec: string };
    assert.deepEqual([clip.width, clip.height, clip.duration, clip.videoCodec], [1280, 720, 2, 'h264']);
    const listed = (await (await request(`/api/list?path=${q('Поездка #1')}`)).json() as Listing).entries.length;
    assert.deepEqual(await info('Поездка #1'), { items: listed });
    assert.deepEqual(await info('broken.jpg'), {}, 'an unreadable file just has no details');
    assert.equal((await request(`/api/details?path=${q('@eaDir')}`)).status, 404);
});
