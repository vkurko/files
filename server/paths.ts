import { isAbsolute, relative, resolve, sep } from 'node:path';

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 415 | 429 | 500;

export class HttpError extends Error {
    readonly status: ErrorStatus;

    constructor(status: ErrorStatus, message: string) {
        super(message);
        this.status = status;
    }
}

/**
 * Resolves a user-supplied relative path inside `root`.
 * Rejects anything that escapes the root, including sibling folders that merely
 * share a prefix (e.g. `/photos-cache` next to `/photos`).
 */
export function resolveInside(root: string, userPath: string): string {
    if (userPath.includes('\0')) {
        throw new HttpError(400, 'Invalid path');
    }
    const abs = resolve(root, '.' + sep + userPath);
    const rel = relative(root, abs);
    if (rel === '') return root;
    if (rel === '..' || rel.startsWith('..' + sep) || isAbsolute(rel)) {
        throw new HttpError(403, 'Path is outside of the files root');
    }
    return abs;
}

/** Normalised relative path (forward slashes, no leading/trailing slash). */
export function toRelative(root: string, abs: string): string {
    return relative(root, abs).split(sep).join('/');
}
