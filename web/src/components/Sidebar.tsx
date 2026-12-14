import { useQuery } from '@tanstack/react-query';
import { ChevronRight, Folder, FolderOpen, House, LoaderCircle, Settings, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router';
import type { TreeFolder } from '../../../shared/types';
import { fetchTree, join, urls } from '../api';
import { useAccess } from '../access';
import { useBackToClose } from '../backstack';
import { useDropTarget } from '../dnd';
import { lang, t } from '../i18n';
import { Logo } from './Logo';

type Props = {
    /** Folder shown in the main area; null when the trash or settings are open. */
    current: string | null;
    /** `drawer` on phones (slides over the content), `column` on desktop. */
    mode: 'drawer' | 'column';
    open: boolean;
    onClose: () => void;
};

export function Sidebar({ current, mode, open, onClose }: Props) {
    if (mode === 'column') {
        if (!open) return null;
        return (
            <aside className="sticky top-0 flex h-dvh w-72 shrink-0 flex-col border-r border-slate-900/10 bg-slate-50 dark:border-white/10 dark:bg-slate-900">
                <FolderTree current={current} />
            </aside>
        );
    }
    return <Drawer open={open} onClose={onClose}><FolderTree current={current} onClose={onClose} /></Drawer>;
}

function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
    const touch = useRef<{ x: number; y: number } | null>(null);
    useBackToClose(open, onClose);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        // The page behind must not scroll while the drawer is open.
        const { overflow } = document.documentElement.style;
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey);
        return () => {
            document.documentElement.style.overflow = overflow;
            window.removeEventListener('keydown', onKey);
        };
    }, [open, onClose]);

    return (
        <div className={`fixed inset-0 z-30 ${open ? '' : 'pointer-events-none'}`} inert={!open}>
            <div
                className={`absolute inset-0 bg-black/40 transition-opacity duration-200 ${open ? 'opacity-100' : 'opacity-0'}`}
                onClick={onClose}
                aria-hidden
            />
            <aside
                className={`absolute inset-y-0 left-0 flex w-[85vw] max-w-80 flex-col bg-slate-50 transition-transform duration-200 ease-out dark:bg-slate-900 ${open ? 'translate-x-0 shadow-xl' : '-translate-x-full'}`}
                aria-label={t.folders}
                onTouchStart={e => { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
                onTouchEnd={e => {
                    const start = touch.current;
                    touch.current = null;
                    if (!start) return;
                    const dx = e.changedTouches[0].clientX - start.x;
                    const dy = e.changedTouches[0].clientY - start.y;
                    if (dx < -60 && Math.abs(dx) > Math.abs(dy) * 1.5) onClose(); // swipe left
                }}
            >
                {children}
            </aside>
        </div>
    );
}

/** `a/b/c` → {'a', 'a/b'}: the folders to expand so that `c` is visible. */
function ancestors(path: string | null): string[] {
    if (path === null) return [];
    const parts = path.split('/').filter(Boolean);
    return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

function FolderTree({ current, onClose }: { current: string | null; onClose?: () => void }) {
    const { home } = useAccess();
    const [expanded, setExpanded] = useState(() => new Set(ancestors(current)));

    // Navigating anywhere (grid, breadcrumbs, back button) reveals that folder in the tree.
    useEffect(() => {
        setExpanded(prev => {
            const missing = ancestors(current).filter(p => !prev.has(p));
            return missing.length ? new Set([...prev, ...missing]) : prev;
        });
    }, [current]);

    const toggle = (path: string) => setExpanded(prev => {
        const next = new Set(prev);
        if (!next.delete(path)) next.add(path);
        return next;
    });

    return (
        <>
            <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-900/10 pl-3 pr-1 dark:border-white/10">
                <Link to={urls.folder(home)} className="flex h-8 items-center rounded-lg" aria-label={t.allFiles} onClick={onClose}>
                    <Logo className="h-8" />
                </Link>
                {onClose && (
                    <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700" aria-label={t.closeFolders}>
                        <X className="size-5" />
                    </button>
                )}
            </div>
            <nav
                className="flex-1 overflow-y-auto overscroll-contain py-1"
                data-tree-scroll
                // In the drawer, picking any folder (even the current one) closes it.
                onClick={e => { if ((e.target as Element).closest('a')) onClose?.(); }}
            >
                <RootRow home={home} active={current === home} />
                <ul role="tree" aria-label={t.folders}>
                    <TreeLevel parent={home} depth={0} current={current} expanded={expanded} toggle={toggle} />
                </ul>
            </nav>
            <div className="shrink-0 border-t border-slate-900/10 p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] dark:border-white/10">
                <NavLink to="/trash" className={({ isActive }) => `${rowClass(isActive)} gap-2 px-3`} onClick={onClose}>
                    <Trash2 className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />
                    {t.trash}
                </NavLink>
                <NavLink to="/settings" className={({ isActive }) => `${rowClass(isActive)} gap-2 px-3`} onClick={onClose}>
                    <Settings className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />
                    {t.settings}
                </NavLink>
            </div>
        </>
    );
}

const rowClass = (active: boolean) =>
    `flex min-h-11 items-center rounded-lg lg:min-h-9 lg:text-sm ${active
        ? 'bg-blue-100 font-medium text-blue-900 dark:bg-blue-500/20 dark:text-blue-100'
        : 'hover:bg-slate-200/70 dark:hover:bg-slate-800'}`;

const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });

type LevelProps = {
    parent: string;
    depth: number;
    current: string | null;
    expanded: Set<string>;
    toggle: (path: string) => void;
};

function TreeLevel({ parent, depth, ...rest }: LevelProps) {
    const { data, isPending, isError } = useQuery({
        queryKey: ['tree', parent],
        queryFn: ({ signal }) => fetchTree(parent, signal),
        staleTime: 60_000,
    });

    const indent = { paddingLeft: `${12 + (depth + 1) * 16}px` };
    if (isPending) {
        return <li style={indent} className="py-2 text-slate-400"><LoaderCircle className="size-4 animate-spin" /></li>;
    }
    if (isError) return <li style={indent} className="py-2 text-sm text-slate-400">—</li>;

    const folders = data.folders.toSorted((a, b) => collator.compare(a.name, b.name));
    return folders.map(folder => (
        <TreeNode key={folder.path ?? folder.name} folder={folder} parent={parent} depth={depth} {...rest} />
    ));
}

/** "All files": also a place to drop dragged items. */
function RootRow({ home, active }: { home: string; active: boolean }) {
    const { isVirtual } = useAccess();
    // A limited user's top level only lists their folders: nothing can be dropped there.
    const drop = useDropTarget(isVirtual(home) ? undefined : home);
    return (
        <Link
            to={urls.folder(home)}
            className={`${drop.over ? dropClass : rowClass(active)} mx-1 gap-2 px-3`}
            aria-current={active ? 'page' : undefined}
            {...drop.handlers}
        >
            <House className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />
            <span className="truncate">{t.allFiles}</span>
        </Link>
    );
}

const dropClass = 'flex min-h-11 items-center rounded-lg bg-blue-100 ring-2 ring-blue-500 ring-inset lg:min-h-9 lg:text-sm dark:bg-blue-500/25';

function TreeNode({ folder, parent, depth, current, expanded, toggle }: LevelProps & { folder: TreeFolder }) {
    const path = folder.path ?? join(parent, folder.name);
    const isOpen = folder.hasChildren && expanded.has(path);
    // Dragged items can be dropped here; hovering a while over a collapsed folder opens it.
    const drop = useDropTarget(path, () => { if (folder.hasChildren && !expanded.has(path)) toggle(path); });
    const active = path === current;
    const ref = useRef<HTMLAnchorElement>(null);

    // Keep the current folder in view inside the tree (without scrolling the page).
    useEffect(() => {
        const el = ref.current;
        const box = el?.closest<HTMLElement>('[data-tree-scroll]');
        if (!active || !el || !box) return;
        const top = el.offsetTop - box.offsetTop;
        if (top < box.scrollTop || top + el.offsetHeight > box.scrollTop + box.clientHeight) {
            box.scrollTop = top - box.clientHeight / 3;
        }
    }, [active]);

    return (
        <li role="treeitem" aria-expanded={folder.hasChildren ? isOpen : undefined} aria-selected={active}>
            <div className={`${drop.over ? dropClass : rowClass(active)} mx-1`} style={{ paddingLeft: `${depth * 16}px` }} {...drop.handlers}>
                {folder.hasChildren ? (
                    <button
                        type="button"
                        onClick={() => toggle(path)}
                        className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:text-slate-900 lg:size-8 dark:text-slate-400 dark:hover:text-white"
                        aria-label={isOpen ? t.collapse : t.expand}
                    >
                        <ChevronRight className={`size-4 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                    </button>
                ) : (
                    <span className="size-10 shrink-0 lg:size-8" />
                )}
                <Link
                    ref={ref}
                    to={urls.folder(path)}
                    className="flex min-w-0 flex-1 items-center gap-2 self-stretch pr-3"
                    aria-current={active ? 'page' : undefined}
                    title={folder.name}
                >
                    {isOpen || active
                        ? <FolderOpen className="size-5 shrink-0 text-amber-500" />
                        : <Folder className="size-5 shrink-0 text-amber-500" />}
                    <span className="truncate">{folder.name}</span>
                </Link>
            </div>
            {isOpen && (
                <ul role="group">
                    <TreeLevel parent={path} depth={depth + 1} current={current} expanded={expanded} toggle={toggle} />
                </ul>
            )}
        </li>
    );
}
