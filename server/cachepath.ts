import { createHash } from 'node:crypto';
import { join } from 'node:path';

export type Variant = 'thumb' | 'preview';
export const VARIANTS: readonly Variant[] = ['thumb', 'preview'];

/**
 * File names are limited to 255 bytes, and the cache adds `.webp` (and up to 27 bytes for temporary
 * files) to the original name. Names that would not fit are replaced by a hash of the original name.
 */
const MAX_LEAF_BYTES = 200;
const HASHED = /^~[0-9a-f]{40}\.webp$/;

export function cacheLeaf(name: string): string {
    const leaf = name + '.webp';
    return Buffer.byteLength(leaf) <= MAX_LEAF_BYTES ? leaf : `~${createHash('sha1').update(name).digest('hex')}.webp`;
}

export const isHashedLeaf = (leaf: string) => HASHED.test(leaf);

/** Cache file for the file at `rel` (relative to FILES_ROOT). */
export function cacheFile(cacheRoot: string, variant: Variant, rel: string): string {
    const parts = rel.split('/');
    const leaf = cacheLeaf(parts.pop()!);
    return join(cacheRoot, variant, ...parts, leaf);
}

/** Cache folder mirroring the folder at `rel`. */
export function cacheDir(cacheRoot: string, variant: Variant, rel: string): string {
    return join(cacheRoot, variant, ...rel.split('/'));
}
