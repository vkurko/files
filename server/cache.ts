import type { Dirent } from 'node:fs';
import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { CacheStats, CleanupResult } from '../shared/types.ts';
import type { Config } from './config.ts';
import { cacheLeaf, isHashedLeaf, VARIANTS } from './cachepath.ts';
import { sameMtime } from './convert.ts';
import { TRASH_DIR } from './trash.ts';
import { resolveInside } from './paths.ts';

/** Temporary files younger than this may belong to a conversion that is still running. */
const TMP_GRACE_MS = 10 * 60 * 1000;
const isTemp = (name: string) => /\.[0-9a-f]{12}\.(tmp\.webp|frame\.jpg)$/.test(name);

/** Sizes of the cache folder and removal of what is no longer needed. Never touches FILES_ROOT. */
export class CacheManager {
    private readonly config: Config;
    private readonly isHidden: (name: string) => boolean;

    constructor(config: Config, isHidden: (name: string) => boolean) {
        this.config = config;
        this.isHidden = isHidden;
    }

    async stats(): Promise<CacheStats> {
        const result: CacheStats = { thumb: { files: 0, bytes: 0 }, preview: { files: 0, bytes: 0 }, other: { files: 0, bytes: 0 } };
        for (const entry of await this.list(this.config.cacheRoot)) {
            const bucket = (VARIANTS as readonly string[]).includes(entry.name) && entry.isDirectory()
                ? result[entry.name as 'thumb' | 'preview']
                : result.other;
            await this.walk(join(this.config.cacheRoot, entry.name), entry, async (_path, size) => {
                bucket.files++;
                bucket.bytes += size;
            });
        }
        return result;
    }

    /**
     * `unused`: files whose source is gone, changed or hidden; stale temporary files; anything outside
     * thumb/ and preview/ (e.g. the previous version's layout); empty folders.
     * `all`: everything inside the cache folder; it is regenerated on demand.
     */
    async cleanup(mode: 'unused' | 'all'): Promise<CleanupResult> {
        const result: CleanupResult = { files: 0, bytes: 0 };
        const remove = async (path: string, size: number) => {
            await rm(path, { force: true });
            result.files++;
            result.bytes += size;
        };

        for (const entry of await this.list(this.config.cacheRoot)) {
            const path = join(this.config.cacheRoot, entry.name);
            const isVariant = (VARIANTS as readonly string[]).includes(entry.name) && entry.isDirectory();
            await this.walk(path, entry, async (file, size, mtimeMs) => {
                if (mode === 'all' || !isVariant) return remove(file, size);
                const rel = file.slice(path.length + 1);
                if (isTemp(rel)) {
                    if (Date.now() - mtimeMs > TMP_GRACE_MS) await remove(file, size);
                    return;
                }
                if (!(await this.isCurrent(rel, mtimeMs))) await remove(file, size);
            });
            await this.pruneEmpty(path, isVariant);
        }
        return result;
    }

    /**
     * `a/b.jpg.webp` is current when `FILES_ROOT/a/b.jpg` exists, is visible (or in the trash) and has
     * the same mtime. Hashed names (originals too long for the cache) are matched against the folder.
     */
    private async isCurrent(cacheRel: string, mtimeMs: number): Promise<boolean> {
        if (!cacheRel.endsWith('.webp')) return false;
        const parts = cacheRel.split('/');
        const leaf = parts.pop()!;
        // <base>/.trash/<id>/… : the trash folder and the id are the app's own, not hidden names.
        const at = parts.indexOf(TRASH_DIR);
        const inTrash = at >= 0;
        if ((inTrash ? [...parts.slice(0, at), ...parts.slice(at + 2)] : parts).some(this.isHidden)) return false;

        const names = isHashedLeaf(leaf)
            ? (await readdir(join(this.config.filesRoot, ...parts)).catch(() => [] as string[])).filter(n => cacheLeaf(n) === leaf)
            : [leaf.slice(0, -'.webp'.length)];
        if (!inTrash && names.some(this.isHidden)) return false;
        for (const name of names) {
            try {
                const source = await stat(resolveInside(this.config.filesRoot, [...parts, name].join('/')));
                if (source.isFile() && sameMtime(source.mtimeMs, mtimeMs)) return true;
            } catch {
                // missing: not current
            }
        }
        return false;
    }

    private async list(dir: string): Promise<Dirent[]> {
        return readdir(dir, { withFileTypes: true }).catch(() => []);
    }

    /** Calls `onFile` for every file under `path` (does not follow symlinks). */
    private async walk(path: string, entry: Dirent, onFile: (path: string, size: number, mtimeMs: number) => Promise<void>) {
        if (entry.isDirectory()) {
            for (const child of await this.list(path)) {
                await this.walk(join(path, child.name), child, onFile);
            }
        } else {
            const stats = await stat(path).catch(() => null);
            await onFile(path, stats?.size ?? 0, stats?.mtimeMs ?? 0);
        }
    }

    /** Removes empty folders below `path` (and `path` itself unless `keepSelf`). */
    private async pruneEmpty(path: string, keepSelf: boolean): Promise<boolean> {
        const entries = await this.list(path);
        let empty = true;
        for (const entry of entries) {
            if (!entry.isDirectory() || !(await this.pruneEmpty(join(path, entry.name), false))) empty = false;
        }
        if (empty && !keepSelf) {
            return rmdir(path).then(() => true, () => false);
        }
        return empty;
    }
}
