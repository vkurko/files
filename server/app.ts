import { createReadStream, type Stats } from 'node:fs';
import { opendir, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';
import { serveStatic } from '@hono/node-server/serve-static';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { Config } from './config.ts';
import { Converter, isAbort, type Variant } from './convert.ts';
import { contentDisposition, etagOf, isNotModified, parseRange } from './http.ts';
import type { ConflictPolicy, Entry, FileInfo, FolderGrant, FolderTree, Listing, ServerInfo, Session, TreeFolder, User } from '../shared/types.ts';
import { Auth, checkGrants } from './auth.ts';
import { accessOf, canChange, canEditAt, canSee, isVirtualRoot, rootNames, rootsOf, type Access } from './access.ts';
import { openDb } from './db.ts';
import { SetupCode } from './setupcode.ts';
import { Trash, TRASH_DIR } from './trash.ts';
import { CacheManager } from './cache.ts';
import { FileOps } from './ops.ts';
import { canThumbnail, kindOf, mimeOf, needsPreview } from './media.ts';
import { imageInfo, videoInfo } from './info.ts';
import { HttpError, resolveInside, toRelative } from './paths.ts';

/** Headers that stop a served file (HTML, SVG…) from running scripts in our origin. */
const SANDBOX_HEADERS = {
    'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
    'X-Content-Type-Options': 'nosniff',
};

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

function fsError(err: unknown): never {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new HttpError(404, 'Not found');
    if (code === 'EACCES' || code === 'EPERM') throw new HttpError(403, 'Permission denied');
    throw err;
}

type AuthedUser = User & { sessionId: string };
type Env = { Variables: { user: AuthedUser } };

const SESSION_COOKIE = 'files_session';
const HOUR = 60 * 60 * 1000;

/** The package version, set by the production build (esbuild --define); undefined in development. */
declare const __APP_VERSION__: string | undefined;

export function createApp(config: Config) {
    const converter = new Converter(config);
    const db = openDb(config.dataRoot);
    const auth = new Auth(db, new SetupCode(config.setupCode, config.dataRoot));
    const trash = new Trash(config, db, converter);
    const app = new Hono<Env>();

    // .trash is the app's own folder: never listed, whatever SHOW_DOTFILES says.
    const isHidden = (name: string) =>
        name === TRASH_DIR || config.hiddenNames.has(name) || (!config.showDotfiles && name.startsWith('.'));

    const access = (c: Context<Env>): Access => accessOf(c.get('user'));

    /** A user-supplied path, normalised relative to the root ('' = the root). */
    const relOf = (path: unknown): string => {
        if (typeof path !== 'string') throw new HttpError(400, 'Path is required');
        return toRelative(config.filesRoot, resolveInside(config.filesRoot, path));
    };

    /**
     * Checks what the user may do with paths before FileOps sees them. Anything outside their
     * folders is "not found", so its existence isn't revealed.
     *  - read: see or copy it;  - into: create things in it (a folder where changes are allowed);
     *  - change: rename, move or delete it (see canChange).
     */
    const allow = (c: Context<Env>, paths: unknown, mode: 'read' | 'into' | 'change') => {
        const a = access(c);
        for (const path of Array.isArray(paths) ? paths : [paths]) {
            const rel = relOf(path);
            if (!canSee(a, rel) || (mode === 'into' && isVirtualRoot(a, rel))) throw new HttpError(404, `Not found: ${rel}`);
            if (mode === 'into' && !canEditAt(a, rel)) throw new HttpError(403, `You can only view files in ${rel || 'this folder'}`);
            if (mode === 'change' && !canChange(a, rel)) throw new HttpError(403, `You cannot change ${rel}`);
        }
    };

    /** Resolves `?path=` to a file inside the root (and the user's folders) and stats it. */
    async function target(c: Context<Env>, expect: 'file' | 'dir' | 'any') {
        const rel = c.req.query('path') ?? '';
        const abs = resolveInside(config.filesRoot, rel);
        const parts = toRelative(config.filesRoot, abs).split('/');
        if (parts.some(part => part !== '' && isHidden(part))) throw new HttpError(404, 'Not found');
        if (!canSee(access(c), toRelative(config.filesRoot, abs))) throw new HttpError(404, 'Not found');
        const stats = await stat(abs).catch(fsError);
        const ok = expect === 'dir' ? stats.isDirectory() : expect === 'file' ? stats.isFile() : stats.isDirectory() || stats.isFile();
        if (!ok) throw new HttpError(404, 'Not found');
        return { abs, rel: toRelative(config.filesRoot, abs), stats };
    }

    app.onError((err, c) => {
        if (err instanceof HttpError) return c.json({ error: err.message }, err.status);
        if (isAbort(err)) return c.body(null, 499 as 400);
        console.error(err);
        return c.json({ error: 'Internal error' }, 500);
    });

    const ops = new FileOps(config, isHidden);
    const cache = new CacheManager(config, isHidden);

    // Changes must come from this app's own pages: a browser sends Sec-Fetch-Site on every request,
    // so another site (or another app on the NAS) cannot make the user's browser move files.
    app.use('/api/*', async (c, next) => {
        if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
            const site = c.req.header('Sec-Fetch-Site');
            if (site && site !== 'same-origin' && site !== 'none') throw new HttpError(403, 'Cross-site request refused');
            if (!c.req.header('Content-Type')?.startsWith('application/json')) throw new HttpError(415, 'JSON expected');
        }
        await next();
    });

    const body = async (c: Context): Promise<Record<string, unknown>> => {
        const json = await c.req.json().catch(() => null);
        if (!json || typeof json !== 'object' || Array.isArray(json)) throw new HttpError(400, 'Invalid JSON body');
        return json as Record<string, unknown>;
    };

    const setSessionCookie = (c: Context, token: string) => setCookie(c, SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: 'Lax',
        path: '/',
        maxAge: 30 * 24 * 60 * 60,
        // Behind an HTTPS reverse proxy the cookie must not travel over plain HTTP.
        secure: c.req.header('X-Forwarded-Proto') === 'https' || new URL(c.req.url).protocol === 'https:',
    });

    // ---- Public: session state, login, first-run setup ----

    app.get('/api/session', c => {
        const user = auth.userBySession(getCookie(c, SESSION_COOKIE));
        const setupRequired = !auth.hasUsers();
        return c.json({
            user: user && publicUser(user),
            setupRequired,
            ...(setupRequired && { setupCode: auth.setupCode.mode }),
        } satisfies Session);
    });

    const clientAddress = (c: Context<Env>) => {
        try {
            return getConnInfo(c).remote.address ?? 'unknown';
        } catch {
            return 'unknown';
        }
    };

    app.post('/api/setup', async c => {
        const { username, password, code } = await body(c);
        const user = await auth.setup(username, password, code, clientAddress(c));
        setSessionCookie(c, auth.createSession(user.id, c.req.header('User-Agent')));
        console.log(`Admin "${user.username}" created.`);
        return c.json({ user });
    });

    app.post('/api/login', async c => {
        const { username, password } = await body(c);
        const { user, token } = await auth.login(username, password, clientAddress(c), c.req.header('User-Agent'));
        setSessionCookie(c, token);
        return c.json({ user });
    });

    // ---- Everything below needs a signed-in user ----

    app.use('/api/*', async (c, next) => {
        const user = auth.userBySession(getCookie(c, SESSION_COOKIE));
        if (!user) throw new HttpError(401, 'Sign in required');
        c.set('user', user);
        await next();
    });

    const requireAdmin = (c: Context<Env>) => {
        if (c.get('user').role !== 'admin') throw new HttpError(403, 'Only an admin can do this');
    };

    app.post('/api/logout', c => {
        auth.logout(c.get('user').sessionId);
        deleteCookie(c, SESSION_COOKIE, { path: '/' });
        return c.json({ ok: true });
    });

    app.post('/api/password', async c => {
        const { current, password } = await body(c);
        const user = c.get('user');
        await auth.changePassword(user.id, current, password, user.sessionId);
        return c.json({ ok: true });
    });

    app.get('/api/info', c => c.json({
        readOnly: config.readOnly,
        version: process.env.APP_VERSION ?? (typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev'),
        trashRetentionDays: trash.retentionDays,
    } satisfies ServerInfo));

    app.put('/api/settings', async c => {
        requireAdmin(c);
        const { trashRetentionDays } = await body(c);
        if (trashRetentionDays !== undefined) trash.retentionDays = Number(trashRetentionDays);
        return c.json({ ok: true });
    });

    // ---- Users (admin) ----

    const isFolderPath = async (rel: string) =>
        !rel.split('/').some(part => part !== '' && isHidden(part)) && ((await stat(join(config.filesRoot, rel)).catch(() => null))?.isDirectory() ?? false);

    /** Folders chosen for a user: existing, visible folders, each once, with their rights. */
    const grantedFolders = async (folders: unknown): Promise<FolderGrant[] | undefined> => {
        if (folders === undefined) return undefined;
        const grants = checkGrants(folders).map(g => ({ ...g, path: relOf(g.path) }));
        for (const { path } of grants) if (!(await isFolderPath(path))) throw new HttpError(400, `Folder not found: ${path}`);
        return checkGrants(grants);
    };

    app.get('/api/users', async c => {
        requireAdmin(c);
        const users = auth.listUsers();
        return c.json(await Promise.all(users.map(async (user): Promise<User> => {
            const missing = [];
            for (const { path } of user.folders) if (!(await isFolderPath(path))) missing.push(path);
            return missing.length ? { ...user, missingFolders: missing } : user;
        })));
    });

    app.post('/api/users', async c => {
        requireAdmin(c);
        const { username, password, role, folders } = await body(c);
        return c.json(await auth.createUser(username, password, role, await grantedFolders(folders ?? [])));
    });

    app.patch('/api/users/:id', async c => {
        requireAdmin(c);
        const { role, password, folders } = await body(c);
        return c.json(await auth.updateUser(Number(c.req.param('id')),
            { role, password, folders: await grantedFolders(folders) }, c.get('user').id));
    });

    app.delete('/api/users/:id', c => {
        requireAdmin(c);
        auth.deleteUser(Number(c.req.param('id')), c.get('user').id);
        return c.json({ ok: true });
    });

    // ---- File operations ----

    app.post('/api/mkdir', async c => {
        const { path, name } = await body(c);
        allow(c, path, 'into');
        return c.json({ path: await ops.mkdir(path, name) });
    });

    app.post('/api/rename', async c => {
        const { path, name } = await body(c);
        allow(c, path, 'change');
        return c.json({ path: await ops.rename(path, name) });
    });

    for (const op of ['move', 'copy'] as const) {
        app.post(`/api/${op}`, async c => {
            const { paths, dest, onConflict = 'ask' } = await body(c);
            allow(c, paths, op === 'move' ? 'change' : 'read');
            allow(c, dest, 'into');
            const result = await ops.transfer(op, paths, dest, conflictPolicy(onConflict));
            return c.json(result, 'conflicts' in result ? 409 : 200);
        });
    }

    // ---- Trash ----

    app.post('/api/delete', async c => {
        const { paths } = await body(c);
        allow(c, paths, 'change');
        const items = await ops.items(paths);
        return c.json({ ids: await trash.delete(items, c.get('user').id) });
    });

    const seesTrashed = (c: Context<Env>) => (originalPath: string) => canSee(access(c), originalPath);

    /** Restoring or deleting for good: changes must be allowed where the item was deleted from. */
    const editsTrashed = (c: Context<Env>) => (originalPath: string) =>
        canEditAt(access(c), originalPath.split('/').slice(0, -1).join('/'));

    /** Trash items are visible to those who can see where they were deleted from. */
    const allowTrashed = (c: Context<Env>, ids: unknown, change = false) => {
        for (const id of Array.isArray(ids) ? ids : [ids]) {
            const original = trash.originalPath(id);
            if (!seesTrashed(c)(original)) throw new HttpError(404, 'Not in the trash');
            if (change && !editsTrashed(c)(original)) throw new HttpError(403, 'You can only view files there');
        }
    };

    app.get('/api/trash', c => c.json(trash.list(seesTrashed(c))));

    app.post('/api/trash/restore', async c => {
        if (config.readOnly) throw new HttpError(403, 'The server is read-only');
        const { ids, onConflict = 'ask' } = await body(c);
        allowTrashed(c, ids, true);
        const result = await trash.restore(ids, conflictPolicy(onConflict));
        return c.json(result, 'conflicts' in result ? 409 : 200);
    });

    app.post('/api/trash/purge', async c => {
        if (config.readOnly) throw new HttpError(403, 'The server is read-only');
        const { ids, all } = await body(c);
        if (all === true) return c.json({ purged: await trash.purgeAll(original => seesTrashed(c)(original) && editsTrashed(c)(original)) });
        allowTrashed(c, ids, true);
        return c.json({ purged: await trash.purge(ids) });
    });

    // Files in the trash can be viewed and downloaded like any other.
    const trashFile = async (c: Context<Env>) => {
        allowTrashed(c, Number(c.req.query('id')));
        const { abs, rel } = await trash.itemPath(Number(c.req.query('id')));
        const stats = await stat(abs).catch(fsError);
        if (!stats.isFile()) throw new HttpError(404, 'Not found');
        return { abs, rel, stats };
    };

    app.get('/api/trash/details', async c => {
        allowTrashed(c, Number(c.req.query('id')));
        const { abs } = await trash.itemPath(Number(c.req.query('id')));
        const stats = await stat(abs).catch(fsError);
        c.header('Cache-Control', 'no-cache');
        return c.json(await detailsOf(abs, stats.isDirectory()));
    });

    for (const variant of ['thumb', 'preview'] as const) {
        app.get(`/api/trash/${variant}`, async c => {
            const file = await trashFile(c);
            if (!canThumbnail(file.abs)) throw new HttpError(415, 'Preview is not available for this file');
            const path = await converter.get(variant, file.abs, file.stats, file.rel, c.req.raw.signal);
            return sendFile(c, path, await stat(path), { type: 'image/webp', cacheControl: 'private, max-age=3600' });
        });
    }

    app.get('/api/trash/file', async c => {
        const file = await trashFile(c);
        const name = basename(file.abs);
        return sendFile(c, file.abs, file.stats, {
            type: mimeOf(name),
            disposition: contentDisposition(c.req.query('download') !== undefined ? 'attachment' : 'inline', name),
            cacheControl: 'no-cache',
            headers: SANDBOX_HEADERS,
        });
    });

    // ---- Cache (admin) ----

    app.get('/api/cache', async c => {
        requireAdmin(c);
        return c.json(await cache.stats());
    });

    app.post('/api/cache/cleanup', async c => {
        requireAdmin(c);
        const { mode } = await body(c);
        if (mode !== 'unused' && mode !== 'all') throw new HttpError(400, 'Invalid mode');
        const result = await cache.cleanup(mode);
        converter.forgetFailures();
        return c.json(result);
    });

    /** A limited user's top level: their folders that still exist, under unique display names. */
    async function grantedRoots(a: Access): Promise<Array<{ path: string; name: string; stats: Stats }>> {
        const roots = rootsOf(a) ?? [];
        const names = rootNames(roots);
        const found = await Promise.all(roots.map(async path => {
            const stats = await stat(join(config.filesRoot, path)).catch(() => null);
            return stats?.isDirectory() ? { path, name: names.get(path)!, stats } : null;
        }));
        return found.filter(r => r !== null);
    }

    const atVirtualRoot = (c: Context<Env>) => isVirtualRoot(access(c), relOf(c.req.query('path') ?? ''));

    app.get('/api/list', async c => {
        c.header('Cache-Control', 'no-cache');
        if (atVirtualRoot(c)) {
            const entries = (await grantedRoots(access(c))).map(r =>
                ({ name: r.name, path: r.path, kind: 'dir', size: 0, mtime: Math.trunc(r.stats.mtimeMs) }) satisfies Entry);
            return c.json({ path: '', entries } satisfies Listing);
        }
        const dir = await target(c, 'dir');
        const dirents = await readdir(dir.abs, { withFileTypes: true }).catch(fsError);
        const visible = dirents.filter(d => !isHidden(d.name));

        const entries = await mapLimit(visible, 32, async (dirent): Promise<Entry | null> => {
            // stat() follows symlinks, so linked folders show up as folders.
            const stats = await stat(join(dir.abs, dirent.name)).catch(() => null);
            if (!stats || !(stats.isFile() || stats.isDirectory())) return null;
            const kind = kindOf(dirent.name, stats.isDirectory());
            const entry: Entry = { name: dirent.name, kind, size: stats.isFile() ? stats.size : 0, mtime: Math.trunc(stats.mtimeMs) };
            if (kind !== 'dir' && canThumbnail(dirent.name)) entry.thumb = true;
            if (kind === 'image' && needsPreview(dirent.name, stats.size)) entry.preview = true;
            return entry;
        });

        c.header('Cache-Control', 'no-cache');
        return c.json({ path: dir.rel, entries: entries.filter(e => e !== null) } satisfies Listing);
    });

    /** True for folders, following symlinks. */
    async function isFolder(parent: string, dirent: { name: string; isDirectory(): boolean; isSymbolicLink(): boolean }) {
        if (dirent.isDirectory()) return true;
        if (!dirent.isSymbolicLink()) return false;
        return (await stat(join(parent, dirent.name)).catch(() => null))?.isDirectory() ?? false;
    }

    /** Stops at the first visible subfolder, so big photo folders cost one directory scan at most. */
    async function hasSubfolders(abs: string): Promise<boolean> {
        const dir = await opendir(abs).catch(() => null);
        if (!dir) return false;
        try {
            for await (const dirent of dir) {
                if (!isHidden(dirent.name) && await isFolder(abs, dirent)) return true;
            }
        } catch {
            // unreadable: treat as a leaf
        }
        return false;
    }

    // Folders only, for the sidebar tree. Cheaper than /api/list: no stat of every file.
    app.get('/api/tree', async c => {
        c.header('Cache-Control', 'no-cache');
        if (atVirtualRoot(c)) {
            const folders = await Promise.all((await grantedRoots(access(c))).map(async r =>
                ({ name: r.name, path: r.path, hasChildren: await hasSubfolders(join(config.filesRoot, r.path)) }) satisfies TreeFolder));
            return c.json({ path: '', folders } satisfies FolderTree);
        }
        const dir = await target(c, 'dir');
        const dirents = await readdir(dir.abs, { withFileTypes: true }).catch(fsError);
        const folders = await mapLimit(dirents.filter(d => !isHidden(d.name)), 16, async (dirent): Promise<TreeFolder | null> => {
            if (!(await isFolder(dir.abs, dirent))) return null;
            return { name: dirent.name, hasChildren: await hasSubfolders(join(dir.abs, dirent.name)) };
        });
        c.header('Cache-Control', 'no-cache');
        return c.json({ path: dir.rel, folders: folders.filter(f => f !== null) } satisfies FolderTree);
    });

    const derived = (variant: Variant) => async (c: Context<Env>) => {
        const file = await target(c, 'file');
        if (!canThumbnail(file.abs)) throw new HttpError(415, 'Preview is not available for this file');
        const path = await converter.get(variant, file.abs, file.stats, file.rel, c.req.raw.signal);
        const stats = await stat(path);
        const versioned = c.req.query('v') === String(Math.trunc(file.stats.mtimeMs));
        return sendFile(c, path, stats, {
            type: 'image/webp',
            // private: behind a login, shared caches (proxies) must not keep these.
            cacheControl: versioned ? 'private, max-age=31536000, immutable' : 'no-cache',
        });
    };
    app.get('/api/thumb', derived('thumb'));
    app.get('/api/preview', derived('preview'));

    /** Dimensions, length, camera data; an unreadable file just has fewer details. */
    async function detailsOf(abs: string, isDir: boolean): Promise<FileInfo> {
        if (isDir) {
            const dirents = await readdir(abs).catch(() => [] as string[]);
            return { items: dirents.filter(name => !isHidden(name)).length };
        }
        const kind = kindOf(basename(abs), false);
        const read = kind === 'image' ? imageInfo : kind === 'video' ? videoInfo : null;
        return read ? await read(abs).catch(() => ({})) : {};
    }

    app.get('/api/details', async c => {
        const item = await target(c, 'any');
        c.header('Cache-Control', 'no-cache');
        return c.json(await detailsOf(item.abs, item.stats.isDirectory()));
    });

    app.get('/api/file', async c => {
        const file = await target(c, 'file');
        const name = basename(file.abs);
        return sendFile(c, file.abs, file.stats, {
            type: mimeOf(name),
            disposition: contentDisposition(c.req.query('download') !== undefined ? 'attachment' : 'inline', name),
            cacheControl: 'no-cache',
            headers: SANDBOX_HEADERS,
        });
    });

    app.all('/api/*', c => c.json({ error: 'Not found' }, 404));

    // Built web UI. Unknown paths get index.html so client-side routes work on reload.
    // Caching: files under /assets/ have a content hash in their name (a new build gets new names),
    // so browsers keep them for a year without asking. Everything else — the page itself, icons,
    // the manifest — is checked with the server each time, so an update shows on the next load.
    // (Set on the finished response: serveStatic's onFound runs too late for that.)
    app.use('/*', async (c, next) => {
        await next();
        if (!c.res.ok || c.req.path.startsWith('/api/')) return;
        c.res.headers.set('Cache-Control', c.req.path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    });
    app.use('/*', serveStatic({ root: config.webRoot }));
    app.get('/*', serveStatic({ root: config.webRoot, path: 'index.html' }));

    /** Background upkeep: expired trash items. Returns a function that stops it. */
    const startMaintenance = () => {
        const run = () => trash.reconcile()
            .then(() => trash.purgeExpired())
            .then(n => { if (n) console.log(`[trash] ${n} expired item(s) deleted`); })
            .catch(err => console.error('[trash] cleanup failed:', err));
        run();
        const timer = setInterval(run, HOUR);
        return () => clearInterval(timer);
    };

    return Object.assign(app, { auth, trash, db, startMaintenance });
}

const conflictPolicy = (value: unknown): ConflictPolicy => {
    if (value !== 'ask' && value !== 'skip' && value !== 'rename') throw new HttpError(400, 'Invalid onConflict');
    return value;
};

const publicUser = ({ id, username, role, createdAt, folders }: User): User => ({ id, username, role, createdAt, folders });

type SendOptions = {
    type: string;
    cacheControl: string;
    disposition?: string;
    headers?: Record<string, string>;
};

function sendFile(c: Context, path: string, stats: Stats, opts: SendOptions): Response {
    const etag = etagOf(stats.size, stats.mtimeMs);
    const headers = new Headers({
        'Accept-Ranges': 'bytes',
        'Cache-Control': opts.cacheControl,
        'ETag': etag,
        'Last-Modified': stats.mtime.toUTCString(),
        ...opts.headers,
    });
    if (isNotModified(c.req.raw.headers, etag, stats.mtime)) {
        return new Response(null, { status: 304, headers });
    }

    headers.set('Content-Type', opts.type);
    if (opts.disposition) headers.set('Content-Disposition', opts.disposition);

    const range = parseRange(c.req.header('Range'), stats.size);
    if (range === 'unsatisfiable') {
        headers.set('Content-Range', `bytes */${stats.size}`);
        return new Response(null, { status: 416, headers });
    }

    const { start, end } = range ?? { start: 0, end: stats.size - 1 };
    headers.set('Content-Length', String(Math.max(0, end - start + 1)));
    if (range) headers.set('Content-Range', `bytes ${start}-${end}/${stats.size}`);

    const body = c.req.method === 'HEAD' || stats.size === 0
        ? null
        : Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream;
    return new Response(body, { status: range ? 206 : 200, headers });
}
