import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, FolderInput, FolderLock, Info, FolderOpen, PencilLine, Trash2, TriangleAlert } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Entry, OpResult } from '../../../shared/types';
import { ApiError, createFolder, deleteItems, fetchDetails, fetchListing, join, renameItem, restoreItems, transfer, urls } from '../api';
import { useBackToClose } from '../backstack';
import { DROP_EVENT, type DropDetail } from '../dnd';
import { lang, t } from '../i18n';
import { docSlide, docTypeOf, fileCardSlide, useLightbox, type MediaSlide } from '../lightbox';
import { useMediaQuery, useStoredView } from '../hooks';
import { useAccess } from '../access';
import { sortEntries, useSort } from '../sort';
import { ActionBar, type BarAction } from './ActionBar';
import { useFolderPath, useShell } from './AppShell';
import { ConflictDialog, errorText, NameDialog, TransferDialog } from './dialogs';
import { DetailsDialog, DownloadLink } from './Details';
import { Grid, useGridSelection, type GridColumn, type GridItem } from './Grid';
import { Header, SelectionHeader } from './Header';
import { formatSize, useToast } from './ui';

type Dialog =
    | { kind: 'newFolder' }
    | { kind: 'rename'; entry: Entry }
    | { kind: 'transfer'; op: 'move' | 'copy'; names: string[] }
    | { kind: 'conflict'; names: string[]; dest: string; resolve: (choice: 'skip' | 'rename' | null) => void };

export function FolderPage() {
    // Rendered only under /browse, so the path is always set.
    const path = useFolderPath() ?? '';
    const { toggleSidebar } = useShell();
    const [sort, setSort] = useSort();
    const [view, setView] = useStoredView();
    const openLightbox = useLightbox();
    const queryClient = useQueryClient();
    const toast = useToast();

    const access = useAccess();
    const navigate = useNavigate();
    // A limited user's top level lists their folders; nothing can be created or changed there.
    const virtual = access.isVirtual(path);
    // New folders and drops into this folder.
    const editable = access.canEditAt(path);

    // A user with one folder has it as their "All files".
    useEffect(() => {
        if (path === '' && access.home !== '') navigate(urls.folder(access.home), { replace: true });
    }, [path, access.home, navigate]);

    const query = useQuery({
        queryKey: ['list', path],
        queryFn: ({ signal }) => fetchListing(path, signal),
        placeholderData: keepPreviousData,
        retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
    });

    // While the next folder loads, the previous one stays on screen (dimmed).
    const listing = query.data;
    const shownPath = listing?.path ?? path;
    const entries = useMemo(() => (listing ? sortEntries(listing.entries, sort) : []), [listing, sort]);
    /** Full path of an entry; a limited user's top level lists folders from anywhere. */
    const pathOf = useCallback((e: Entry) => e.path ?? join(shownPath, e.name), [shownPath]);
    const pathsOf = (names: string[]) => names.map(name => {
        const entry = entries.find(e => e.name === name);
        return entry ? pathOf(entry) : join(shownPath, name);
    });

    // Every file of the folder is a slide (folders are not): photos and videos are shown,
    // other files get a card with their details and a download button.
    const [infoOf, setInfoOf] = useState<Entry | null>(null);
    const slides = useMemo(() => entries
        .filter(e => e.kind !== 'dir')
        .map((e): MediaSlide => ({ ...slideOf(e), onInfo: () => setInfoOf(e) })), [entries, shownPath]);

    function slideOf(e: Entry): MediaSlide {
            const full = pathOf(e);
            const docType = e.kind === 'file' ? docTypeOf(e.name) : null;
            if (docType) {
                return docSlide({ name: e.name, type: docType, url: urls.file(full), downloadUrl: urls.download(full) });
            }
            if (e.kind === 'file') {
                return fileCardSlide({
                    name: e.name,
                    message: t.noPreview,
                    rows: [
                        [t.typeLabel, t.fileType(extOf(e.name))],
                        [t.sizeLabel, formatSize(e.size)],
                        [t.modifiedLabel, new Date(e.mtime).toLocaleString()],
                    ],
                    downloadUrl: urls.download(full),
                    downloadLabel: t.download,
                });
            }
            const slide: MediaSlide = { name: e.name, alt: e.name, downloadUrl: urls.download(full), msrc: urls.thumb(full, e) };
            if (e.kind === 'video') {
                slide.type = 'video';
                slide.videoSrc = urls.file(full);
            } else if (e.preview) {
                slide.src = urls.preview(full, e);
                slide.originalUrl = urls.file(full);
            } else {
                slide.src = urls.file(full);
            }
            return slide;
    }

    const items = useMemo(() => {
        let slide = 0;
        return entries.map((e): GridItem => {
            const full = pathOf(e);
            const isMedia = e.kind === 'image' || e.kind === 'video';
            return {
                key: e.name,
                name: e.name,
                kind: e.kind,
                thumb: e.thumb ? urls.thumb(full, e) : undefined,
                href: e.kind === 'dir' ? urls.folder(full) : isMedia ? urls.file(full) : urls.download(full),
                isLink: e.kind === 'dir',
                detail: e.kind === 'file' ? formatSize(e.size) : undefined,
                slideIndex: e.kind === 'dir' ? undefined : slide++,
                dropPath: e.kind === 'dir' ? full : undefined,
                cells: [
                    formatDate(e.mtime),
                    e.kind === 'dir' ? t.folderLabel : t.fileType(extOf(e.name)),
                    e.kind === 'dir' ? '' : formatSize(e.size),
                ],
                subtitle: e.kind === 'dir' ? formatDate(e.mtime) : `${formatSize(e.size)}, ${formatDate(e.mtime)}`,
            };
        });
    }, [entries, pathOf]);

    // Any file opens in the viewer, which then pages through the whole folder; folders open.
    const onActivate = useCallback((index: number) => {
        const slideIndex = items[index]?.slideIndex;
        if (slideIndex === undefined) return false;
        openLightbox(slides.map((slide, i) => ({
            ...slide,
            thumbEl: document.querySelector<HTMLImageElement>(`img[data-slide-index="${i}"]`),
        })), slideIndex);
        return true;
    }, [items, slides, openLightbox]);

    useEffect(() => {
        document.title = path ? path.split('/').at(-1)! : 'vkurko/files';
    }, [path]);

    // ---- Selection: names in the current folder ----
    const { selected, setSelected, onSelect, clear } = useGridSelection(items);
    // Phones: "Select" in the menu enters selection mode before anything is picked.
    const [selectMode, setSelectMode] = useState(false);
    const selecting = selectMode || selected.size > 0;
    const isWide = useMediaQuery('(min-width: 40rem)');

    const clearSelection = useCallback(() => {
        clear();
        setSelectMode(false);
    }, [clear]);
    useEffect(clearSelection, [path, clearSelection]);
    useBackToClose(selecting, clearSelection);
    useEffect(() => { if (selected.size === 0) setSelectMode(false); }, [selected]);

    useEffect(() => {
        if (!selected.size || !changeable) return;
        const onKey = (e: KeyboardEvent) => {
            if (document.querySelector('[role="dialog"], .pswp--open')) return;
            if (e.key === 'Delete' || (e.key === 'Backspace' && e.metaKey)) {
                e.preventDefault();
                runDelete([...selected]);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }); // re-subscribes each render so the handler sees the current selection

    const selectedEntries = entries.filter(e => selected.has(e.name));
    const one = selectedEntries.length === 1;
    // Renaming, moving and deleting depend on the rights where each item is.
    const changeable = selectedEntries.length > 0 && selectedEntries.every(e => access.canChange(pathOf(e)));

    // ---- Operations ----
    const [dialog, setDialog] = useState<Dialog | null>(null);
    const closeDialog = useCallback(() => setDialog(null), []);

    const refresh = () => Promise.all([
        queryClient.invalidateQueries({ queryKey: ['list'] }),
        queryClient.invalidateQueries({ queryKey: ['tree'] }),
        queryClient.invalidateQueries({ queryKey: ['trash'] }),
    ]);

    const askConflict = (names: string[], dest: string) =>
        new Promise<'skip' | 'rename' | null>(resolve => setDialog({ kind: 'conflict', names, dest, resolve }));

    const runTransfer = async (op: 'move' | 'copy', names: string[], dest: string) => {
        const paths = pathsOf(names);
        try {
            let response = await transfer(op, paths, dest, 'ask');
            if ('conflicts' in response) {
                const choice = await askConflict(response.conflicts, dest);
                if (!choice) return;
                response = await transfer(op, paths, dest, choice);
            }
            if ('results' in response) report(op, response.results);
            setDialog(null);
            clearSelection();
        } catch (err) {
            toast(errorText(err), 'error');
        } finally {
            await refresh();
        }
    };

    const report = (op: 'move' | 'copy', results: OpResult[]) => {
        const count = (status: OpResult['status']) => results.filter(r => r.status === status).length;
        const parts = [(op === 'move' ? t.moved : t.copied)(count('done'))];
        if (count('skipped')) parts.push(t.skipped(count('skipped')));
        if (count('error')) parts.push(t.failed(count('error')));
        toast(parts.join(', '), count('error') ? 'error' : 'ok');
    };

    // No confirmation: items go to the trash, and the toast offers Undo (as in cloud drives).
    const runDelete = async (names: string[]) => {
        try {
            const { ids } = await deleteItems(pathsOf(names));
            clearSelection();
            toast(t.movedToTrash(ids.length), 'ok', {
                label: t.undo,
                onClick: async () => {
                    try {
                        // Nothing else can take the names back within seconds; keep both just in case.
                        await restoreItems(ids, 'rename');
                    } catch (err) {
                        toast(errorText(err), 'error');
                    } finally {
                        await refresh();
                    }
                },
            });
        } catch (err) {
            toast(errorText(err), 'error');
        } finally {
            await refresh();
        }
    };

    const names = () => selectedEntries.map(e => e.name);

    // Dragging (mouse): the selection if the item is in it, otherwise the item alone.
    const onDragItems = useCallback((index: number) => {
        const entry = entries[index];
        if (!entry) return null;
        const dragged = selected.has(entry.name) ? entries.filter(e => selected.has(e.name)).map(e => e.name) : [entry.name];
        if (!dragged.every(name => access.canChange(pathsOf([name])[0]))) return null;
        return { payload: { from: shownPath, names: dragged }, label: dragged.length === 1 ? dragged[0] : t.items(dragged.length) };
    }, [entries, selected, access, shownPath]);

    // A drop onto a folder (here or in the tree) runs the same move/copy as the buttons.
    const transferRef = useRef(runTransfer);
    transferRef.current = runTransfer;
    useEffect(() => {
        const onDrop = (e: Event) => {
            const { from, names, op, dest } = (e as CustomEvent<DropDetail>).detail;
            if (from === shownPath) void transferRef.current(op, names, dest);
        };
        window.addEventListener(DROP_EVENT, onDrop);
        return () => window.removeEventListener(DROP_EVENT, onDrop);
    }, [shownPath]);
    const actions: BarAction[] = [
        // Move and copy open the same dialog, which can still switch between them.
        { key: 'move', label: t.move, icon: <FolderInput className="size-5 shrink-0" />, disabled: !changeable,
            onClick: () => setDialog({ kind: 'transfer', op: 'move', names: names() }) },
        { key: 'copy', label: t.copy, icon: <Copy className="size-5 shrink-0" />, disabled: !access.canEditSomewhere,
            onClick: () => setDialog({ kind: 'transfer', op: 'copy', names: names() }) },
        { key: 'rename', label: t.rename, icon: <PencilLine className="size-5 shrink-0" />, disabled: !changeable || !one, secondary: true,
            onClick: () => setDialog({ kind: 'rename', entry: selectedEntries[0] }) },
        { key: 'download', label: t.download, icon: <Download className="size-5 shrink-0" />, disabled: !one || selectedEntries[0]?.kind === 'dir',
            onClick: () => { window.location.href = urls.download(pathOf(selectedEntries[0])); } },
        { key: 'info', label: t.details, icon: <Info className="size-5 shrink-0" />, disabled: !one, secondary: true,
            onClick: () => setInfoOf(selectedEntries[0]) },
        { key: 'delete', label: t.delete, icon: <Trash2 className="size-5 shrink-0" />, disabled: !changeable,
            onClick: () => runDelete(names()) },
    ];
    const anySelected = selectedEntries.length > 0;
    for (const action of actions) action.disabled ||= !anySelected;

    const stale = query.isPlaceholderData;

    return (
        <>
            {selecting && !isWide ? (
                <SelectionHeader
                    count={selected.size}
                    total={entries.length}
                    onSelectAll={() => setSelected(new Set(items.map(i => i.key)))}
                    onClear={clearSelection}
                />
            ) : (
                <Header
                    path={path}
                    count={stale ? undefined : listing?.entries.length}
                    loading={query.isFetching}
                    sort={sort}
                    onSort={setSort}
                    onToggleSidebar={toggleSidebar}
                    onNewFolder={editable ? () => setDialog({ kind: 'newFolder' }) : undefined}
                    onStartSelecting={() => setSelectMode(true)}
                    view={view}
                    onView={setView}
                />
            )}
            {query.isError && !stale ? (
                <ErrorState error={query.error} onRetry={() => query.refetch()} />
            ) : listing && entries.length === 0 && !stale ? (
                virtual
                    ? <Message icon={<FolderLock className="size-12" strokeWidth={1.25} />} text={t.noFoldersShared} />
                    : <Message icon={<FolderOpen className="size-12" strokeWidth={1.25} />} text={t.emptyFolder} />
            ) : (
                <div className={`flex flex-1 flex-col transition-opacity ${stale ? 'pointer-events-none opacity-50' : ''}`}>
                    <Grid
                        items={items}
                        selected={selected}
                        selecting={selecting}
                        onSelect={onSelect}
                        onSelectionChange={setSelected}
                        onActivate={onActivate}
                        view={view}
                        columns={COLUMNS}
                        onDragItems={onDragItems}
                    />
                </div>
            )}
            {selecting && <ActionBar count={selected.size} onClear={clearSelection} actions={actions} />}

            {infoOf && (
                <DetailsDialog
                    title={infoOf.name}
                    rows={[
                        [t.typeLabel, infoOf.kind === 'dir' ? t.folderLabel : t.fileType(extOf(infoOf.name))],
                        ...(infoOf.kind === 'dir' ? [] : [[t.sizeLabel, formatSize(infoOf.size)] as [string, string]]),
                        [t.modifiedLabel, new Date(infoOf.mtime).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' })],
                        [t.folderLabel, shownPath || t.allFiles],
                    ]}
                    queryKey={[shownPath, infoOf.name, infoOf.mtime]}
                    load={signal => fetchDetails(pathOf(infoOf), signal)}
                    footer={infoOf.kind === 'dir' ? undefined : <DownloadLink href={urls.download(pathOf(infoOf))} />}
                    onClose={() => setInfoOf(null)}
                />
            )}
            {dialog?.kind === 'newFolder' && (
                <NameDialog
                    title={t.newFolder}
                    submitLabel={t.create}
                    onClose={closeDialog}
                    onSubmit={async name => {
                        await createFolder(shownPath, name);
                        await refresh();
                        toast(t.folderCreated);
                    }}
                />
            )}
            {dialog?.kind === 'rename' && (
                <NameDialog
                    title={t.rename}
                    initial={dialog.entry.name}
                    isFile={dialog.entry.kind !== 'dir'}
                    submitLabel={t.rename}
                    onClose={closeDialog}
                    onSubmit={async name => {
                        await renameItem(pathOf(dialog.entry), name);
                        await refresh();
                        clearSelection();
                        toast(t.renamed);
                    }}
                />
            )}
            {dialog?.kind === 'transfer' && (
                <TransferDialog
                    initialOp={dialog.op}
                    count={dialog.names.length}
                    start={shownPath}
                    excluded={selectedEntries.filter(e => e.kind === 'dir').map(pathOf)}
                    onConfirm={(op, dest) => runTransfer(op, dialog.names, dest)}
                    onClose={closeDialog}
                />
            )}

            {dialog?.kind === 'conflict' && (
                <ConflictDialog
                    names={dialog.names}
                    folder={dialog.dest}
                    onChoose={choice => {
                        setDialog(null);
                        dialog.resolve(choice);
                    }}
                />
            )}
        </>
    );
}

const COLUMNS: GridColumn[] = [
    { label: t.modifiedLabel, width: 'w-40' },
    { label: t.typeLabel, width: 'w-28', from: 'lg' },
    { label: t.sizeLabel, width: 'w-20', align: 'right' },
];

const formatDate = (ms: number) => new Date(ms).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' });

const extOf = (name: string) => {
    const dot = name.lastIndexOf('.');
    return dot > 0 ? name.slice(dot + 1) : '';
};

function ErrorState({ error, onRetry }: { error: Error; onRetry: () => void }) {
    const { home } = useAccess();
    const notFound = error instanceof ApiError && (error.status === 404 || error.status === 403);
    return (
        <Message icon={<TriangleAlert className="size-12" strokeWidth={1.25} />} text={notFound ? t.notFound : t.loadError}>
            {notFound ? (
                <Link to={urls.folder(home)} className="text-blue-600 hover:underline dark:text-blue-400">{t.backHome}</Link>
            ) : (
                <button type="button" onClick={onRetry} className="text-blue-600 hover:underline dark:text-blue-400">{t.retry}</button>
            )}
        </Message>
    );
}

function Message({ icon, text, children }: { icon: React.ReactNode; text: string; children?: React.ReactNode }) {
    return (
        <div className="flex flex-col items-center gap-3 py-24 text-slate-500 dark:text-slate-400">
            {icon}
            <p>{text}</p>
            {children}
        </div>
    );
}
