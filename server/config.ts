import { availableParallelism } from 'node:os';
import { parse, resolve, sep } from 'node:path';
import { parseSetupCode } from './setupcode.ts';

type Env = Record<string, string | undefined>;

function env(vars: Env, name: string, fallback?: string): string {
    const value = vars[name] || fallback;
    if (value === undefined || value === '') {
        throw new Error(`Environment variable ${name} is required`);
    }
    return value;
}

function int(vars: Env, name: string, fallback: number): number {
    const raw = vars[name];
    if (raw === undefined || raw === '') return fallback;
    const value = Number.parseInt(raw, 10);
    if (!Number.isFinite(value) || value < 1) {
        throw new Error(`Environment variable ${name} must be a positive integer, got "${raw}"`);
    }
    return value;
}

/** Names that are never shown in listings: OS/NAS service files and folders. */
const DEFAULT_HIDDEN = [
    '@eaDir', // Synology thumbnails
    '#recycle', '#snapshot', // Synology
    '.@__thumb', '@Recycle', '@Recently-Snapshot', // QNAP
    '$RECYCLE.BIN', 'System Volume Information', 'lost+found',
    'Thumbs.db', 'desktop.ini', 'Icon\r',
];

const overlaps = (a: string, b: string) => a === b || a.startsWith(b + sep) || b.startsWith(a + sep);

export function loadConfig(vars: Env = process.env) {
    const filesRoot = resolve(env(vars, 'FILES_ROOT'));
    const cacheRoot = resolve(env(vars, 'CACHE_ROOT'));
    // The cache is wiped by "clear cache": it must never be, or contain, the user's files.
    if (overlaps(filesRoot, cacheRoot)) {
        throw new Error(`CACHE_ROOT (${cacheRoot}) must be outside FILES_ROOT (${filesRoot}) and must not contain it`);
    }
    if (cacheRoot === parse(cacheRoot).root) throw new Error('CACHE_ROOT cannot be the filesystem root');
    // Accounts and the trash index: must survive "clear cache" and must not show up among the files.
    const dataRoot = resolve(env(vars, 'DATA_ROOT'));
    if (overlaps(dataRoot, cacheRoot)) throw new Error(`DATA_ROOT (${dataRoot}) must be outside CACHE_ROOT (${cacheRoot})`);
    if (overlaps(dataRoot, filesRoot)) throw new Error(`DATA_ROOT (${dataRoot}) must be outside FILES_ROOT (${filesRoot})`);

    return {
        /** Root folder that is browsed. Never modified by the app. */
        filesRoot,
        /** Folder for generated thumbnails and previews. */
        cacheRoot,
        /** Database with accounts, sessions, trash index, settings. Back it up. */
        dataRoot,
        /** Disables every change to files (move, copy, rename, delete, new folder, the trash). */
        readOnly: vars.READ_ONLY === 'true',
        /** Protects creating the first administrator: `auto` (generated code), `off`, or the code itself. */
        setupCode: parseSetupCode(env(vars, 'SETUP_CODE')),
        host: env(vars, 'HOST', '0.0.0.0'),
        port: int(vars, 'PORT', 3000),
        /** Max number of simultaneous vips/ffmpeg processes. Keep low on weak NAS CPUs. */
        convertConcurrency: int(vars, 'CONVERT_CONCURRENCY', Math.max(1, Math.min(2, availableParallelism() - 1))),
        /** Show files and folders whose names start with a dot. */
        showDotfiles: vars.SHOW_DOTFILES === 'true',
        hiddenNames: new Set(
            vars.HIDDEN_NAMES !== undefined
                ? vars.HIDDEN_NAMES.split(',').map(s => s.trim()).filter(Boolean)
                : DEFAULT_HIDDEN,
        ),
        /** Where the built web UI lives (production only). */
        webRoot: resolve(env(vars, 'WEB_ROOT', 'dist/web')),

        thumb: { size: 320, quality: 75 },
        preview: { size: 2560, quality: 85 },
    };
}

export type Config = ReturnType<typeof loadConfig>;
