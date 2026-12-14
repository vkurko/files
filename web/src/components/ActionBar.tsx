import { EllipsisVertical, X } from 'lucide-react';
import { useCallback, useState, type ReactNode } from 'react';
import { usePopover } from './PathTitle';
import { t } from '../i18n';

export type BarAction = {
    key: string;
    label: string;
    icon: ReactNode;
    disabled?: boolean;
    onClick: () => void;
    /** Phones: in the "More" menu instead of the bar (wider screens show every action). */
    secondary?: boolean;
};

/**
 * Actions for the selection. Phones: a toolbar along the bottom edge (the count is in the header).
 * Wider screens: a floating bar at the bottom of the file area, with the count and a clear button,
 * so the header with the breadcrumbs stays in place.
 */
export function ActionBar({ count, onClear, actions }: { count: number; onClear: () => void; actions: BarAction[] }) {
    return (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-900/10 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm sm:sticky sm:bottom-4 sm:mx-auto sm:mt-auto sm:mb-4 sm:w-fit sm:rounded-2xl sm:border sm:pb-0 sm:shadow-lg dark:border-white/10 dark:bg-slate-800/95">
            <div className="flex justify-around sm:items-center sm:gap-1 sm:p-1">
                <div className="hidden items-center gap-1 border-r border-slate-900/10 pr-2 pl-1 sm:flex dark:border-white/10">
                    <button
                        type="button"
                        onClick={onClear}
                        className="grid size-9 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                        aria-label={t.clearSelection}
                        title={t.clearSelection}
                    >
                        <X className="size-5" />
                    </button>
                    <span className="text-sm font-semibold whitespace-nowrap">{t.selected(count)}</span>
                </div>
                {actions.map(action => (
                    <button
                        key={action.key}
                        type="button"
                        disabled={action.disabled}
                        onClick={action.onClick}
                        className={`${action.secondary ? 'hidden sm:flex' : 'flex'} min-w-14 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium text-slate-700 disabled:opacity-30 sm:flex-none sm:flex-row sm:gap-2 sm:rounded-xl sm:px-3 sm:text-sm sm:whitespace-nowrap sm:hover:bg-slate-100 dark:text-slate-200 sm:dark:hover:bg-slate-700`}
                    >
                        {action.icon}
                        {action.label}
                    </button>
                ))}
                {actions.some(a => a.secondary) && <MoreMenu actions={actions.filter(a => a.secondary)} />}
            </div>
        </div>
    );
}

/** Phones: the secondary actions, in a menu that opens above the bar. */
function MoreMenu({ actions }: { actions: BarAction[] }) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const ref = usePopover(open, close);
    return (
        <div ref={ref} className="relative flex flex-1 sm:hidden">
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                aria-expanded={open}
                disabled={actions.every(a => a.disabled)}
                className="flex min-w-14 flex-1 flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium text-slate-700 disabled:opacity-30 dark:text-slate-200"
            >
                <EllipsisVertical className="size-5 shrink-0" />
                {t.more}
            </button>
            {open && (
                <div className="absolute right-1 bottom-full z-30 mb-2 w-56 overflow-hidden rounded-xl border border-slate-900/10 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-slate-800" role="menu">
                    {actions.map(action => (
                        <button
                            key={action.key}
                            type="button"
                            role="menuitem"
                            disabled={action.disabled}
                            onClick={() => { close(); action.onClick(); }}
                            className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-700"
                        >
                            <span className="text-slate-500 dark:text-slate-400">{action.icon}</span>{action.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
