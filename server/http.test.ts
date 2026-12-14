import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contentDisposition, isNotModified, parseRange } from './http.ts';

test('parseRange', () => {
    assert.equal(parseRange(null, 100), null);
    assert.equal(parseRange('items=0-1', 100), null);
    assert.equal(parseRange('bytes=0-1,5-6', 100), null);
    assert.deepEqual(parseRange('bytes=0-1', 100), { start: 0, end: 1 });
    assert.deepEqual(parseRange('bytes=10-', 100), { start: 10, end: 99 });
    assert.deepEqual(parseRange('bytes=90-500', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=-10', 100), { start: 90, end: 99 });
    assert.deepEqual(parseRange('bytes=-500', 100), { start: 0, end: 99 });
    assert.equal(parseRange('bytes=100-', 100), 'unsatisfiable');
    assert.equal(parseRange('bytes=-0', 100), 'unsatisfiable');
    assert.equal(parseRange('bytes=0-', 0), 'unsatisfiable');
    assert.equal(parseRange('bytes=5-1', 100), null);
});

test('contentDisposition keeps non-ASCII names', () => {
    assert.equal(
        contentDisposition('attachment', 'Отпуск "2024".jpg'),
        `attachment; filename="______ _2024_.jpg"; filename*=UTF-8''%D0%9E%D1%82%D0%BF%D1%83%D1%81%D0%BA%20%222024%22.jpg`,
    );
    // Must be a valid header value
    new Headers({ 'content-disposition': contentDisposition('inline', 'файл (1).mp4') });
});

test('isNotModified', () => {
    const mtime = new Date('2024-05-01T10:00:00.123Z');
    assert.equal(isNotModified(new Headers({ 'if-none-match': 'W/"a"' }), 'W/"a"', mtime), true);
    assert.equal(isNotModified(new Headers({ 'if-none-match': 'W/"b"' }), 'W/"a"', mtime), false);
    assert.equal(isNotModified(new Headers({ 'if-modified-since': mtime.toUTCString() }), 'x', mtime), true);
    assert.equal(isNotModified(new Headers({ 'if-modified-since': 'Tue, 30 Apr 2024 10:00:00 GMT' }), 'x', mtime), false);
    assert.equal(isNotModified(new Headers(), 'x', mtime), false);
});
