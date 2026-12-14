import type { FolderGrant } from '../../shared/types';
import { useInfo, useUser } from './session';
import { t } from './i18n';

/** One step of a folder's path as the user sees it: its route path and the name to show. */
export type Level = { path: string; name: string };

// The same rules as the server's (server/access.ts), which is what actually enforces them.
const isWithin = (path: string, root: string) => root === '' || path === root || path.startsWith(root + '/');
const nameOf = (path: string) => path.split('/').at(-1) ?? '';
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** The grant that decides for `path`: the deepest granted folder containing it. */
function grantFor(grants: FolderGrant[], path: string): FolderGrant | undefined {
    let best: FolderGrant | undefined;
    for (const grant of grants) {
        if (isWithin(path, grant.path) && (!best || grant.path.length > best.path.length)) best = grant;
    }
    return best;
}

/** As on the server: a granted folder's own name, or with its parent when two share a name. */
function rootName(root: string, roots: string[]): string {
    const name = nameOf(root);
    if (roots.filter(r => nameOf(r) === name).length < 2) return name;
    const parent = parentOf(root);
    return parent ? `${name} (${parent})` : name;
}

export type Access = {
    /** null: the real root; otherwise the folders a limited user sees at their top level. */
    roots: string[] | null;
    /** Where "All files" leads: the root, or a limited user's only folder. */
    home: string;
    /** Things can be created in this folder, or changed inside it. */
    canEditAt: (path: string) => boolean;
    /** This file or folder itself can be renamed, moved or deleted. */
    canChange: (path: string) => boolean;
    /** There is at least one folder where changes are allowed (e.g. somewhere to copy to). */
    canEditSomewhere: boolean;
    /** The path from "All files" down to `path`; parents of a user's folders are left out. */
    levels: (path: string) => Level[];
    /** The folder above, as the user sees it; null at the top. */
    up: (path: string) => string | null;
    /** The top level of a limited user with several folders: lists them, can't hold anything. */
    isVirtual: (path: string) => boolean;
};

export function useAccess(): Access {
    const user = useUser();
    const info = useInfo();
    const serverReadOnly = info.data?.readOnly ?? true;
    const grants = user.role === 'admin' ? null : user.folders;

    let roots: string[] | null = null;
    if (grants && !grants.some(g => g.path === '')) {
        const paths = grants.map(g => g.path);
        roots = paths.filter(path => !paths.some(other => other !== path && isWithin(path, other)));
    }
    const home = roots?.length === 1 ? roots[0] : '';
    const isVirtual = (path: string) => roots !== null && roots.length !== 1 && path === '';

    const canEditAt = (path: string) =>
        !serverReadOnly && !isVirtual(path) && (grants === null || grantFor(grants, path)?.canEdit === true);

    const levels = (path: string): Level[] => {
        const parts = (from: string) => {
            const rest = path.slice(from.length).split('/').filter(Boolean);
            return rest.map((name, i) => ({ path: [from, ...rest.slice(0, i + 1)].filter(Boolean).join('/'), name }));
        };
        if (roots === null) return [{ path: '', name: t.allFiles }, ...parts('')];
        const root = roots.filter(r => isWithin(path, r)).sort((a, b) => b.length - a.length)[0];
        if (root === undefined) return [{ path: home, name: t.allFiles }];
        if (roots.length === 1) return [{ path: root, name: t.allFiles }, ...parts(root)];
        return [{ path: '', name: t.allFiles }, { path: root, name: rootName(root, roots) }, ...parts(root)];
    };

    return {
        roots,
        home,
        canEditAt,
        canChange: path => canEditAt(path) && canEditAt(parentOf(path))
            && (grants === null || !grants.some(g => g.path !== '' && isWithin(g.path, path))),
        canEditSomewhere: !serverReadOnly && (grants === null || grants.some(g => g.canEdit)),
        levels,
        up: path => {
            const all = levels(path);
            return all.length > 1 ? all[all.length - 2].path : null;
        },
        isVirtual,
    };
}
