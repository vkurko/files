import type { Dirent } from 'node:fs';
import { lstat, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { ConflictPolicy, TrashItem } from '../shared/types.ts';
import type { Config } from './config.ts';
import type { Converter } from './convert.ts';
import { getSetting, setSetting, type Db } from './db.ts';
import { kindOf, needsPreview } from './media.ts';
import { freeName, moveCache } from './ops.ts';
import { HttpError, resolveInside, toRelative } from './paths.ts';

/**
 * Folder that holds deleted items: in FILES_ROOT, or at the top of a disk mounted inside it, so
 * deleting is always an instant rename on the same disk.
 */
export const TRASH_DIR = '.trash';
const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS = 30;

type Row = { id: number; base: string; original_path: string; is_dir: number; size: number; deleted_at: number; deleted_by: number | null; username: string | null };

async function sizeOf(path: string): Promise<number> {
    const stats = await lstat(path).catch(() => null);
    if (!stats) return 0;
    if (!stats.isDirectory()) return stats.size;
    const entries: Dirent[] = await readdir(path, { withFileTypes: true }).catch(() => []);
    let total = 0;
    for (const entry of entries) total += await sizeOf(join(path, entry.name));
    return total;
}

/**
 * Deleted items live in <base>/.trash/<id>/<original name>, where <base> is FILES_ROOT or the top of
 * the disk mounted inside it that the item was on; the database remembers where each came from. The
 * per-item folder keeps names from colliding.
 */
export class Trash {
    private readonly config: Config;
    private readonly db: Db;
    private readonly converter: Converter;
    /** Which disk a path is on; replaceable in tests, where everything is on one disk. */
    deviceOf = async (abs: string): Promise<number> => (await stat(abs)).dev;

    constructor(config: Config, db: Db, converter: Converter) {
        this.config = config;
        this.db = db;
        this.converter = converter;
    }

    /** The .trash folder for a base ('' = FILES_ROOT). */
    private trashRoot(base: string): string {
        return join(this.config.filesRoot, base, TRASH_DIR);
    }

    /**
     * The highest folder on the same disk as the item, where its trash goes. Several folders can be
     * mounted inside FILES_ROOT, and a rename cannot cross from one disk to another.
     */
    private async baseFor(rel: string): Promise<string> {
        const device = await this.deviceOf(join(this.config.filesRoot, rel));
        const parents: string[] = [];
        for (let dir = dirname(rel); dir !== '.' && dir !== ''; dir = dirname(dir)) parents.push(dir);
        parents.push('');
        let base: string | undefined;
        for (const dir of parents) {
            if (await this.deviceOf(join(this.config.filesRoot, dir)) !== device) break;
            base = dir;
        }
        if (base === undefined) throw new HttpError(409, 'A mounted folder cannot be deleted');
        return base;
    }

    get retentionDays(): number {
        const value = Number(getSetting(this.db, 'trash_retention_days') ?? DEFAULT_RETENTION_DAYS);
        return Number.isFinite(value) && value >= 0 ? value : DEFAULT_RETENTION_DAYS;
    }

    set retentionDays(days: number) {
        if (!Number.isInteger(days) || days < 0 || days > 3650) throw new HttpError(400, 'Days must be 0–3650');
        setSetting(this.db, 'trash_retention_days', String(days));
    }

    /** Where an item is stored, relative to FILES_ROOT (cache entries mirror this path). */
    private storedRel(row: Pick<Row, 'id' | 'base' | 'original_path'>): string {
        return [row.base, TRASH_DIR, String(row.id), basename(row.original_path)].filter(Boolean).join('/');
    }

    private toItem(row: Row): TrashItem {
        const name = basename(row.original_path);
        const days = this.retentionDays;
        const kind = kindOf(name, row.is_dir === 1);
        return {
            ...(kind === 'image' && needsPreview(name, row.size) ? { preview: true as const } : {}),
            id: row.id,
            name,
            originalPath: row.original_path,
            kind,
            size: row.size,
            deletedAt: row.deleted_at,
            deletedBy: row.username,
            expiresAt: days ? row.deleted_at + days * DAY : null,
        };
    }

    /** Items, newest first; `visible` limits them to what a user may see (by original path). */
    list(visible: (originalPath: string) => boolean = () => true): TrashItem[] {
        const rows = this.db.prepare(`
            SELECT t.*, u.username FROM trash t LEFT JOIN users u ON u.id = t.deleted_by ORDER BY t.deleted_at DESC, t.id DESC
        `).all() as Row[];
        return rows.filter(row => visible(row.original_path)).map(row => this.toItem(row));
    }

    /** Where an item was deleted from; 404 if it is not in the trash. */
    originalPath(id: unknown): string {
        const row = Number.isInteger(id) ? this.db.prepare('SELECT original_path FROM trash WHERE id = ?').get(id as number) as { original_path: string } | undefined : undefined;
        if (!row) throw new HttpError(404, 'Not in the trash');
        return row.original_path;
    }

    /** Absolute path of a trashed item, for its thumbnail. */
    async itemPath(id: number): Promise<{ abs: string; rel: string }> {
        const row = this.db.prepare('SELECT * FROM trash WHERE id = ?').get(id) as Row | undefined;
        if (!row) throw new HttpError(404, 'Not in the trash');
        const rel = this.storedRel(row);
        return { abs: join(this.config.filesRoot, rel), rel };
    }

    /** Moves items to the trash. `rels` are already validated, visible, existing paths. */
    async delete(items: Array<{ rel: string; abs: string; isDir: boolean }>, userId: number): Promise<number[]> {
        const ids: number[] = [];
        for (const item of items) {
            const base = await this.baseFor(item.rel);
            const size = await sizeOf(item.abs);
            const id = await this.reserve(base, item.rel, item.isDir, size, userId);
            const storedRel = this.storedRel({ id, base, original_path: item.rel });
            try {
                await rename(item.abs, join(this.config.filesRoot, storedRel));
            } catch (err) {
                this.db.prepare('DELETE FROM trash WHERE id = ?').run(id);
                await rm(join(this.trashRoot(base), String(id)), { recursive: true, force: true });
                throw err;
            }
            await moveCache(this.config, 'move', item.rel, storedRel, item.isDir);
            ids.push(id);
        }
        return ids;
    }

    /**
     * Adds an index row and creates its folder. A folder with that id can already exist when the
     * database was reset or restored from an older backup: that id is skipped, never reused.
     */
    private async reserve(base: string, rel: string, isDir: boolean, size: number, userId: number): Promise<number> {
        await mkdir(this.trashRoot(base), { recursive: true });
        for (;;) {
            const { lastInsertRowid } = this.db.prepare(
                'INSERT INTO trash (base, original_path, is_dir, size, deleted_at, deleted_by) VALUES (?, ?, ?, ?, ?, ?)',
            ).run(base, rel, isDir ? 1 : 0, size, Date.now(), userId);
            const id = Number(lastInsertRowid);
            try {
                await mkdir(join(this.trashRoot(base), String(id)));
                return id;
            } catch (err) {
                this.db.prepare('DELETE FROM trash WHERE id = ?').run(id);
                if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
            }
        }
    }

    /**
     * Puts items back where they were, recreating missing parent folders. With `ask`, nothing is
     * restored while any original name is taken: the names are returned instead.
     */
    async restore(ids: unknown, onConflict: ConflictPolicy): Promise<{ conflicts: string[] } | { restored: string[] }> {
        const rows = this.rowsFor(ids);
        const taken: string[] = [];
        for (const row of rows) {
            if (await lstat(resolveInside(this.config.filesRoot, row.original_path)).then(() => true, () => false)) {
                taken.push(row.original_path);
            }
        }
        if (taken.length && onConflict === 'ask') return { conflicts: taken };

        const restored: string[] = [];
        for (const row of rows) {
            let target = resolveInside(this.config.filesRoot, row.original_path);
            if (taken.includes(row.original_path)) {
                if (onConflict !== 'rename') continue;
                target = join(dirname(target), await freeName(dirname(target), basename(target), row.is_dir === 1));
            }
            const storedRel = this.storedRel(row);
            await mkdir(dirname(target), { recursive: true });
            await rename(join(this.config.filesRoot, storedRel), target);
            const targetRel = toRelative(this.config.filesRoot, target);
            await moveCache(this.config, 'move', storedRel, targetRel, row.is_dir === 1);
            await this.forget(row);
            restored.push(targetRel);
        }
        return { restored };
    }

    /** Deletes items for good. */
    async purge(ids: unknown): Promise<number> {
        const rows = this.rowsFor(ids);
        for (const row of rows) await this.purgeRow(row);
        return rows.length;
    }

    async purgeAll(visible: (originalPath: string) => boolean = () => true): Promise<number> {
        const rows = (this.db.prepare('SELECT * FROM trash').all() as Row[]).filter(row => visible(row.original_path));
        for (const row of rows) await this.purgeRow(row);
        return rows.length;
    }

    /** Removes items past the retention period. Called at startup and every hour. */
    async purgeExpired(): Promise<number> {
        const days = this.retentionDays;
        // Read-only: nothing under FILES_ROOT is ever deleted.
        if (!days || this.config.readOnly) return 0;
        const rows = this.db.prepare('SELECT * FROM trash WHERE deleted_at < ?').all(Date.now() - days * DAY) as Row[];
        for (const row of rows) await this.purgeRow(row);
        return rows.length;
    }

    /**
     * Keeps the index and the .trash folders in step: rows whose files are gone are dropped, and items
     * the index does not know (after a database reset) are listed again, to be restored to the folder
     * that holds that .trash. Looks in FILES_ROOT, its top-level folders and every base in the index.
     */
    async reconcile(): Promise<void> {
        const rows = this.db.prepare('SELECT * FROM trash').all() as Row[];
        for (const row of rows) {
            const exists = await stat(join(this.config.filesRoot, this.storedRel(row))).then(() => true, () => false);
            if (!exists) await this.forget(row);
        }

        const bases = new Set(['', ...rows.map(row => row.base)]);
        const top: Dirent[] = await readdir(this.config.filesRoot, { withFileTypes: true }).catch(() => []);
        for (const entry of top) if (entry.isDirectory() && entry.name !== TRASH_DIR) bases.add(entry.name);

        const known = new Set((this.db.prepare('SELECT id FROM trash').all() as Array<{ id: number }>).map(r => r.id));
        for (const base of bases) {
            const folders: Dirent[] = await readdir(this.trashRoot(base), { withFileTypes: true }).catch(() => []);
            for (const folder of folders) {
                const id = Number(folder.name);
                if (!folder.isDirectory() || !/^\d+$/.test(folder.name) || known.has(id)) continue;
                const dir = join(this.trashRoot(base), folder.name);
                const inside = await readdir(dir).catch(() => [] as string[]);
                if (inside.length !== 1) {
                    if (inside.length === 0 && !this.config.readOnly) await rm(dir, { recursive: true, force: true });
                    continue; // not something this app put there: leave it alone
                }
                const path = join(dir, inside[0]);
                const stats = await stat(path).catch(() => null);
                if (!stats) continue;
                // The deletion date is lost: count from now, so the item is not purged at once.
                this.db.prepare('INSERT INTO trash (id, base, original_path, is_dir, size, deleted_at, deleted_by) VALUES (?, ?, ?, ?, ?, ?, NULL)')
                    .run(id, base, [base, inside[0]].filter(Boolean).join('/'), stats.isDirectory() ? 1 : 0, await sizeOf(path), Date.now());
                known.add(id);
            }
        }
    }

    private async purgeRow(row: Row) {
        await rm(join(this.trashRoot(row.base), String(row.id)), { recursive: true, force: true });
        for (const variant of ['thumb', 'preview']) {
            await rm(join(this.config.cacheRoot, variant, row.base, TRASH_DIR, String(row.id)), { recursive: true, force: true });
        }
        await this.forget(row);
    }

    private async forget(row: Pick<Row, 'id' | 'base'>) {
        this.db.prepare('DELETE FROM trash WHERE id = ?').run(row.id);
        if (!this.config.readOnly) await rm(join(this.trashRoot(row.base), String(row.id)), { recursive: true, force: true }).catch(() => {});
        this.converter.forgetFailures();
    }

    private rowsFor(ids: unknown): Row[] {
        if (!Array.isArray(ids) || ids.length === 0 || !ids.every(id => Number.isInteger(id))) {
            throw new HttpError(400, 'Nothing selected');
        }
        const rows = ids.map(id => this.db.prepare('SELECT * FROM trash WHERE id = ?').get(id) as Row | undefined);
        if (rows.some(row => !row)) throw new HttpError(404, 'Not in the trash');
        return rows as Row[];
    }
}
