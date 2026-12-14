import { ChevronDown, Folder, House, LoaderCircle } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBackToClose } from '../backstack';
import type { Level } from '../access';

/** Closes a popover on outside pointer-down or Escape. */
export function usePopover(open: boolean, close: () => void) {
    const ref = useRef<HTMLDivElement>(null);
    useBackToClose(open, close);
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation(); // inside a dialog, Escape closes only the list
            close();
        };
        document.addEventListener('pointerdown', onDown);
        document.addEventListener('keydown', onKey, true);
        return () => {
            document.removeEventListener('pointerdown', onDown);
            document.removeEventListener('keydown', onKey, true);
        };
    }, [open, close]);
    return ref;
}

/**
 * Phones: the current folder's name. Tapping it lists the whole path, from the root down,
 * so any level is one tap away. Used in the header and in the folder picker.
 */
export function PathTitle({ levels, loading = false, onGo, menuClassName, className = 'sm:hidden' }: {
    /** From "All files" down to the current folder (see useAccess().levels). */
    levels: Level[];
    loading?: boolean;
    onGo: (dir: string) => void;
    /** Where the list opens, e.g. across the screen under the header. */
    menuClassName: string;
    className?: string;
}) {
    const [open, setOpen] = useState(false);
    const close = useCallback(() => setOpen(false), []);
    const ref = usePopover(open, close);
    const atTop = levels.length === 1;
    // Every level gets its own indent; deep paths get a smaller step so all of them fit.
    const step = Math.min(16, 128 / Math.max(levels.length - 1, 1));
    return (
        <div ref={ref} className={`min-w-0 flex-1 ${className}`}>
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                disabled={atTop}
                aria-expanded={open}
                className="flex h-10 max-w-full items-center gap-1 rounded-lg px-2 font-semibold hover:bg-slate-200 disabled:hover:bg-transparent dark:hover:bg-slate-700"
            >
                <span className="truncate">{levels.at(-1)!.name}</span>
                {loading
                    ? <LoaderCircle className="size-4 shrink-0 animate-spin text-slate-400" aria-label="Loading" />
                    : !atTop && <ChevronDown className="size-4 shrink-0 text-slate-400" />}
            </button>
            {open && (
                <div className={`${menuClassName} z-30 max-h-[70dvh] overflow-y-auto rounded-xl border border-slate-900/10 bg-white py-1 shadow-lg dark:border-white/10 dark:bg-slate-800`} role="menu">
                    {levels.map((level, i) => {
                        const current = i === levels.length - 1;
                        return (
                            <button
                                key={level.path}
                                type="button"
                                role="menuitem"
                                aria-current={current ? 'location' : undefined}
                                onClick={() => { close(); onGo(level.path); }}
                                className="flex w-full items-center gap-3 py-3 pr-4 text-left hover:bg-slate-100 aria-[current=location]:font-semibold dark:hover:bg-slate-700"
                                style={{ paddingLeft: `${16 + i * step}px` }}
                            >
                                {i === 0
                                    ? <House className="size-5 shrink-0 text-slate-500 dark:text-slate-400" />
                                    : <Folder className="size-5 shrink-0 text-amber-500" />}
                                <span className="truncate">{level.name}</span>
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
