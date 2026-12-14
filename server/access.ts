import type { FolderGrant, User } from '../shared/types.ts';

/**
 * What a signed-in user may see and change. `grants` null: everything (admins). Otherwise only
 * the granted folders and what is inside them; the most specific grant decides whether a path
 * may be changed. Parents of the granted folders stay hidden.
 */
export type Access = { grants: FolderGrant[] | null };

export function accessOf(user: Pick<User, 'role' | 'folders'>): Access {
    return { grants: user.role === 'admin' ? null : user.folders };
}

/** `rel` is `root` or inside it (relative paths, '/'-separated). */
export const isWithin = (rel: string, root: string) => root === '' || rel === root || rel.startsWith(root + '/');

const parentOf = (rel: string) => rel.split('/').slice(0, -1).join('/');

/** The grant that decides for `rel`: the deepest granted folder containing it. */
export function grantFor(access: Access, rel: string): FolderGrant | undefined {
    if (access.grants === null) return { path: '', canEdit: true };
    let best: FolderGrant | undefined;
    for (const grant of access.grants) {
        if (isWithin(rel, grant.path) && (!best || grant.path.length > best.path.length)) best = grant;
    }
    return best;
}

export const canSee = (access: Access, rel: string) => grantFor(access, rel) !== undefined;

/** Things can be created in `rel`, or changed inside it. */
export const canEditAt = (access: Access, rel: string) => grantFor(access, rel)?.canEdit === true;

/**
 * `rel` itself can be renamed, moved or deleted: changes are allowed both there and in the folder
 * holding it, it isn't a granted folder (those stay where they were given), and it holds no
 * folder granted with other rights.
 */
export function canChange(access: Access, rel: string): boolean {
    if (access.grants === null) return true;
    if (!canEditAt(access, rel) || !canEditAt(access, parentOf(rel))) return false;
    return !access.grants.some(grant => grant.path !== '' && isWithin(grant.path, rel));
}

/** Top-level folders of a limited user: granted folders not inside another one. Null: the real root. */
export function rootsOf(access: Access): string[] | null {
    if (access.grants === null || access.grants.some(g => g.path === '')) return null;
    const paths = access.grants.map(g => g.path);
    return paths.filter(path => !paths.some(other => other !== path && isWithin(path, other)));
}

/** The top level a limited user sees instead of the real root: their folders, side by side. */
export const isVirtualRoot = (access: Access, rel: string) => rel === '' && rootsOf(access) !== null;

/**
 * Sorted, one entry per path (the last wins), without grants that change nothing: inside another
 * grant with the same rights.
 */
export function simplifyGrants(grants: FolderGrant[]): FolderGrant[] {
    const byPath = new Map(grants.map(g => [g.path, g.canEdit]));
    const all = [...byPath].map(([path, canEdit]) => ({ path, canEdit })).sort((a, b) => a.path.localeCompare(b.path));
    return all.filter(grant => {
        const parent = grantFor({ grants: all.filter(g => g.path !== grant.path) }, grant.path);
        return !parent || parent.canEdit !== grant.canEdit;
    });
}

/**
 * Display names for granted folders shown side by side: the folder's own name, or with its parent
 * when two have the same name ("2026 (Family)", "2026 (Work)").
 */
export function rootNames(roots: string[]): Map<string, string> {
    const base = (path: string) => path.split('/').at(-1)!;
    const counts = new Map<string, number>();
    for (const root of roots) counts.set(base(root), (counts.get(base(root)) ?? 0) + 1);
    return new Map(roots.map(root => {
        const name = base(root);
        if (counts.get(name)! < 2) return [root, name];
        const parent = root.split('/').slice(0, -1).join('/');
        return [root, parent ? `${name} (${parent})` : name];
    }));
}
