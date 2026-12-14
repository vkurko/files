import type { FolderGrant, CacheStats, CleanupResult, ConflictPolicy, Entry, FileInfo, FolderTree, Listing, Role, ServerInfo, Session, TransferResponse, TrashItem, User } from '../../shared/types';

export class ApiError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.status = status;
    }
}

/** Fired when the server says the session is gone; the app then shows the sign-in page. */
export const UNAUTHORIZED_EVENT = 'files:unauthorized';

async function request<T>(url: string, init: RequestInit = {}, accept: number[] = []): Promise<T> {
    const res = await fetch(url, init);
    const json = await res.json().catch(() => null);
    if (!res.ok && !accept.includes(res.status)) {
        if (res.status === 401 && !url.startsWith('/api/login')) window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
        throw new ApiError(res.status, (json as { error?: string } | null)?.error ?? res.statusText);
    }
    return json as T;
}

const getJson = <T>(url: string, signal?: AbortSignal) => request<T>(url, { signal });

const sendJson = <T>(method: string, url: string, body: unknown, accept: number[] = []) =>
    request<T>(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, accept);

const postJson = <T>(url: string, body: unknown, accept: number[] = []) => sendJson<T>('POST', url, body, accept);

// ---- Session ----

export const fetchSession = () => getJson<Session>('/api/session');
export const login = (username: string, password: string) => postJson<{ user: User }>('/api/login', { username, password });
export const logout = () => postJson('/api/logout', {});
export const setup = (username: string, password: string, code: string) =>
    postJson<{ user: User }>('/api/setup', { username, password, code });
export const changePassword = (current: string, password: string) => postJson('/api/password', { current, password });

// ---- Users (admin) ----

export const fetchUsers = () => getJson<User[]>('/api/users');
export type UserAccess = { folders: FolderGrant[] };
export const createUser = (username: string, password: string, role: Role, access?: UserAccess) =>
    postJson<User>('/api/users', { username, password, role, ...access });
export const updateUser = (id: number, changes: { role?: Role; password?: string } & Partial<UserAccess>) =>
    sendJson<User>('PATCH', `/api/users/${id}`, changes);
export const deleteUser = (id: number) => sendJson('DELETE', `/api/users/${id}`, {});

export const saveSettings = (settings: { trashRetentionDays?: number }) => sendJson('PUT', '/api/settings', settings);

// ---- Trash ----

export const deleteItems = (paths: string[]) => postJson<{ ids: number[] }>('/api/delete', { paths });
export const fetchTrash = () => getJson<TrashItem[]>('/api/trash');
export const restoreItems = (ids: number[], onConflict: ConflictPolicy) =>
    postJson<{ conflicts: string[] } | { restored: string[] }>('/api/trash/restore', { ids, onConflict }, [409]);
export const purgeItems = (ids: number[]) => postJson<{ purged: number }>('/api/trash/purge', { ids });
export const emptyTrash = () => postJson<{ purged: number }>('/api/trash/purge', { all: true });

export const fetchInfo = () => getJson<ServerInfo>('/api/info');

export const createFolder = (path: string, name: string) => postJson<{ path: string }>('/api/mkdir', { path, name });

export const renameItem = (path: string, name: string) => postJson<{ path: string }>('/api/rename', { path, name });

/** 409 carries the conflicting names when `onConflict` is `ask`. */
export const transfer = (op: 'move' | 'copy', paths: string[], dest: string, onConflict: ConflictPolicy) =>
    postJson<TransferResponse>(`/api/${op}`, { paths, dest, onConflict }, [409]);

export const fetchCacheStats = () => getJson<CacheStats>('/api/cache');

export const cleanupCache = (mode: 'unused' | 'all') => postJson<CleanupResult>('/api/cache/cleanup', { mode });

export const fetchListing = (path: string, signal?: AbortSignal) =>
    getJson<Listing>(`/api/list?path=${encodeURIComponent(path)}`, signal);

export const fetchTree = (path: string, signal?: AbortSignal) =>
    getJson<FolderTree>(`/api/tree?path=${encodeURIComponent(path)}`, signal);

export const fetchDetails = (path: string, signal?: AbortSignal) =>
    getJson<FileInfo>(`/api/details?path=${encodeURIComponent(path)}`, signal);

export const fetchTrashDetails = (id: number, signal?: AbortSignal) =>
    getJson<FileInfo>(`/api/trash/details?id=${id}`, signal);

export const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

export const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');

export const nameOf = (path: string) => path.split('/').at(-1) ?? '';

const q = (path: string) => encodeURIComponent(path);

export const urls = {
    thumb: (path: string, e: Entry) => `/api/thumb?path=${q(path)}&v=${e.mtime}`,
    preview: (path: string, e: Entry) => `/api/preview?path=${q(path)}&v=${e.mtime}`,
    file: (path: string) => `/api/file?path=${q(path)}`,
    download: (path: string) => `/api/file?path=${q(path)}&download`,
    trashThumb: (item: { id: number; deletedAt: number }) => `/api/trash/thumb?id=${item.id}&v=${item.deletedAt}`,
    trashPreview: (item: { id: number; deletedAt: number }) => `/api/trash/preview?id=${item.id}&v=${item.deletedAt}`,
    trashFile: (id: number) => `/api/trash/file?id=${id}`,
    trashDownload: (id: number) => `/api/trash/file?id=${id}&download`,
    /** Client route of a folder; each segment is encoded so names with #, ?, % work. */
    folder: (path: string) => '/browse/' + path.split('/').filter(Boolean).map(encodeURIComponent).join('/'),
};
