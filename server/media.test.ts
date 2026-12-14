import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canThumbnail, needsPreview } from './media.ts';

test('large photos get a preview, except formats libvips cannot read here', () => {
    const big = 4 * 1024 * 1024;
    assert.equal(needsPreview('a.jpg', big), true);
    assert.equal(needsPreview('a.jpg', 1000), false);
    assert.equal(needsPreview('a.heic', 1000), true);
    assert.equal(needsPreview('a.gif', big), false);
    assert.equal(needsPreview('a.bmp', big), false); // shown as is: no preview to ask for
    assert.equal(canThumbnail('a.bmp'), false);
});
