import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * App data that is not derived from the files: accounts, sessions, the trash index, settings.
 * Unlike the cache this must be backed up. Lives in DATA_ROOT/files.db.
 */
export type Db = DatabaseSync;

/** Each entry upgrades the schema by one version; never edit a released one, append a new one. */
export const MIGRATIONS = [
    `
    CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        username_key TEXT NOT NULL UNIQUE,   -- lower-cased in JS: SQLite's NOCASE only folds ASCII
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
        created_at INTEGER NOT NULL
    );
    CREATE TABLE sessions (
        id TEXT PRIMARY KEY,               -- sha256 of the cookie token; the token itself is never stored
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        user_agent TEXT
    );
    CREATE INDEX sessions_user ON sessions(user_id);
    CREATE TABLE user_folders (            -- what a user (role 'user') sees, and whether they may change it
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        path TEXT NOT NULL,                -- relative to FILES_ROOT; '' = all files
        can_edit INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (user_id, path)
    );
    CREATE TABLE trash (
        id INTEGER PRIMARY KEY AUTOINCREMENT, -- never reused: ids name folders and thumbnail URLs
        base TEXT NOT NULL DEFAULT '',     -- folder holding this item's .trash: '' = FILES_ROOT, or a mounted folder
        original_path TEXT NOT NULL,       -- relative to FILES_ROOT, where it is restored to
        is_dir INTEGER NOT NULL,
        size INTEGER NOT NULL,
        deleted_at INTEGER NOT NULL,
        deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    `,
];

export function openDb(dataRoot: string): Db {
    mkdirSync(dataRoot, { recursive: true });
    const db = new DatabaseSync(join(dataRoot, 'files.db'));
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrate(db);
    return db;
}

function migrate(db: Db) {
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    for (let v = version; v < MIGRATIONS.length; v++) {
        transaction(db, () => {
            db.exec(MIGRATIONS[v]);
            db.exec(`PRAGMA user_version = ${v + 1}`);
        });
    }
}

/** Runs `fn` atomically. node:sqlite is synchronous, so nothing else runs in between. */
export function transaction<T>(db: Db, fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
        const result = fn();
        db.exec('COMMIT');
        return result;
    } catch (err) {
        db.exec('ROLLBACK');
        throw err;
    }
}

export function getSetting(db: Db, key: string): string | undefined {
    return (db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined)?.value;
}

export function setSetting(db: Db, key: string, value: string) {
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
