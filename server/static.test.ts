import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { makeApp } from './testutil.ts';

const base = mkdtempSync(join(tmpdir(), 'files-static-'));
const webRoot = join(base, 'web');
mkdirSync(join(webRoot, 'assets'), { recursive: true });
mkdirSync(join(base, 'photos'));
writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>app</title>');
writeFileSync(join(webRoot, 'assets', 'index-AbC123.js'), 'console.log(1)');
writeFileSync(join(webRoot, 'icon-192.png'), 'png');
const { request } = await makeApp({ FILES_ROOT: join(base, 'photos'), CACHE_ROOT: join(base, 'cache'), DATA_ROOT: join(base, 'data'), WEB_ROOT: webRoot });

after(() => rmSync(base, { recursive: true, force: true }));

test('the page is checked on every load, hashed assets are kept for a year', async () => {
    const cacheOf = async (path: string) => {
        const res = await request(path);
        assert.equal(res.status, 200, path);
        return res.headers.get('cache-control');
    };
    assert.equal(await cacheOf('/'), 'no-cache');
    assert.equal(await cacheOf('/browse/Some%20folder'), 'no-cache', 'app routes get index.html');
    assert.equal(await cacheOf('/icon-192.png'), 'no-cache');
    assert.equal(await cacheOf('/assets/index-AbC123.js'), 'public, max-age=31536000, immutable');
});
