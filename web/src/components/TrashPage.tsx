import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, LoaderCircle, PanelLeft, RotateCcw, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { TrashItem } from '../../../shared/types';
import { emptyTrash, fetchTrash, fetchTrashDetails, parentOf, purgeItems, restoreItems, urls } from '../api';
import { lang, t } from '../i18n';
import { docSlide, docTypeOf, fileCardSlide, useLightbox, type MediaSlide } from '../lightbox';
import { useBackToClose } from '../backstack';
import { useMediaQuery, useStoredView } from '../hooks';
import { useInfo } from '../session';
import { useAccess } from '../access';
import { useShell } from './AppShell';
import { errorText } from './dialogs';
import { ActionBar } from './ActionBar';
import { Grid, useGridSelection, type GridColumn, type GridItem } from './Grid';
import { ViewToggle } from './Header';
import { DetailsDialog, DownloadLink } from './Details';
import { Button, formatSize, Modal, useToast } from './ui';

const DAY = 86_400_000;

export function TrashPage() {
    const { toggleSidebar } = useShell();
    const queryClient = useQueryClient();
    const toast = useToast();
    const info = useInfo();
    const trash = useQuery({ queryKey: ['trash'], queryFn: fetchTrash });
    const items = trash.data ?? [];
    const access = useAccess();
    // Restoring or deleting for good needs rights where an item was deleted from.
    const editable = (item: TrashItem) => access.canEditAt(parentOf(item.originalPath));
    const anyEditable = items.some(editable);

    const [confirm, setConfirm] = useState<'purge' | 'empty' | null>(null);
    const [conflict, setConflict] = useState<string[] | null>(null);
    const [busy, setBusy] = useState(false);

    const [view, setView] = useStoredView();
    useEffect(() => { document.title = t.trash; }, []);

    // Same tiles as a folder: files open in the viewer, folders show their details.
    const gridItems = useMemo(() => {
        let slide = 0;
        return items.map((item): GridItem => {
            const folder = folderOf(item);
            const left = item.expiresAt === null ? null : Math.ceil((item.expiresAt - Date.now()) / DAY);
            const isMedia = item.kind === 'image' || item.kind === 'video';
            return {
                key: String(item.id),
                name: item.name,
                kind: item.kind,
                thumb: isMedia ? urls.trashThumb(item) : undefined,
                href: item.kind === 'dir' ? undefined : isMedia ? urls.trashFile(item.id) : urls.trashDownload(item.id),
                detail: left === null ? t.deletedFrom(folder) : t.daysLeft(left),
                title: `${item.name}\n${t.deletedFrom(folder)}`,
                slideIndex: item.kind === 'dir' ? undefined : slide++,
                cells: [
                    parentOf(item.originalPath) || t.allFiles,
                    new Date(item.deletedAt).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' }),
                    item.kind === 'dir' ? '' : formatSize(item.size),
                    item.expiresAt === null ? t.never : new Date(item.expiresAt).toLocaleDateString(lang),
                ],
                subtitle: left === null ? t.deletedFrom(folder) : `${t.deletedFrom(folder)}, ${t.daysLeft(left)}`,
            };
        });
    }, [items]);

    const [detailsOf, setDetailsOf] = useState<TrashItem | null>(null);
    const openLightbox = useLightbox();
    const onActivate = useCallback((index: number) => {
        const slideIndex = gridItems[index]?.slideIndex;
        if (slideIndex === undefined) {
            setDetailsOf(items[index] ?? null);
            return true;
        }
        // The viewer pages through every file of the trash; files it can't show get a card.
        const files = items.filter(i => i.kind !== 'dir');
        const slides = files.map((item, i): MediaSlide => {
            const caption = t.deletedFrom(folderOf(item));
            const docType = item.kind === 'file' ? docTypeOf(item.name) : null;
            if (docType) {
                return docSlide({ name: item.name, type: docType, url: urls.trashFile(item.id), downloadUrl: urls.trashDownload(item.id), caption });
            }
            if (item.kind === 'file') {
                return {
                    ...fileCardSlide({
                        name: item.name,
                        message: t.noPreview,
                        rows: [
                            [t.deletedFromLabel, parentOf(item.originalPath) || t.allFiles],
                            [t.deletedAtLabel, new Date(item.deletedAt).toLocaleString()],
                            [t.sizeLabel, formatSize(item.size)],
                            [t.removedForGoodLabel, item.expiresAt === null ? t.never : new Date(item.expiresAt).toLocaleDateString()],
                        ],
                        downloadUrl: urls.trashDownload(item.id),
                        downloadLabel: t.download,
                    }),
                    caption,
                };
            }
            const slide: MediaSlide = {
                name: item.name,
                caption,
                alt: item.name,
                downloadUrl: urls.trashDownload(item.id),
                msrc: urls.trashThumb(item),
                thumbEl: document.querySelector<HTMLImageElement>(`img[data-slide-index="${i}"]`),
            };
            if (item.kind === 'video') {
                slide.type = 'video';
                slide.videoSrc = urls.trashFile(item.id);
            } else if (item.preview) {
                slide.src = urls.trashPreview(item);
                slide.originalUrl = urls.trashFile(item.id);
            } else {
                slide.src = urls.trashFile(item.id);
            }
            return slide;
        });
        openLightbox(slides.map((slide, i) => ({ ...slide, onInfo: () => setDetailsOf(files[i]) })), slideIndex);
        return true;
    }, [gridItems, items, openLightbox]);


    // Selection keys are the item ids as strings (the grid's keys).
    const { selected, setSelected, onSelect, clear } = useGridSelection(gridItems);
    const selectedEditable = selected.size > 0 && items.filter(i => selected.has(String(i.id))).every(editable);
    const isWide = useMediaQuery('(min-width: 40rem)');

    const refresh = () => Promise.all([
        queryClient.invalidateQueries({ queryKey: ['trash'] }),
        queryClient.invalidateQueries({ queryKey: ['list'] }),
        queryClient.invalidateQueries({ queryKey: ['tree'] }),
    ]);

    const run = async (action: () => Promise<void>) => {
        setBusy(true);
        try {
            await action();
        } catch (err) {
            toast(errorText(err), 'error');
        } finally {
            setBusy(false);
            await refresh();
        }
    };

    const restore = (policy: 'ask' | 'skip' | 'rename') => run(async () => {
        const ids = [...selected].map(Number);
        const result = await restoreItems(ids, policy);
        if ('conflicts' in result) {
            setConflict(result.conflicts);
            return;
        }
        setConflict(null);
        setSelected(new Set());
        toast(t.restored(result.restored.length));
    });

    const purge = () => run(async () => {
        const { purged } = await purgeItems([...selected].map(Number));
        setSelected(new Set());
        toast(t.purged(purged));
    });

    const empty = () => run(async () => {
        const { purged } = await emptyTrash();
        toast(t.purged(purged));
    });

    const selecting = selected.size > 0;
    useBackToClose(selecting, clear);

    return (
        <>
            {selecting && !isWide ? (
                <header className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-blue-900/10 bg-blue-50/95 px-1 backdrop-blur-sm dark:border-blue-300/10 dark:bg-slate-800/95">
                    <button type="button" onClick={clear} className="grid size-10 place-items-center rounded-lg hover:bg-blue-100 dark:hover:bg-slate-700" aria-label={t.clearSelection}>
                        <X className="size-5" />
                    </button>
                    <span className="flex-1 font-semibold">{t.selected(selected.size)}</span>
                    <button
                        type="button"
                        onClick={() => setSelected(new Set(gridItems.map(i => i.key)))}
                        disabled={selected.size === items.length}
                        className="h-10 rounded-lg px-3 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:text-blue-300 dark:hover:bg-slate-700"
                    >
                        {t.selectAll}
                    </button>
                </header>
            ) : (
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
                    <h1 className="flex-1 px-1 font-semibold">{t.trash}</h1>
                    <ViewToggle view={view} onView={setView} />
                    {anyEditable && (
                        <button type="button" onClick={() => setConfirm('empty')} className="h-10 rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-700">
                            {t.emptyTrash}
                        </button>
                    )}
                </header>
            )}

            <div className="flex flex-1 flex-col">
                {info.data && (
                    <p className="px-3 pt-3 pb-1 text-sm text-slate-500 sm:px-4 dark:text-slate-400">{t.trashHint(info.data.trashRetentionDays)}</p>
                )}
                {trash.isPending ? (
                    <div className="grid h-40 place-items-center text-slate-400"><LoaderCircle className="size-6 animate-spin" /></div>
                ) : trash.isError ? (
                    <p className="px-4 py-12 text-center text-slate-500">{t.loadError}</p>
                ) : items.length === 0 ? (
                    <div className="flex flex-col items-center gap-3 py-24 text-slate-500 dark:text-slate-400">
                        <Trash2 className="size-12" strokeWidth={1.25} />
                        <p>{t.trashEmpty}</p>
                    </div>
                ) : (
                    <Grid
                        items={gridItems}
                        selected={selected}
                        selecting={selecting}
                        onSelect={onSelect}
                        onSelectionChange={setSelected}
                        onActivate={onActivate}
                        view={view}
                        columns={TRASH_COLUMNS}
                    />
                )}
            </div>

            {selecting && (
                <ActionBar
                    count={selected.size}
                    onClear={clear}
                    actions={[
                        { key: 'restore', label: t.restore, icon: <RotateCcw className="size-5 shrink-0" />, disabled: busy || !selectedEditable,
                            onClick: () => restore('ask') },
                        { key: 'details', label: t.details, icon: <Info className="size-5 shrink-0" />, disabled: selected.size !== 1,
                            onClick: () => setDetailsOf(items.find(i => selected.has(String(i.id))) ?? null) },
                        { key: 'purge', label: t.deleteForever, icon: <Trash2 className="size-5 shrink-0" />, disabled: busy || !selectedEditable,
                            onClick: () => setConfirm('purge') },
                    ]}
                />
            )}

            {detailsOf && <TrashDetails item={detailsOf} onClose={() => setDetailsOf(null)} />}

            {confirm && (
                <Modal
                    title={confirm === 'empty' ? t.emptyTrash : t.deleteForever}
                    onClose={() => setConfirm(null)}
                    footer={<>
                        <Button onClick={() => setConfirm(null)}>{t.cancel}</Button>
                        <Button variant="danger" data-autofocus onClick={() => { const c = confirm; setConfirm(null); if (c === 'empty') empty(); else purge(); }}>
                            {confirm === 'empty' ? t.emptyTrash : t.deleteForever}
                        </Button>
                    </>}
                >
                    <p>{confirm === 'empty' ? t.emptyTrashConfirm : t.deleteForeverConfirm(selected.size)}</p>
                </Modal>
            )}

            {conflict && (
                <Modal
                    title={t.conflictTitle}
                    onClose={() => setConflict(null)}
                    footer={<>
                        <Button onClick={() => setConflict(null)}>{t.cancel}</Button>
                        <Button onClick={() => restore('skip')}>{t.skip}</Button>
                        <Button variant="primary" data-autofocus onClick={() => restore('rename')}>{t.keepBoth}</Button>
                    </>}
                >
                    <p>{t.restoreConflict(conflict)}</p>
                    <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">{t.keepBothHint}</p>
                </Modal>
            )}
        </>
    );
}



const folderOf = (item: TrashItem) => parentOf(item.originalPath) || t.allFiles;

const TRASH_COLUMNS: GridColumn[] = [
    { label: t.deletedFromLabel, width: 'w-48', from: 'lg' },
    { label: t.deletedAtLabel, width: 'w-40' },
    { label: t.sizeLabel, width: 'w-20', align: 'right' },
    { label: t.removedForGoodLabel, width: 'w-36', align: 'right' },
];

function TrashDetails({ item, onClose }: { item: TrashItem; onClose: () => void }) {
    const folder = parentOf(item.originalPath);
    const rows: Array<[string, React.ReactNode]> = [
        [t.deletedFromLabel, (
            <Link to={urls.folder(folder)} className="text-blue-600 hover:underline dark:text-blue-400" onClick={onClose}>
                {folder || t.allFiles}
            </Link>
        )],
        [t.deletedAtLabel, new Date(item.deletedAt).toLocaleString()],
        [t.deletedByLabel, item.deletedBy ?? '—'],
        ...(item.kind !== 'dir' ? [[t.sizeLabel, formatSize(item.size)] as [string, React.ReactNode]] : []),
        [t.removedForGoodLabel, item.expiresAt === null ? t.never : new Date(item.expiresAt).toLocaleDateString()],
    ];
    return (
        <DetailsDialog
            title={item.name}
            rows={rows}
            queryKey={['trash', item.id]}
            load={signal => fetchTrashDetails(item.id, signal)}
            footer={item.kind === 'dir' ? undefined : <DownloadLink href={urls.trashDownload(item.id)} onClick={onClose} />}
            onClose={onClose}
        />
    );
}
