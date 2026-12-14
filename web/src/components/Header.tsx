import { ArrowDownWideNarrow, ArrowUp, ArrowUpNarrowWide, Check, CheckCheck, ChevronRight, EllipsisVertical, FolderPlus, LayoutGrid, List, House, ListChecks, LoaderCircle, PanelLeft, X } from 'lucide-react';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PathTitle, usePopover } from './PathTitle';
import { urls } from '../api';
import { useAccess, type Level } from '../access';
import { t } from '../i18n';
import type { View } from '../hooks';
import type { Sort, SortKey } from '../sort';

type Props = {
    path: string;
    count?: number;
    loading: boolean;
    sort: Sort;
    onSort: (sort: Sort) => void;
    onToggleSidebar: () => void;
    /** Hidden in read-only mode. */
    onNewFolder?: () => void;
    onStartSelecting: () => void;
    view: View;
    onView: (view: View) => void;
};

const SORT_KEYS: Array<[SortKey, string]> = [['name', t.sortByName], ['date', t.sortByDate], ['size', t.sortBySize]];

const iconButton = 'grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700';

export function Header({ path, count, loading, sort, onSort, onToggleSidebar, onNewFolder, onStartSelecting, view, onView }: Props) {
    const navigate = useNavigate();
    const access = useAccess();
    const up = access.up(path);
    const levels = access.levels(path);
    return (
        <header className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-slate-900/10 bg-slate-50/90 px-1 backdrop-blur-sm dark:border-white/10 dark:bg-slate-900/90">
            <button type="button" onClick={onToggleSidebar} className={iconButton} aria-label={t.toggleFolders} title={t.toggleFolders}>
                <PanelLeft className="size-5" />
            </button>
            {up !== null && (
                <Link to={urls.folder(up)} className={iconButton} aria-label={t.up} title={t.up}>
                    <ArrowUp className="size-5" />
                </Link>
            )}
            {/* Phones: the folder's name, which opens its path; wider screens: the breadcrumbs */}
            <PathTitle levels={levels} loading={loading} onGo={dir => navigate(urls.folder(dir))} menuClassName="fixed inset-x-2 top-13" />
            <Breadcrumbs levels={levels} loading={loading} />
            {count !== undefined && (
                <span className="hidden shrink-0 px-2 text-sm text-slate-500 md:inline dark:text-slate-400">{t.items(count)}</span>
            )}
            {/* Wider screens: sort controls inline */}
            <div className="hidden shrink-0 items-center gap-1 sm:flex">
                <ViewToggle view={view} onView={onView} />
                <div className="flex items-center rounded-lg bg-slate-200/70 p-0.5 text-sm dark:bg-slate-800">
                    {SORT_KEYS.map(([key, label]) => (
                        <button
                            key={key}
                            type="button"
                            onClick={() => onSort({ ...sort, key })}
                            className="rounded-md px-2.5 py-1 text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm dark:text-slate-400 dark:aria-pressed:bg-slate-600 dark:aria-pressed:text-white"
                            aria-pressed={sort.key === key}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => onSort({ ...sort, desc: !sort.desc })}
                    className={iconButton}
                    title={sort.desc ? t.descending : t.ascending}
                >
                    {sort.desc ? <ArrowDownWideNarrow className="size-5" /> : <ArrowUpNarrowWide className="size-5" />}
                </button>
            </div>
            <Menu
                label={t.more}
                icon={<EllipsisVertical className="size-5" />}
                items={[
                    ...(onNewFolder ? [{ label: t.newFolder, icon: <FolderPlus className="size-5" />, onClick: onNewFolder }] : []),
                    { label: t.select, icon: <ListChecks className="size-5" />, onClick: onStartSelecting },
                ]}
                // Phones: sorting lives in this menu (wider screens have it in the header).
                extra={close => (
                    <>
                        <ViewItems view={view} onView={next => { onView(next); close(); }} />
                        <div className="my-1 border-t border-slate-900/10 dark:border-white/10" />
                        <SortItems sort={sort} onSort={next => { onSort(next); close(); }} />
                    </>
                )}
            />
        </header>
    );
}

/** Replaces the header while items are selected. */
export function SelectionHeader({ count, total, onSelectAll, onClear }: {
    count: number;
    total: number;
    onSelectAll: () => void;
    onClear: () => void;
}) {
    return (
        <header className="sticky top-0 z-20 flex h-12 items-center gap-1 border-b border-blue-900/10 bg-blue-50/95 px-1 backdrop-blur-sm dark:border-blue-300/10 dark:bg-slate-800/95">
            <button type="button" onClick={onClear} className={iconButton} aria-label={t.clearSelection} title={t.clearSelection}>
                <X className="size-5" />
            </button>
            <span className="min-w-0 flex-1 truncate px-1 font-semibold" aria-live="polite">{t.selected(count)}</span>
            <button
                type="button"
                onClick={onSelectAll}
                disabled={count === total}
                aria-label={t.selectAll}
                title={t.selectAll}
                className="flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:text-blue-300 dark:hover:bg-slate-700"
            >
                <CheckCheck className="size-5" />
                <span className="hidden sm:inline">{t.selectAll}</span>
            </button>
        </header>
    );
}

type MenuItem = { label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean };

/** An icon button with a dropdown of actions (⋮). */
export function Menu({ label, icon, items, extra }: {
    label: string;
    icon: React.ReactNode;
    items: MenuItem[];
    /** Shown below the items on phones only. */
    extra?: (close: () => void) => React.ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const ref = usePopover(open, close);
    return (
        <div ref={ref} className="relative">
            <button type="button" onClick={() => setOpen(o => !o)} className={iconButton} aria-label={label} title={label} aria-expanded={open}>
                {icon}
            </button>
            {open && (
                <div className={popoverClass} role="menu">
                    {items.map(item => (
                        <button key={item.label} type="button" role="menuitem"
                            className={`${menuItemClass} ${item.danger ? 'text-red-600 dark:text-red-400' : ''}`}
                            onClick={() => { setOpen(false); item.onClick(); }}>
                            <span className={item.danger ? '' : 'text-slate-500 dark:text-slate-400'}>{item.icon}</span>{item.label}
                        </button>
                    ))}
                    {extra && (
                        <div className="sm:hidden">
                            <div className="my-1 border-t border-slate-900/10 dark:border-white/10" />
                            {extra(close)}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

const popoverClass = 'absolute top-full right-0 z-30 mt-1 w-56 overflow-hidden rounded-xl border border-slate-900/10 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-slate-800';
const menuItemClass = 'flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-100 sm:py-2 sm:text-sm dark:hover:bg-slate-700';

function Breadcrumbs({ levels, loading }: { levels: Level[]; loading: boolean }) {
    const [home, ...trail] = levels;
    const path = levels.at(-1)!.path;
    const ref = useRef<HTMLOListElement>(null);

    // Keep the current folder (the end of the trail) in view, also when the window is resized.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const toEnd = () => { el.scrollLeft = el.scrollWidth; };
        toEnd();
        const observer = new ResizeObserver(toEnd);
        observer.observe(el);
        return () => observer.disconnect();
    }, [path]);

    // The root (house) stays in place; only the folders after it scroll.
    return (
        <nav className="hidden min-w-0 flex-1 items-center sm:flex" aria-label="Breadcrumbs">
            <Link to={urls.folder(home.path)} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700" title={t.home}>
                {loading
                    ? <LoaderCircle className="size-5 animate-spin" aria-label="Loading" />
                    : <House className="size-5" />}
            </Link>
            <ol ref={ref} className="flex min-w-0 flex-1 items-center overflow-x-auto text-sm font-semibold whitespace-nowrap [scrollbar-width:none]">
                {trail.map((level, i) => (
                    <li key={level.path} className="flex items-center">
                        <ChevronRight className="size-4 shrink-0 text-slate-400" />
                        <Link
                            to={urls.folder(level.path)}
                            className="rounded-lg px-1.5 py-2.5 text-slate-500 hover:bg-slate-200 aria-[current=page]:text-slate-950 dark:text-slate-400 dark:hover:bg-slate-700 dark:aria-[current=page]:text-white"
                            aria-current={i === trail.length - 1 ? 'page' : undefined}
                        >
                            {level.name}
                        </Link>
                    </li>
                ))}
            </ol>
        </nav>
    );
}

/** Tiles or list, as two icon buttons (wider screens). */
export function ViewToggle({ view, onView }: { view: View; onView: (view: View) => void }) {
    const option = (value: View, label: string, icon: React.ReactNode) => (
        <button
            type="button"
            onClick={() => onView(value)}
            aria-pressed={view === value}
            aria-label={label}
            title={label}
            className="grid size-8 place-items-center rounded-md text-slate-600 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm dark:text-slate-400 dark:aria-pressed:bg-slate-600 dark:aria-pressed:text-white"
        >
            {icon}
        </button>
    );
    return (
        <div className="flex items-center rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
            {option('grid', t.viewGrid, <LayoutGrid className="size-4" />)}
            {option('list', t.viewList, <List className="size-4" />)}
        </div>
    );
}

/** Tiles or list as menu items (phones). */
export function ViewItems({ view, onView }: { view: View; onView: (view: View) => void }) {
    return (
        <>
            {([['grid', t.viewGrid, <LayoutGrid key="g" className="size-5" />], ['list', t.viewList, <List key="l" className="size-5" />]] as const).map(([value, label, icon]) => (
                <button key={value} type="button" role="menuitemradio" aria-checked={view === value} className={menuItemClass}
                    onClick={() => onView(value)}>
                    <span className={view === value ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}>{icon}</span>
                    <span className={view === value ? 'font-semibold' : ''}>{label}</span>
                </button>
            ))}
        </>
    );
}

/** Sort options as menu items (phones). */
function SortItems({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }) {
    const check = (on: boolean) => <Check className={`size-5 ${on ? '' : 'invisible'}`} />;
    return (
        <>
            {SORT_KEYS.map(([key, label]) => (
                <button key={key} type="button" role="menuitemradio" aria-checked={sort.key === key} className={menuItemClass}
                    onClick={() => onSort({ ...sort, key })}>
                    {check(sort.key === key)}{label}
                </button>
            ))}
            <div className="my-1 border-t border-slate-900/10 dark:border-white/10" />
            {([[false, t.ascending], [true, t.descending]] as const).map(([desc, label]) => (
                <button key={label} type="button" role="menuitemradio" aria-checked={sort.desc === desc} className={menuItemClass}
                    onClick={() => onSort({ ...sort, desc })}>
                    {check(sort.desc === desc)}{label}
                </button>
            ))}
        </>
    );
}
