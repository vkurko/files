import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpError, resolveInside, toRelative } from './paths.ts';

const root = '/data/photos';

test('resolves normal paths', () => {
    assert.equal(resolveInside(root, ''), root);
    assert.equal(resolveInside(root, 'a/b.jpg'), '/data/photos/a/b.jpg');
    assert.equal(resolveInside(root, '/a/b.jpg'), '/data/photos/a/b.jpg');
    assert.equal(resolveInside(root, 'a/../b'), '/data/photos/b');
    assert.equal(resolveInside(root, 'Поездка #1/100%.jpg'), '/data/photos/Поездка #1/100%.jpg');
});

test('rejects escapes, including prefix-sharing siblings', () => {
    for (const p of ['..', '../x', 'a/../../x', '../photos-cache/x', '../photos2']) {
        assert.throws(() => resolveInside(root, p), (e: unknown) => e instanceof HttpError && e.status === 403, p);
    }
    assert.throws(() => resolveInside(root, 'a\0b'), HttpError);
});

test('toRelative', () => {
    assert.equal(toRelative(root, '/data/photos/a/b.jpg'), 'a/b.jpg');
    assert.equal(toRelative(root, root), '');
});
