import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FolderGrant, Role, User } from '../shared/types.ts';
import { transaction, type Db } from './db.ts';
import { HttpError } from './paths.ts';
import { simplifyGrants } from './access.ts';
import type { SetupCode } from './setupcode.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

// ~16 MB and ~50 ms per hash on a small NAS CPU: slow for brute force, fine for a login.
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 32;

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const hash = await scryptAsync(password, salt, KEY_LEN, SCRYPT);
    return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
    const [scheme, n, r, p, salt, hash] = stored.split('$');
    if (scheme !== 'scrypt') return false;
    const expected = Buffer.from(hash, 'base64');
    const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length,
        { N: Number(n), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem });
    return timingSafeEqual(actual, expected);
}

export const MIN_PASSWORD = 8;

export function checkPassword(password: unknown): string {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
        throw new HttpError(400, `Password must be at least ${MIN_PASSWORD} characters`);
    }
    if (password.length > 1024) throw new HttpError(400, 'Password is too long');
    return password;
}

export function checkUsername(username: unknown): string {
    if (typeof username !== 'string') throw new HttpError(400, 'Username is required');
    const name = username.trim();
    if (!/^[\p{L}\p{N}._@-]{1,64}$/u.test(name)) {
        throw new HttpError(400, 'Username may contain letters, digits and . _ @ - (up to 64)');
    }
    return name;
}

export function checkRole(role: unknown): Role {
    if (role !== 'admin' && role !== 'user') throw new HttpError(400, 'Invalid role');
    return role;
}

/** Usernames are unique and matched ignoring case in any alphabet (Мама = мама). */
const usernameKey = (name: string) => name.normalize('NFC').toLocaleLowerCase();

const SESSION_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

type UserRow = { id: number; username: string; password_hash: string; role: Role; created_at: number };

/** `[{ path, canEdit }]` from a request; paths are normalised and checked by the caller. */
export function checkGrants(folders: unknown): FolderGrant[] {
    const valid = Array.isArray(folders) && folders.every(f =>
        f && typeof f === 'object' && typeof f.path === 'string' && typeof f.canEdit === 'boolean');
    if (!valid) throw new HttpError(400, 'Invalid folders');
    return simplifyGrants((folders as FolderGrant[]).map(({ path, canEdit }) => ({ path, canEdit })));
}

/** Accounts and sessions. The session cookie holds a random token; the database only its hash. */
export class Auth {
    private readonly db: Db;
    readonly setupCode: SetupCode;
    /** Failed logins and setup attempts per client, to slow down guessing. */
    private readonly failures = new Map<string, { count: number; until: number }>();
    constructor(db: Db, setupCode: SetupCode) {
        this.db = db;
        this.setupCode = setupCode;
        if (this.hasUsers()) setupCode.discard();
        else setupCode.generated();
    }

    private checkNotLimited(key: string) {
        const failure = this.failures.get(key);
        if (failure && failure.until > Date.now()) throw new HttpError(429, 'Too many attempts, try again later');
    }

    private recordFailure(key: string) {
        const count = (this.failures.get(key)?.count ?? 0) + 1;
        // 5 free attempts, then 1 min, 2 min, 4 min… capped at an hour.
        const delay = count < 5 ? 0 : Math.min(60, 2 ** (count - 5)) * 60_000;
        this.failures.set(key, { count, until: Date.now() + delay });
    }

    private toUser(row: UserRow): User {
        const folders = (this.db.prepare('SELECT path, can_edit FROM user_folders WHERE user_id = ? ORDER BY path').all(row.id) as Array<{ path: string; can_edit: number }>)
            .map(r => ({ path: r.path, canEdit: r.can_edit === 1 }));
        return { id: row.id, username: row.username, role: row.role, createdAt: row.created_at, folders };
    }

    private setFolders(userId: number, folders: FolderGrant[]) {
        this.db.prepare('DELETE FROM user_folders WHERE user_id = ?').run(userId);
        const insert = this.db.prepare('INSERT INTO user_folders (user_id, path, can_edit) VALUES (?, ?, ?)');
        for (const folder of folders) insert.run(userId, folder.path, folder.canEdit ? 1 : 0);
    }

    hasUsers(): boolean {
        return this.db.prepare('SELECT 1 FROM users LIMIT 1').get() !== undefined;
    }

    /** Creates the first admin, if the setup code (SETUP_CODE) matches; afterwards it is refused. */
    async setup(username: unknown, password: unknown, code: unknown, client: string): Promise<User> {
        if (this.hasUsers()) throw new HttpError(403, 'Setup is already complete');
        const key = `setup|${client}`;
        this.checkNotLimited(key);
        if (!this.setupCode.matches(code)) {
            this.recordFailure(key);
            throw new HttpError(403, 'Wrong setup code');
        }
        const name = checkUsername(username);
        const hash = await hashPassword(checkPassword(password));
        // Check and insert in one transaction: two simultaneous requests cannot both create an admin.
        const user = transaction(this.db, () => {
            if (this.hasUsers()) throw new HttpError(403, 'Setup is already complete');
            return this.insertUser(name, hash, 'admin', []);
        });
        this.failures.delete(key);
        this.setupCode.discard();
        return user;
    }

    private insertUser(username: string, hash: string, role: Role, folders: FolderGrant[]): User {
        // Called inside a transaction (setup, createUser): the user and their folders appear together.
        try {
            const { lastInsertRowid } = this.db.prepare(
                'INSERT INTO users (username, username_key, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
            ).run(username, usernameKey(username), hash, role, Date.now());
            const id = Number(lastInsertRowid);
            this.setFolders(id, folders);
            return this.toUser(this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow);
        } catch (err) {
            if (String(err).includes('UNIQUE')) throw new HttpError(409, 'This username is taken');
            throw err;
        }
    }

    async login(username: unknown, password: unknown, client: string, userAgent?: string): Promise<{ user: User; token: string }> {
        const key = `${client}|${usernameKey(String(username).trim())}`;
        this.checkNotLimited(key);

        const row = typeof username === 'string'
            ? this.db.prepare('SELECT * FROM users WHERE username_key = ?').get(usernameKey(username.trim())) as UserRow | undefined
            : undefined;
        // Hash even for unknown users so response time does not reveal which usernames exist.
        const ok = await verifyPassword(String(password ?? ''), row?.password_hash ?? DUMMY_HASH);
        if (!row || !ok) {
            this.recordFailure(key);
            throw new HttpError(401, 'Wrong username or password');
        }
        this.failures.delete(key);
        return { user: this.toUser(row), token: this.createSession(row.id, userAgent) };
    }

    createSession(userId: number, userAgent?: string): string {
        const token = randomBytes(32).toString('base64url');
        const now = Date.now();
        this.db.prepare('INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
            .run(sha256(token), userId, now, now, now + SESSION_DAYS * DAY, userAgent?.slice(0, 300) ?? null);
        return token;
    }

    /** The user behind a session cookie; extends the session while it is being used. */
    userBySession(token: string | undefined): (User & { sessionId: string }) | null {
        if (!token) return null;
        const id = sha256(token);
        const row = this.db.prepare(`
            SELECT u.*, s.expires_at, s.last_seen_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?
        `).get(id) as (UserRow & { expires_at: number; last_seen_at: number }) | undefined;
        if (!row) return null;
        const now = Date.now();
        if (row.expires_at < now) {
            this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
            return null;
        }
        if (now - row.last_seen_at > 60 * 60 * 1000) {
            this.db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(now, now + SESSION_DAYS * DAY, id);
        }
        return { ...this.toUser(row), sessionId: id };
    }

    logout(sessionId: string) {
        this.db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
    }

    async changePassword(userId: number, current: unknown, next: unknown, keepSession: string) {
        const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow;
        if (!(await verifyPassword(String(current ?? ''), row.password_hash))) throw new HttpError(403, 'Current password is wrong');
        const hash = await hashPassword(checkPassword(next));
        this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, userId);
        // Anyone else signed in with the old password is signed out.
        this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepSession);
    }

    // ---- Administration ----

    listUsers(): User[] {
        return (this.db.prepare('SELECT * FROM users ORDER BY username').all() as UserRow[]).map(row => this.toUser(row));
    }

    /** `folders` are checked by the caller (they must exist); default: none, so nothing is visible. */
    async createUser(username: unknown, password: unknown, role: unknown, folders: FolderGrant[] = []): Promise<User> {
        const name = checkUsername(username);
        const hash = await hashPassword(checkPassword(password));
        return transaction(this.db, () => this.insertUser(name, hash, checkRole(role), folders));
    }

    async updateUser(id: number, changes: { role?: unknown; password?: unknown; folders?: FolderGrant[] }, actingUserId: number): Promise<User> {
        const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
        if (!row) throw new HttpError(404, 'User not found');
        // Your own password changes only with the current one (changePassword), never from the user list.
        if (changes.password !== undefined && id === actingUserId) {
            throw new HttpError(403, 'Change your own password in your account settings');
        }
        const hash = changes.password !== undefined ? await hashPassword(checkPassword(changes.password)) : undefined;
        return transaction(this.db, () => {
            if (changes.role !== undefined) {
                const role = checkRole(changes.role);
                if (role !== 'admin' && row.role === 'admin') this.assertAnotherAdmin(id);
                this.db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
            }
            if (changes.folders !== undefined) this.setFolders(id, changes.folders);
            if (hash) {
                this.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
                // A reset password signs the user out everywhere.
                this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
            }
            return this.toUser(this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow);
        });
    }

    deleteUser(id: number, actingUserId: number) {
        if (id === actingUserId) throw new HttpError(400, 'You cannot delete yourself');
        transaction(this.db, () => {
            const row = this.db.prepare('SELECT role FROM users WHERE id = ?').get(id) as { role: Role } | undefined;
            if (!row) throw new HttpError(404, 'User not found');
            if (row.role === 'admin') this.assertAnotherAdmin(id);
            this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
        });
    }

    private assertAnotherAdmin(exceptId: number) {
        const other = this.db.prepare("SELECT 1 FROM users WHERE role = 'admin' AND id != ? LIMIT 1").get(exceptId);
        if (!other) throw new HttpError(400, 'There must be at least one admin');
    }
}

// A valid hash of a random password, used to keep login timing constant for unknown usernames.
const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));
