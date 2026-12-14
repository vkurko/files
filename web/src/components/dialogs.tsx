import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowUp, ChevronRight, Folder, FolderPlus, House, LoaderCircle } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ApiError, createFolder, fetchTree, join, nameOf } from '../api';
import { useAccess, type Level } from '../access';
import { lang, t } from '../i18n';
import { PathTitle } from './PathTitle';
import { Button, Modal } from './ui';

const extOf = (name: string) => {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

export function errorText(err: unknown): string {
    if (err instanceof ApiError) {
        if (err.status === 409) return t.nameTaken;
        return err.message;
    }
    return t.error;
}

/** Asks for a name; for files the part before the extension is pre-selected, as in desktop file managers. */
export function NameDialog({ title, initial = '', submitLabel, isFile = false, onSubmit, onClose }: {
    title: string;
    initial?: string;
    submitLabel: string;
    isFile?: boolean;
    onSubmit: (name: string) => Promise<void>;
    onClose: () => void;
}) {
    const [name, setName] = useState(initial);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    // Changing a file's extension can make it unopenable: the first submit only warns.
    const [extWarned, setExtWarned] = useState('');
    const extChanged = isFile && initial !== '' && extOf(name.trim()) !== extOf(initial);

    const submit = async (e?: FormEvent) => {
        e?.preventDefault();
        if (!name.trim() || busy) return;
        if (extChanged && extWarned !== name.trim()) {
            setExtWarned(name.trim());
            return;
        }
        setBusy(true);
        setError('');
        try {
            await onSubmit(name.trim());
            onClose();
        } catch (err) {
            setError(errorText(err));
            setBusy(false);
        }
    };

    return (
        <Modal
            title={title}
            onClose={onClose}
            footer={<>
                <Button onClick={onClose}>{t.cancel}</Button>
                <Button variant="primary" busy={busy} disabled={!name.trim() || name.trim() === initial} onClick={() => submit()}>{submitLabel}</Button>
            </>}
        >
            <form onSubmit={submit}>
                <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    onFocus={e => {
                        const dot = isFile ? e.target.value.lastIndexOf('.') : -1;
                        e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
                    }}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 sm:rounded-lg sm:py-2 dark:border-slate-600 dark:bg-slate-900"
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    enterKeyHint="done"
                />
                {extChanged && extWarned === name.trim() && (
                    <p className="mt-2 text-sm text-amber-700 dark:text-amber-400">
                        {t.extensionWarning(extOf(initial), extOf(name.trim()))}
                    </p>
                )}
                {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
            </form>
        </Modal>
    );
}

const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });

/**
 * Folder-only browser for picking a destination. Folders being moved (and everything in them)
 * cannot be entered; the confirm button acts on the folder being shown.
 */
export function FolderPicker({ title, top, start, confirmLabel, excluded, isDisabled, writableOnly = false, onConfirm, onClose }: {
    title: string;
    /** Shown above the folder path, e.g. the move/copy switch. */
    top?: ReactNode;
    start: string;
    confirmLabel: string;
    /** Paths of selected folders: they and their contents are not valid destinations. */
    excluded: string[];
    /** Extra rule for the confirm button (e.g. "already there"). */
    isDisabled?: (dir: string) => boolean;
    /** Only folders where the user may change things can be chosen (move/copy destinations). */
    writableOnly?: boolean;
    onConfirm: (dir: string) => Promise<void>;
    onClose: () => void;
}) {
    const access = useAccess();
    const [dir, setDir] = useState(start);
    const [creating, setCreating] = useState(false);
    const virtual = access.isVirtual(dir);
    const up = access.up(dir);
    const levels = access.levels(dir);
    const [busy, setBusy] = useState(false);
    const queryClient = useQueryClient();

    const { data, isPending, isError } = useQuery({
        queryKey: ['tree', dir],
        queryFn: ({ signal }) => fetchTree(dir, signal),
        staleTime: 10_000,
    });

    const blocked = (path: string) => excluded.some(ex => path === ex || path.startsWith(ex + '/'));
    const disabled = virtual || blocked(dir) || (writableOnly && !access.canEditAt(dir)) || (isDisabled?.(dir) ?? false);
    const folders = data?.folders.toSorted((a, b) => collator.compare(a.name, b.name)) ?? [];

    return (
        <>
            <Modal
                title={title}
                onClose={onClose}
                tall
                footer={<>
                    <Button onClick={onClose}>{t.cancel}</Button>
                    <Button
                        variant="primary"
                        busy={busy}
                        disabled={disabled}
                        data-autofocus
                        onClick={async () => {
                            setBusy(true);
                            try {
                                await onConfirm(dir);
                            } finally {
                                setBusy(false);
                            }
                        }}
                    >
                        {confirmLabel}
                    </Button>
                </>}
            >
                <div className="sticky top-0 z-10 -mx-5 mb-1 bg-white px-3 pb-2 dark:bg-slate-800">
                    <div className="relative">
                    {top}
                    <div className="flex items-center gap-1">
                    <button
                        type="button"
                        disabled={up === null}
                        onClick={() => { if (up !== null) setDir(up); }}
                        className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-700"
                        aria-label={t.up}
                        title={t.up}
                    >
                        <ArrowUp className="size-5" />
                    </button>
                    {/* Phones: the folder's name, which opens its path; wider screens: the path itself */}
                    <PathTitle levels={levels} onGo={setDir} menuClassName="absolute inset-x-2 top-full" />
                    <div className="hidden min-w-0 flex-1 items-center sm:flex">
                        <PathTrail levels={levels} onGo={setDir} />
                    </div>
                    <button
                        type="button"
                        onClick={() => setCreating(true)}
                        disabled={!access.canEditAt(dir)}
                        className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-slate-700"
                        aria-label={t.newFolder}
                        title={t.newFolder}
                    >
                        <FolderPlus className="size-5" />
                    </button>
                    </div>
                    </div>
                </div>
                {isPending ? (
                    <div className="grid h-24 place-items-center text-slate-400"><LoaderCircle className="size-5 animate-spin" /></div>
                ) : isError ? (
                    <p className="py-6 text-center text-slate-500">{t.error}</p>
                ) : folders.length === 0 ? (
                    <p className="py-6 text-center text-slate-500 dark:text-slate-400">{t.noSubfolders}</p>
                ) : (
                    <ul className="-mx-2">
                        {folders.map(folder => {
                            const path = folder.path ?? join(dir, folder.name);
                            const off = blocked(path);
                            return (
                                <li key={path}>
                                    <button
                                        type="button"
                                        disabled={off}
                                        onClick={() => setDir(path)}
                                        className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-left hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent sm:min-h-9 dark:hover:bg-slate-700"
                                    >
                                        <Folder className="size-5 shrink-0 text-amber-500" />
                                        <span className="truncate">{folder.name}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Modal>
            {creating && (
                <NameDialog
                    title={t.newFolder}
                    initial=""
                    submitLabel={t.create}
                    onClose={() => setCreating(false)}
                    onSubmit={async name => {
                        const created = await createFolder(dir, name);
                        await queryClient.invalidateQueries({ queryKey: ['tree'] });
                        await queryClient.invalidateQueries({ queryKey: ['list'] });
                        setDir(created.path);
                    }}
                />
            )}
        </>
    );
}

/** The picker's path: the root (house) and each folder of it, any of them one tap away. */
function PathTrail({ levels, onGo }: { levels: Level[]; onGo: (dir: string) => void }) {
    const [home, ...trail] = levels;
    const dir = levels.at(-1)!.path;
    const ref = useRef<HTMLDivElement>(null);
    // Keep the current folder (the end of the path) in view.
    useLayoutEffect(() => {
        if (ref.current) ref.current.scrollLeft = ref.current.scrollWidth;
    }, [dir]);
    const crumb = 'shrink-0 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700';
    return (
        <>
        {/* The root stays in place; only the folders after it scroll. */}
        <button type="button" onClick={() => onGo(home.path)} className={`${crumb} grid size-10 place-items-center`} aria-label={t.allFiles} title={t.allFiles}>
            <House className="size-5" />
        </button>
        <div ref={ref} className="flex min-w-0 flex-1 items-center overflow-x-auto text-sm font-semibold whitespace-nowrap [scrollbar-width:none]">
            {trail.map((level, i) => {
                const last = i === trail.length - 1;
                return (
                    <span key={level.path} className="flex shrink-0 items-center">
                        <ChevronRight className="size-4 shrink-0 text-slate-400" />
                        <button
                            type="button"
                            onClick={() => onGo(level.path)}
                            className={`${crumb} px-1.5 py-2.5 ${last ? 'text-slate-950 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}
                            aria-current={last ? 'location' : undefined}
                        >
                            {level.name}
                        </button>
                    </span>
                );
            })}
        </div>
        </>
    );
}

/** Move or copy: one dialog, with the choice between them at the top. */
export function TransferDialog({ initialOp, count, start, excluded, onConfirm, onClose }: {
    initialOp: 'move' | 'copy';
    count: number;
    start: string;
    excluded: string[];
    onConfirm: (op: 'move' | 'copy', dest: string) => Promise<void>;
    onClose: () => void;
}) {
    const [op, setOp] = useState(initialOp);
    const option = (value: 'move' | 'copy', label: string) => (
        <button
            type="button"
            onClick={() => setOp(value)}
            aria-pressed={op === value}
            className="min-h-10 flex-1 rounded-lg text-sm font-medium text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm sm:min-h-8 dark:text-slate-300 dark:aria-pressed:bg-slate-600 dark:aria-pressed:text-white"
        >
            {label}
        </button>
    );
    return (
        <FolderPicker
            title={(op === 'move' ? t.moveTo : t.copyTo)(count)}
            top={(
                <div className="mx-2 mb-2 flex rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
                    {option('move', t.move)}
                    {option('copy', t.copy)}
                </div>
            )}
            start={start}
            confirmLabel={op === 'move' ? t.moveHere : t.copyHere}
            excluded={excluded}
            writableOnly
            // Moving into the folder the items are already in would do nothing.
            isDisabled={dir => op === 'move' && dir === start}
            onConfirm={dest => onConfirm(op, dest)}
            onClose={onClose}
        />
    );
}

export function ConflictDialog({ names, folder, onChoose }: {
    names: string[];
    folder: string;
    onChoose: (choice: 'skip' | 'rename' | null) => void;
}) {
    return (
        <Modal
            title={t.conflictTitle}
            onClose={() => onChoose(null)}
            footer={<>
                <Button onClick={() => onChoose(null)}>{t.cancel}</Button>
                <Button onClick={() => onChoose('skip')}>{t.skip}</Button>
                <Button variant="primary" data-autofocus onClick={() => onChoose('rename')}>{t.keepBoth}</Button>
            </>}
        >
            <p>{t.conflictText(names, folder ? nameOf(folder) : t.allFiles)}</p>
            {names.length > 1 && (
                <ul className="mt-3 max-h-40 overflow-y-auto rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    {names.map(name => <li key={name} className="truncate">{name}</li>)}
                </ul>
            )}
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t.keepBothHint}</p>
        </Modal>
    );
}
