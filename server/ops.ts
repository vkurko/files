import { cp, lstat, mkdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, sep } from 'node:path';
import type { ConflictPolicy, OpResult } from '../shared/types.ts';
import { cacheDir, cacheFile, VARIANTS } from './cachepath.ts';
import type { Config } from './config.ts';
import { HttpError, resolveInside, toRelative } from './paths.ts';

/** Names that cannot be created: path separators, NUL, `.`/`..`, over-long. */
export function checkName(name: unknown, isHidden: (name: string) => boolean): string {
    if (typeof name !== 'string') throw new HttpError(400, 'Name is required');
    const trimmed = name.trim();
    if (!trimmed || trimmed === '.' || trimmed === '..') throw new HttpError(400, 'Invalid name');
    if (/[/\0]/.test(trimmed)) throw new HttpError(400, 'Name cannot contain "/"');
    if (Buffer.byteLength(trimmed) > 255) throw new HttpError(400, 'Name is too long');
    if (isHidden(trimmed)) throw new HttpError(400, 'This name would be hidden');
    return trimmed;
}

const exists = (path: string) => lstat(path).then(() => true, () => false);

/** `photo.jpg` → `photo (1).jpg`, `photo (2).jpg`… — the first name not taken in `dir`. */
export async function freeName(dir: string, name: string, isDir: boolean): Promise<string> {
    const ext = isDir ? '' : extname(name);
    const base = ext ? name.slice(0, -ext.length) : name;
    for (let i = 1; ; i++) {
        const candidate = `${base} (${i})${ext}`;
        if (!(await exists(join(dir, candidate)))) return candidate;
    }
}

/** Keeps generated thumbnails/previews with their file, so nothing is regenerated. Best effort. */
export async function moveCache(config: Config, op: 'move' | 'copy', fromRel: string, toRel: string, isDir: boolean) {
    for (const variant of VARIANTS) {
        const at = isDir ? cacheDir : cacheFile;
        const from = at(config.cacheRoot, variant, fromRel);
        const to = at(config.cacheRoot, variant, toRel);
        if (!(await exists(from))) continue;
        try {
            await mkdir(dirname(to), { recursive: true });
            if (op === 'move') await rename(from, to);
            else await cp(from, to, { recursive: true, preserveTimestamps: true, force: false });
        } catch {
            // The cache is disposable: a miss only means regenerating later.
        }
    }
}

const isInside = (child: string, parent: string) => child === parent || child.startsWith(parent + sep);

export type Item = { rel: string; abs: string; name: string; isDir: boolean };

export class FileOps {
    private readonly config: Config;
    private readonly isHidden: (name: string) => boolean;

    constructor(config: Config, isHidden: (name: string) => boolean) {
        this.config = config;
        this.isHidden = isHidden;
    }

    private assertWritable() {
        if (this.config.readOnly) throw new HttpError(403, 'The server is read-only');
    }

    /** An existing, visible file or folder that is not the root itself. */
    private async item(rel: unknown): Promise<Item> {
        if (typeof rel !== 'string') throw new HttpError(400, 'Path is required');
        const abs = resolveInside(this.config.filesRoot, rel);
        if (abs === this.config.filesRoot) throw new HttpError(400, 'The root folder cannot be changed');
        const relPath = toRelative(this.config.filesRoot, abs);
        if (relPath.split('/').some(this.isHidden)) throw new HttpError(404, 'Not found');
        const stats = await stat(abs).catch(() => null);
        if (!stats) throw new HttpError(404, `Not found: ${relPath}`);
        return { rel: relPath, abs, name: basename(abs), isDir: stats.isDirectory() };
    }

    private async folder(rel: unknown): Promise<{ rel: string; abs: string }> {
        if (typeof rel !== 'string') throw new HttpError(400, 'Path is required');
        const abs = resolveInside(this.config.filesRoot, rel);
        const relPath = toRelative(this.config.filesRoot, abs);
        if (relPath && relPath.split('/').some(this.isHidden)) throw new HttpError(404, 'Not found');
        if (!(await stat(abs).catch(() => null))?.isDirectory()) throw new HttpError(404, 'Folder not found');
        return { rel: relPath, abs };
    }

    /** Validated, existing items for deletion. */
    async items(rels: unknown): Promise<Item[]> {
        this.assertWritable();
        if (!Array.isArray(rels) || rels.length === 0) throw new HttpError(400, 'Nothing selected');
        const items = await Promise.all(rels.map(rel => this.item(rel)));
        // A folder and something inside it: deleting the folder covers both.
        return items.filter(item => !items.some(other => other !== item && item.abs.startsWith(other.abs + sep)));
    }

    async mkdir(parentRel: unknown, rawName: unknown): Promise<string> {
        this.assertWritable();
        const parent = await this.folder(parentRel);
        const name = checkName(rawName, this.isHidden);
        const abs = join(parent.abs, name);
        if (await exists(abs)) throw new HttpError(409, 'A file or folder with this name already exists');
        await mkdir(abs);
        return toRelative(this.config.filesRoot, abs);
    }

    async rename(rel: unknown, rawName: unknown): Promise<string> {
        this.assertWritable();
        const item = await this.item(rel);
        const name = checkName(rawName, this.isHidden);
        if (name === item.name) return item.rel;
        const target = join(dirname(item.abs), name);
        // Case-only renames (a.jpg → A.jpg) on case-insensitive disks point at the same file.
        const sameFile = name.toLowerCase() === item.name.toLowerCase();
        if (!sameFile && await exists(target)) throw new HttpError(409, 'A file or folder with this name already exists');
        await rename(item.abs, target);
        const targetRel = toRelative(this.config.filesRoot, target);
        await moveCache(this.config, 'move', item.rel, targetRel, item.isDir);
        return targetRel;
    }

    /**
     * Moves or copies items into a folder. With `onConflict: 'ask'` nothing is changed when any
     * name is taken: the names are returned so the UI can ask, then call again with `skip` or `rename`.
     */
    async transfer(op: 'move' | 'copy', rels: unknown, destRel: unknown, onConflict: ConflictPolicy):
        Promise<{ conflicts: string[] } | { results: OpResult[] }> {
        this.assertWritable();
        if (!Array.isArray(rels) || rels.length === 0) throw new HttpError(400, 'Nothing selected');
        const dest = await this.folder(destRel);
        const items = await Promise.all(rels.map(rel => this.item(rel)));

        for (const item of items) {
            if (item.isDir && isInside(dest.abs, item.abs)) {
                throw new HttpError(400, `A folder cannot be ${op === 'move' ? 'moved' : 'copied'} into itself: ${item.name}`);
            }
        }
        const names = new Set<string>();
        for (const item of items) {
            if (names.has(item.name)) throw new HttpError(400, `Two selected items are both named "${item.name}"`);
            names.add(item.name);
        }

        // Moving an item to the folder it is already in does nothing; copying there needs a new name.
        const work = items.filter(item => !(op === 'move' && dirname(item.abs) === dest.abs));
        const taken = [];
        for (const item of work) {
            if (await exists(join(dest.abs, item.name))) taken.push(item.name);
        }
        if (taken.length && onConflict === 'ask') return { conflicts: taken };

        const results: OpResult[] = [];
        for (const item of items) {
            if (!work.includes(item)) {
                results.push({ from: item.rel, to: item.rel, status: 'skipped' });
                continue;
            }
            let name = item.name;
            if (taken.includes(name)) {
                if (onConflict !== 'rename') {
                    results.push({ from: item.rel, status: 'skipped' });
                    continue;
                }
                name = await freeName(dest.abs, name, item.isDir);
            }
            const target = join(dest.abs, name);
            const targetRel = toRelative(this.config.filesRoot, target);
            try {
                if (op === 'copy') {
                    await cp(item.abs, target, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
                } else {
                    await rename(item.abs, target).catch(async (err: NodeJS.ErrnoException) => {
                        if (err.code !== 'EXDEV') throw err;
                        // Different disk: copy, then remove the source only once the copy is complete.
                        await cp(item.abs, target, { recursive: true, errorOnExist: true, force: false, preserveTimestamps: true });
                        await rm(item.abs, { recursive: true });
                    });
                }
                await moveCache(this.config, op, item.rel, targetRel, item.isDir);
                results.push({ from: item.rel, to: targetRel, status: 'done' });
            } catch (err) {
                console.error(`[ops] ${op} ${item.rel} → ${targetRel}:`, err);
                results.push({ from: item.rel, status: 'error', error: (err as Error).message });
            }
        }
        return { results };
    }
}
