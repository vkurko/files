import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EllipsisVertical, Eraser, Folder, FolderPlus, HardDrive, House, PanelLeft, PencilLine, Info, KeyRound, LoaderCircle, LogOut, RotateCw, Shield, Trash2, UserPlus, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { FolderGrant, Role, User } from '../../../shared/types';
import { ApiError, changePassword, cleanupCache, createUser, deleteUser, fetchCacheStats, fetchUsers, logout, saveSettings, updateUser, type UserAccess } from '../api';
import { t } from '../i18n';
import { useShell } from './AppShell';
import { errorText, FolderPicker } from './dialogs';
import { Menu } from './Header';
import { useInfo, useUser } from '../session';
import { Button, formatSize, Modal, TextField, useToast } from './ui';

export function SettingsPage() {
    const { toggleSidebar } = useShell();
    const isAdmin = useUser().role === 'admin';
    useEffect(() => { document.title = t.settings; }, []);

    return (
        <div className="flex-1 bg-slate-50 dark:bg-slate-950">
            <header className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-slate-900/10 bg-slate-50/90 px-1 backdrop-blur-sm dark:border-white/10 dark:bg-slate-900/90">
                <button
                    type="button"
                    onClick={toggleSidebar}
                    className="grid size-10 place-items-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700"
                    aria-label={t.toggleFolders}
                    title={t.toggleFolders}
                >
                    <PanelLeft className="size-5" />
                </button>
                <h1 className="px-1 font-semibold">{t.settings}</h1>
            </header>
            <main className="mx-auto flex max-w-2xl flex-col gap-4 p-3 pb-12 sm:p-6">
                <AccountSection />
                {isAdmin && <UsersSection />}
                {isAdmin && <TrashSection />}
                {isAdmin && <CacheSection />}
                <AboutSection />
            </main>
        </div>
    );
}

function Section({ icon, title, action, children }: { icon: ReactNode; title: string; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-900/5 sm:p-5 dark:bg-slate-900 dark:ring-white/10">
            <div className="mb-3 flex items-center gap-2">
                <h2 className="flex flex-1 items-center gap-2 font-semibold">
                    <span className="text-slate-500 dark:text-slate-400">{icon}</span>
                    {title}
                </h2>
                {action}
            </div>
            {children}
        </section>
    );
}

function CacheSection() {
    const queryClient = useQueryClient();
    const toast = useToast();
    const [busy, setBusy] = useState<'unused' | 'all' | null>(null);
    const [confirmAll, setConfirmAll] = useState(false);
    const stats = useQuery({ queryKey: ['cache'], queryFn: fetchCacheStats });

    const run = async (mode: 'unused' | 'all') => {
        setBusy(mode);
        try {
            const result = await cleanupCache(mode);
            toast(result.files ? t.cacheCleaned(result.files, formatSize(result.bytes)) : t.cacheNothing);
        } catch (err) {
            toast(errorText(err), 'error');
        } finally {
            setBusy(null);
            await queryClient.invalidateQueries({ queryKey: ['cache'] });
        }
    };

    const rows = stats.data && ([
        [t.cacheThumbs, stats.data.thumb],
        [t.cachePreviews, stats.data.preview],
        ...(stats.data.other.files ? [[t.cacheOther, stats.data.other] as const] : []),
    ] as const);
    const total = stats.data && Object.values(stats.data).reduce((sum, u) => ({ files: sum.files + u.files, bytes: sum.bytes + u.bytes }), { files: 0, bytes: 0 });

    return (
        <Section
            icon={<HardDrive className="size-5" />}
            title={t.cache}
            action={
                <button
                    type="button"
                    onClick={() => stats.refetch()}
                    disabled={stats.isFetching}
                    className="-my-2 -mr-2 grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-60 dark:text-slate-400 dark:hover:bg-slate-800"
                    aria-label={t.refresh}
                    title={t.refresh}
                >
                    <RotateCw className={`size-4 ${stats.isFetching ? 'animate-spin' : ''}`} />
                </button>
            }
        >
            <p className="text-sm text-slate-600 dark:text-slate-400">{t.cacheHint}</p>

            <dl className="my-4 divide-y divide-slate-900/5 rounded-xl bg-slate-50 px-4 text-sm dark:divide-white/5 dark:bg-slate-800/60">
                {stats.isPending ? (
                    <div className="grid h-24 place-items-center text-slate-400"><LoaderCircle className="size-5 animate-spin" /></div>
                ) : stats.isError ? (
                    <p className="py-4 text-slate-500">{t.error}</p>
                ) : (
                    <>
                        {rows!.map(([label, usage]) => <UsageRow key={label} label={label} files={usage.files} bytes={usage.bytes} />)}
                        <UsageRow label={t.cacheTotal} files={total!.files} bytes={total!.bytes} strong />
                    </>
                )}
            </dl>

            <div className="divide-y divide-slate-900/5 dark:divide-white/5">
                <ActionRow hint={t.cacheCleanUnusedHint}>
                    <Button variant="primary" busy={busy === 'unused'} disabled={busy !== null} onClick={() => run('unused')}>
                        {busy === 'unused' ? <LoaderCircle className="size-4 animate-spin" /> : <Eraser className="size-4" />}
                        {t.cacheCleanUnused}
                    </Button>
                </ActionRow>
                <ActionRow hint={t.cacheClearAllHint}>
                    <Button busy={busy === 'all'} disabled={busy !== null} onClick={() => setConfirmAll(true)}>
                        {busy === 'all' ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                        {t.cacheClearAll}
                    </Button>
                </ActionRow>
            </div>

            {confirmAll && (
                <Modal
                    title={t.cacheClearAll}
                    onClose={() => setConfirmAll(false)}
                    footer={<>
                        <Button onClick={() => setConfirmAll(false)}>{t.cancel}</Button>
                        <Button variant="danger" data-autofocus onClick={() => { setConfirmAll(false); run('all'); }}>{t.cacheClearAll}</Button>
                    </>}
                >
                    <p>{t.cacheClearAllConfirm}</p>
                </Modal>
            )}
        </Section>
    );
}

/** Button on the left, its explanation on the right (below it on phones). */
function ActionRow({ hint, children }: { hint: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex shrink-0 items-start sm:w-44">{children}</div>
            <p className="flex-1 text-sm text-slate-600 dark:text-slate-400">{hint}</p>
        </div>
    );
}

function UsageRow({ label, files, bytes, strong }: { label: string; files: number; bytes: number; strong?: boolean }) {
    return (
        <div className={`flex items-baseline gap-3 py-2.5 ${strong ? 'font-semibold' : ''}`}>
            <dt className="min-w-0 flex-1">{label}</dt>
            <dd className="text-slate-500 tabular-nums dark:text-slate-400">{files.toLocaleString()}</dd>
            <dd className="w-20 text-right tabular-nums">{formatSize(bytes)}</dd>
        </div>
    );
}

function AboutSection() {
    const info = useInfo();
    return (
        <Section icon={<Info className="size-5" />} title={t.about}>
            <dl className="text-sm">
                <div className="flex gap-3 py-1">
                    <dt className="text-slate-500 dark:text-slate-400">{t.version}</dt>
                    <dd>{info.data?.version ?? '…'}</dd>
                </div>
            </dl>
            {info.data?.readOnly && <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">{t.readOnlyMode}</p>}
        </Section>
    );
}

const MIN_PASSWORD = 8;

function AccountSection() {
    const user = useUser();
    const queryClient = useQueryClient();
    const toast = useToast();
    const [changing, setChanging] = useState(false);

    return (
        <Section icon={<Shield className="size-5" />} title={t.account}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="min-w-0 flex-1">
                    <span className="font-medium">{user.username}</span>
                    <span className="ml-2 text-sm text-slate-500 dark:text-slate-400">
                        {user.role === 'admin' ? t.roleAdmin : t.roleUser}
                    </span>
                </p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={() => setChanging(true)}><KeyRound className="size-4" />{t.changePassword}</Button>
                <Button onClick={async () => {
                    await logout().catch(() => {});
                    // Drop everything cached for the previous session and load it again.
                    await queryClient.resetQueries();
                }}>
                    <LogOut className="size-4" />{t.signOut}
                </Button>
            </div>
            {changing && <PasswordDialog onClose={() => setChanging(false)} onDone={() => { setChanging(false); toast(t.passwordChanged); }} />}
        </Section>
    );
}

function PasswordDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
    const [current, setCurrent] = useState('');
    const [next, setNext] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const tooShort = next.length > 0 && next.length < MIN_PASSWORD;

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            await changePassword(current, next);
            onDone();
        } catch (err) {
            setError(err instanceof ApiError && err.status === 403 ? t.wrongCurrentPassword : errorText(err));
            setBusy(false);
        }
    };

    return (
        <Modal
            title={t.changePassword}
            onClose={onClose}
            footer={<>
                <Button onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" busy={busy} disabled={!current || next.length < MIN_PASSWORD} onClick={submit}>{t.save}</Button>
            </>}
        >
            <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit(); }}>
                <TextField label={t.currentPassword} type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} />
                <TextField label={t.newPassword} type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)}
                    error={tooShort ? t.passwordTooShort(MIN_PASSWORD) : undefined} />
                {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
                <button type="submit" hidden />
            </form>
        </Modal>
    );
}

type UserDialog = { kind: 'add' } | { kind: 'access'; user: User } | { kind: 'password'; user: User } | { kind: 'delete'; user: User };

function UsersSection() {
    const me = useUser();
    const queryClient = useQueryClient();
    const toast = useToast();
    const users = useQuery({ queryKey: ['users'], queryFn: fetchUsers });
    const [dialog, setDialog] = useState<UserDialog | null>(null);

    const refresh = () => queryClient.invalidateQueries({ queryKey: ['users'] });
    const act = async (fn: () => Promise<unknown>, done: string) => {
        try {
            await fn();
            toast(done);
            setDialog(null);
        } catch (err) {
            toast(errorText(err), 'error');
        } finally {
            await refresh();
        }
    };

    return (
        <Section icon={<Users className="size-5" />} title={t.users}>
            {users.isPending ? (
                <div className="grid h-16 place-items-center text-slate-400"><LoaderCircle className="size-5 animate-spin" /></div>
            ) : users.isError ? (
                <p className="text-slate-500">{t.error}</p>
            ) : (
                <ul className="-mx-2 divide-y divide-slate-900/5 dark:divide-white/5">
                    {users.data.map(user => (
                        <li key={user.id} className="px-2 py-3">
                            <div className="flex items-center gap-2">
                                <p className="min-w-0 flex-1 truncate font-medium">
                                    {user.username}
                                    {user.id === me.id && <span className="ml-1 font-normal text-slate-500"> ({t.you})</span>}
                                </p>
                                <span className="shrink-0 text-sm text-slate-500 dark:text-slate-400">{user.role === 'admin' ? t.roleAdmin : t.roleUser}</span>
                                {user.id !== me.id ? (
                                    <Menu
                                        label={t.more}
                                        icon={<EllipsisVertical className="size-5" />}
                                        items={[
                                            { label: t.resetPassword, icon: <KeyRound className="size-5" />, onClick: () => setDialog({ kind: 'password', user }) },
                                            {
                                                label: user.role === 'admin' ? t.makeUser : t.makeAdmin,
                                                icon: <Shield className="size-5" />,
                                                onClick: () => act(() => updateUser(user.id, { role: user.role === 'admin' ? 'user' : 'admin' }), t.userUpdated),
                                            },
                                            { label: t.deleteUser, icon: <Trash2 className="size-5" />, danger: true, onClick: () => setDialog({ kind: 'delete', user }) },
                                        ]}
                                    />
                                ) : <span className="size-10 shrink-0" />}
                            </div>
                            {user.role === 'admin' ? (
                                <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{t.adminAccess}</p>
                            ) : (
                                <AccessSummary user={user} onEdit={() => setDialog({ kind: 'access', user })} />
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <Button className="mt-3" onClick={() => setDialog({ kind: 'add' })}><UserPlus className="size-4" />{t.addUser}</Button>

            {dialog?.kind === 'add' && (
                <AddUserDialog onClose={() => setDialog(null)} onSubmit={(username, password, role, access) => createUser(username, password, role, access).then(() => { toast(t.userCreated); setDialog(null); refresh(); })} />
            )}
            {dialog?.kind === 'access' && (
                <AccessDialog user={dialog.user} onClose={() => setDialog(null)}
                    onSubmit={access => updateUser(dialog.user.id, access).then(() => { toast(t.userUpdated); setDialog(null); refresh(); })} />
            )}
            {dialog?.kind === 'password' && (
                <SetPasswordDialog user={dialog.user} onClose={() => setDialog(null)}
                    onSubmit={password => updateUser(dialog.user.id, { password }).then(() => { toast(t.userUpdated); setDialog(null); })} />
            )}
            {dialog?.kind === 'delete' && (
                <Modal
                    title={t.deleteUser}
                    onClose={() => setDialog(null)}
                    footer={<>
                        <Button onClick={() => setDialog(null)}>{t.cancel}</Button>
                        <Button variant="danger" data-autofocus onClick={() => act(() => deleteUser(dialog.user.id), t.userDeleted)}>{t.delete}</Button>
                    </>}
                >
                    <p>{t.deleteUserConfirm(dialog.user.username)}</p>
                </Modal>
            )}
        </Section>
    );
}

function SmallButton({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
    return (
        <button type="button" onClick={onClick}
            className={`rounded-lg px-2.5 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800 ${danger ? 'text-red-600 dark:text-red-400' : 'text-slate-700 dark:text-slate-300'}`}>
            {children}
        </button>
    );
}

function AddUserDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (username: string, password: string, role: Role, access?: UserAccess) => Promise<void> }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<Role>('user');
    const [folders, setFolders] = useState<FolderGrant[]>([]);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const tooShort = password.length > 0 && password.length < MIN_PASSWORD;

    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            await onSubmit(username.trim(), password, role, role === 'user' ? { folders: simplifyGrants(folders) } : undefined);
        } catch (err) {
            setError(err instanceof ApiError && err.status === 409 ? t.usernameTaken : errorText(err));
            setBusy(false);
        }
    };

    return (
        <Modal
            title={t.addUser}
            onClose={onClose}
            footer={<>
                <Button onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" busy={busy} disabled={!username.trim() || password.length < MIN_PASSWORD} onClick={submit}>{t.create}</Button>
            </>}
        >
            <form className="flex flex-col gap-4" onSubmit={e => { e.preventDefault(); submit(); }}>
                <TextField label={t.username} value={username} onChange={e => setUsername(e.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} />
                <TextField label={t.password} type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}
                    error={tooShort ? t.passwordTooShort(MIN_PASSWORD) : undefined} />
                <fieldset>
                    <legend className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">{t.role}</legend>
                    <div className="flex gap-2">
                        {(['user', 'admin'] as const).map(r => (
                            <label key={r} className={`flex flex-1 cursor-pointer items-center justify-center rounded-xl border px-3 py-2.5 text-sm sm:rounded-lg sm:py-2 ${role === r ? 'border-blue-500 bg-blue-50 text-blue-800 dark:bg-blue-500/15 dark:text-blue-200' : 'border-slate-300 dark:border-slate-600'}`}>
                                <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="sr-only" />
                                {r === 'admin' ? t.roleAdmin : t.roleUser}
                            </label>
                        ))}
                    </div>
                </fieldset>
                {role === 'user' && <AccessFields grants={folders} onGrants={setFolders} />}
                {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
                <button type="submit" hidden />
            </form>
        </Modal>
    );
}

/** Under a user's name: every folder they see, with its rights, and the button to change them. */
function AccessSummary({ user, onEdit }: { user: User; onEdit: () => void }) {
    const missing = new Set(user.missingFolders);
    return (
        <div className="mt-1.5">
            {user.folders.length === 0 ? (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t.noFoldersYet}</p>
            ) : (
                // Clicking the list opens the editor too.
                <button type="button" onClick={onEdit} className="block w-full rounded-lg text-left hover:bg-slate-50 dark:hover:bg-slate-800/60">
                    <ul className="py-0.5">
                        {user.folders.map(grant => (
                            <li key={grant.path} className="flex items-start gap-2 px-2 py-1 text-sm">
                                {grant.path === ''
                                    ? <House className="mt-px size-4 shrink-0 text-slate-500 dark:text-slate-400" />
                                    : <Folder className="mt-px size-4 shrink-0 text-amber-500" />}
                                <span className="min-w-0 flex-1 break-words">
                                    {grant.path || t.allFiles}
                                    {missing.has(grant.path) && <span className="text-red-600 dark:text-red-400"> ({t.folderMissing})</span>}
                                </span>
                                <span className={`shrink-0 ${grant.canEdit ? 'text-slate-500 dark:text-slate-400' : 'text-amber-700 dark:text-amber-400'}`}>
                                    {grant.canEdit ? t.canChange : t.viewOnly}
                                </span>
                            </li>
                        ))}
                    </ul>
                </button>
            )}
            <SmallButton onClick={onEdit}><PencilLine className="mr-1.5 inline size-4" />{t.editAccess}</SmallButton>
        </div>
    );
}

/** As on the server: one entry per path, without folders inside another one with the same rights. */
function simplifyGrants(grants: FolderGrant[]): FolderGrant[] {
    const all = [...new Map(grants.map(g => [g.path, g.canEdit]))].map(([path, canEdit]) => ({ path, canEdit }))
        .sort((a, b) => a.path.localeCompare(b.path));
    const within = (path: string, root: string) => root === '' || path === root || path.startsWith(root + '/');
    return all.filter(grant => {
        const parent = all.filter(g => g.path !== grant.path && within(grant.path, g.path))
            .sort((a, b) => b.path.length - a.path.length)[0];
        return !parent || parent.canEdit !== grant.canEdit;
    });
}

/** "Can change" or "View only" for one folder. */
function RightsSelect({ value, onChange, label }: { value: boolean; onChange: (canEdit: boolean) => void; label: string }) {
    return (
        <select
            value={value ? 'edit' : 'view'}
            onChange={e => onChange(e.target.value === 'edit')}
            aria-label={label}
            className="h-9 shrink-0 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-600 dark:bg-slate-900"
        >
            <option value="edit">{t.canChange}</option>
            <option value="view">{t.viewOnly}</option>
        </select>
    );
}

/**
 * The folders a user sees and what they may do there: all files or only chosen folders, each
 * with its own rights. Under "All files", chosen folders are exceptions (e.g. all files view
 * only, one folder where changes are allowed).
 */
function AccessFields({ grants, onGrants, missing = [] }: {
    grants: FolderGrant[];
    onGrants: (grants: FolderGrant[]) => void;
    missing?: string[];
}) {
    const [picking, setPicking] = useState(false);
    const allGrant = grants.find(g => g.path === '');
    const folders = grants.filter(g => g.path !== '');
    const setRights = (path: string, canEdit: boolean) => onGrants(grants.map(g => (g.path === path ? { path, canEdit } : g)));

    const option = (all: boolean, label: string) => (
        <label className="flex cursor-pointer items-center gap-3 py-1.5">
            <input type="radio" name="access-scope" checked={!!allGrant === all} className="size-4 shrink-0 accent-blue-600"
                // "All files" starts as view only: the usual reason to pick it.
                onChange={() => onGrants(all ? [{ path: '', canEdit: false }, ...folders] : folders)} />
            <span className="text-sm font-medium">{label}</span>
        </label>
    );

    const row = (icon: ReactNode, grant: FolderGrant, removable: boolean) => (
        <li key={grant.path} className="flex items-center gap-2 py-1.5 pr-1 pl-3">
            {icon}
            <span className="min-w-0 flex-1 truncate text-sm" title={grant.path}>{grant.path || t.allFiles}</span>
            {missing.includes(grant.path) && <span className="shrink-0 text-xs text-red-600 dark:text-red-400">{t.folderMissing}</span>}
            <RightsSelect value={grant.canEdit} onChange={canEdit => setRights(grant.path, canEdit)} label={`${t.access}: ${grant.path || t.allFiles}`} />
            {removable ? (
                <button
                    type="button"
                    onClick={() => onGrants(grants.filter(g => g.path !== grant.path))}
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700"
                    aria-label={`${t.removeFolder}: ${grant.path}`}
                    title={t.removeFolder}
                >
                    <X className="size-4" />
                </button>
            ) : <span className="size-9 shrink-0" />}
        </li>
    );
    const list = 'divide-y divide-slate-900/5 rounded-xl bg-slate-50 dark:divide-white/5 dark:bg-slate-800/60';

    return (
        <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-slate-700 dark:text-slate-300">{t.folders}</legend>
            {option(true, t.allFiles)}
            {option(false, t.onlyChosenFolders)}
            <div className="mt-2 flex flex-col gap-2">
                {allGrant ? (
                    <>
                        <ul className={list}>{row(<House className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />, allGrant, false)}</ul>
                        <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">{t.exceptions}</p>
                        <p className="text-sm text-slate-500 dark:text-slate-400">{t.exceptionsHint}</p>
                    </>
                ) : (
                    <p className="text-sm text-slate-500 dark:text-slate-400">{t.accessHint}</p>
                )}
                {folders.length > 0 && (
                    <ul className={list}>{folders.map(g => row(<Folder className="size-5 shrink-0 text-amber-500" />, g, true))}</ul>
                )}
                {!allGrant && folders.length === 0 && (
                    <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">{t.noFoldersYet}</p>
                )}
                <div>
                    <Button onClick={() => setPicking(true)}><FolderPlus className="size-4" />{t.addFolder}</Button>
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400">{t.viewOnlyHint}</p>
            </div>
            {picking && (
                <FolderPicker
                    title={t.addFolder}
                    start=""
                    confirmLabel={t.choose}
                    excluded={[]}
                    // The top level is "All files", chosen with the option above.
                    isDisabled={dir => dir === '' || grants.some(g => g.path === dir)}
                    onConfirm={async dir => {
                        // Under "All files" a folder is an exception, so it starts with the other rights.
                        onGrants([...grants, { path: dir, canEdit: allGrant ? !allGrant.canEdit : true }]);
                        setPicking(false);
                    }}
                    onClose={() => setPicking(false)}
                />
            )}
        </fieldset>
    );
}

function AccessDialog({ user, onClose, onSubmit }: { user: User; onClose: () => void; onSubmit: (access: UserAccess) => Promise<void> }) {
    const [grants, setGrants] = useState(user.folders);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async () => {
        setBusy(true);
        setError('');
        try {
            await onSubmit({ folders: simplifyGrants(grants) });
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    };
    return (
        <Modal
            title={t.accessOf(user.username)}
            onClose={onClose}
            footer={<>
                <Button onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" busy={busy} onClick={submit}>{t.save}</Button>
            </>}
        >
            <AccessFields grants={grants} onGrants={setGrants} missing={user.missingFolders} />
            {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
        </Modal>
    );
}

function SetPasswordDialog({ user, onClose, onSubmit }: { user: User; onClose: () => void; onSubmit: (password: string) => Promise<void> }) {
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const tooShort = password.length > 0 && password.length < MIN_PASSWORD;
    const submit = async () => {
        setBusy(true);
        try {
            await onSubmit(password);
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    };
    return (
        <Modal
            title={`${t.resetPassword}: ${user.username}`}
            onClose={onClose}
            footer={<>
                <Button onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" busy={busy} disabled={password.length < MIN_PASSWORD} onClick={submit}>{t.save}</Button>
            </>}
        >
            <form onSubmit={e => { e.preventDefault(); submit(); }}>
                <TextField label={t.newPassword} type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}
                    error={tooShort ? t.passwordTooShort(MIN_PASSWORD) : error || undefined} />
            </form>
        </Modal>
    );
}

function TrashSection() {
    const info = useInfo();
    const queryClient = useQueryClient();
    const toast = useToast();
    const [days, setDays] = useState<string | null>(null);
    const current = info.data?.trashRetentionDays;
    const value = days ?? (current !== undefined ? String(current) : '');
    const valid = /^\d{1,4}$/.test(value) && Number(value) <= 3650;

    return (
        <Section icon={<Trash2 className="size-5" />} title={t.trash}>
            <form
                className="flex flex-col items-start gap-1.5"
                onSubmit={async e => {
                    e.preventDefault();
                    try {
                        await saveSettings({ trashRetentionDays: Number(value) });
                        await queryClient.invalidateQueries({ queryKey: ['info'] });
                        setDays(null);
                        toast(t.userUpdated);
                    } catch (err) {
                        toast(errorText(err), 'error');
                    }
                }}
            >
                {/* The field, its unit and Save stay on one line, also on phones. */}
                <label htmlFor="trash-days" className="w-full text-sm font-medium text-slate-700 dark:text-slate-300">{t.trashRetention}</label>
                <div className="flex items-center gap-2">
                    <input
                        id="trash-days"
                        inputMode="numeric"
                        value={value}
                        onChange={e => setDays(e.target.value)}
                        className="w-20 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 sm:rounded-lg sm:py-1.5 dark:border-slate-600 dark:bg-slate-900"
                    />
                    <span className="text-sm text-slate-500 dark:text-slate-400">{t.trashRetentionDays}</span>
                    <Button type="submit" variant="primary" disabled={!valid || Number(value) === current}>{t.save}</Button>
                </div>
            </form>
        </Section>
    );
}
