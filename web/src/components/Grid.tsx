import { Check, File, Folder, ImageOff, Play } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import type { EntryKind } from '../../../shared/types';
import { endDrag, startDrag, useDropTarget, type DragPayload } from '../dnd';
import { requestSlot, watchVisibility, type Ticket } from '../thumbqueue';
import { useMediaQuery, type View } from '../hooks';
import { t } from '../i18n';

/** single: select only this; toggle: add/remove; range: from the last clicked one. */
export type SelectMode = 'single' | 'toggle' | 'range';

/** One tile, wherever it comes from (a folder, the trash). */
export type GridItem = {
    /** Unique within the grid; also the selection key. */
    key: string;
    name: string;
    kind: EntryKind;
    /** Thumbnail URL for photos and videos. */
    thumb?: string;
    /** Where opening goes: a client route (`isLink`) or a plain URL (files). None: it cannot be opened. */
    href?: string;
    isLink?: boolean;
    /** Small second line under the name (file size, days left in the trash). */
    detail?: string;
    /** Hover text; defaults to the name. */
    title?: string;
    /** Position in the viewer (files only, no folders); its thumbnail is the opening animation source. */
    slideIndex?: number;
    /** List view, wider screens: one value per column. */
    cells?: string[];
    /** List view, phones: the line under the name. */
    subtitle?: string;
    /** Folders: their path, where dragged items can be dropped. */
    dropPath?: string;
};

/** A list column; `from` is the breakpoint where it appears. */
export type GridColumn = { label: string; width: string; from?: 'sm' | 'lg'; align?: 'right' };

const columnClass = (c: GridColumn) =>
    `${c.from === 'lg' ? 'hidden lg:block' : 'hidden sm:block'} ${c.width} shrink-0 truncate ${c.align === 'right' ? 'text-right' : ''}`;

type Props = {
    items: GridItem[];
    selected: ReadonlySet<string>;
    /** Touch: while selecting, a tap toggles instead of opening. */
    selecting: boolean;
    onSelect: (index: number, mode: SelectMode) => void;
    /** Replaces the selection (rubber-band selection, clicking empty space). */
    onSelectionChange: (next: ReadonlySet<string>) => void;
    /** Replaces following `href` for an item (e.g. opening the lightbox); true when handled. */
    onActivate?: (index: number) => boolean;
    view?: View;
    /** List view: the columns after the name. */
    columns?: GridColumn[];
    /** Mouse: what dragging this item carries (null: it can't be dragged). */
    onDragItems?: (index: number) => { payload: DragPayload; label: string } | null;
};

const LONG_PRESS_MS = 450;
/** Pointer travel before a press on empty space becomes a rubber band. */
const DRAG_THRESHOLD = 4;

type Band = { x0: number; y0: number; x1: number; y1: number };

/** Distance from the viewport edge where dragging scrolls the page, and the top area covered by the header. */
const EDGE = 56;
const HEADER = 48;
const MAX_SCROLL_STEP = 14;

/**
 * The file grid, behaving like a photo gallery. Mouse: click opens; the check mark, Ctrl/Cmd+click
 * or Shift+click (range) select, and once something is selected a click toggles; dragging over
 * empty space selects with a rubber band, clicking empty space clears. Touch: tap opens, long-press
 * selects, then taps toggle; sliding the finger after a long-press selects up to the tile under it.
 * Keyboard: arrows move (Shift selects), Enter opens, Space toggles. Dragging near the top or
 * bottom edge scrolls the page.
 */
export const Grid = memo(function Grid({ items, selected, selecting, onSelect, onSelectionChange, onActivate, view = 'grid', columns = [], onDragItems }: Props) {
    // Dragging items onto folders is for the mouse; on touch a long-press selects instead.
    const finePointer = useMediaQuery('(pointer: fine)');
    const container = useRef<HTMLElement>(null);
    const [band, setBand] = useState<Band | null>(null);

    // Latest props for listeners that live outside React's render cycle.
    const latest = useRef({ items, selected, onSelectionChange });
    latest.current = { items, selected, onSelectionChange };

    /** Current gesture: a mouse rubber band, or a finger sliding after a long-press. */
    const gesture = useRef<
        | { kind: 'band'; startX: number; startY: number; base: ReadonlySet<string>; moved: boolean; x: number; y: number }
        | { kind: 'touch'; anchor: number; base: ReadonlySet<string>; x: number; y: number }
        | null
    >(null);
    const scrollFrame = useRef(0);

    /** Recomputes the selection for the gesture at its last pointer position. */
    const update = useCallback(() => {
        const g = gesture.current;
        const root = container.current;
        if (!g || !root) return;
        const { items, onSelectionChange } = latest.current;
        if (g.kind === 'band') {
            // Page coordinates, so the band keeps growing while the page scrolls.
            const px = g.x + window.scrollX, py = g.y + window.scrollY;
            const rect = { left: Math.min(g.startX, px), right: Math.max(g.startX, px), top: Math.min(g.startY, py), bottom: Math.max(g.startY, py) };
            const box = root.getBoundingClientRect();
            const originX = box.left + window.scrollX, originY = box.top + window.scrollY;
            setBand({ x0: rect.left - originX, y0: rect.top - originY, x1: rect.right - originX, y1: rect.bottom - originY });
            const next = new Set(g.base);
            for (const el of root.querySelectorAll<HTMLElement>('[data-key]')) {
                const r = el.getBoundingClientRect();
                const left = r.left + window.scrollX, top = r.top + window.scrollY;
                if (left < rect.right && left + r.width > rect.left && top < rect.bottom && top + r.height > rect.top) next.add(el.dataset.key!);
            }
            onSelectionChange(next);
        } else {
            const el = document.elementFromPoint(g.x, g.y)?.closest<HTMLElement>('[data-index]');
            if (!el || !root.contains(el)) return;
            const index = Number(el.dataset.index);
            const [from, to] = g.anchor < index ? [g.anchor, index] : [index, g.anchor];
            const next = new Set(g.base);
            for (let i = from; i <= to; i++) next.add(items[i].key);
            onSelectionChange(next);
        }
    }, []);

    /** Scrolls while the pointer is near the top or bottom edge, faster the closer it is. */
    const autoScroll = useCallback(() => {
        cancelAnimationFrame(scrollFrame.current);
        const step = () => {
            const g = gesture.current;
            if (!g || (g.kind === 'band' && !g.moved)) return;
            const top = HEADER + EDGE, bottom = window.innerHeight - EDGE;
            const delta = g.y < top ? -Math.min(1, (top - g.y) / EDGE) : g.y > bottom ? Math.min(1, (g.y - bottom) / EDGE) : 0;
            if (delta) {
                window.scrollBy(0, Math.round(delta * MAX_SCROLL_STEP));
                update();
            }
            scrollFrame.current = requestAnimationFrame(step);
        };
        scrollFrame.current = requestAnimationFrame(step);
    }, [update]);

    const endGesture = useCallback(() => {
        cancelAnimationFrame(scrollFrame.current);
        gesture.current = null;
        setBand(null);
    }, []);

    // Rubber band: starts on empty space only, with the mouse.
    const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
        if (e.pointerType !== 'mouse' || e.button !== 0) return;
        if ((e.target as Element).closest('[data-key]')) return;
        const additive = e.metaKey || e.ctrlKey || e.shiftKey;
        gesture.current = {
            kind: 'band', startX: e.clientX + window.scrollX, startY: e.clientY + window.scrollY,
            base: additive ? selected : new Set(), moved: false, x: e.clientX, y: e.clientY,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
        const g = gesture.current;
        if (g?.kind !== 'band') return;
        g.x = e.clientX;
        g.y = e.clientY;
        if (!g.moved && Math.hypot(g.x + window.scrollX - g.startX, g.y + window.scrollY - g.startY) < DRAG_THRESHOLD) return;
        if (!g.moved) {
            g.moved = true;
            autoScroll();
        }
        update();
    };

    const onPointerUp = () => {
        const g = gesture.current;
        if (g?.kind !== 'band') return;
        // A plain click on empty space clears the selection.
        if (!g.moved && g.base.size === 0) onSelectionChange(new Set());
        endGesture();
    };

    // After a long-press the finger selects by sliding; the page must not scroll meanwhile.
    const onLongPress = useCallback((index: number, x: number, y: number) => {
        const { items, selected, onSelectionChange } = latest.current;
        const base = new Set(selected).add(items[index].key);
        onSelectionChange(base);
        gesture.current = { kind: 'touch', anchor: index, base, x, y };
        autoScroll();
    }, [autoScroll]);

    useEffect(() => {
        const onMove = (e: TouchEvent) => {
            const g = gesture.current;
            if (g?.kind !== 'touch') return;
            if (e.cancelable) e.preventDefault();
            g.x = e.touches[0].clientX;
            g.y = e.touches[0].clientY;
            update();
        };
        const onEnd = () => { if (gesture.current?.kind === 'touch') endGesture(); };
        document.addEventListener('touchmove', onMove, { passive: false });
        document.addEventListener('touchend', onEnd);
        document.addEventListener('touchcancel', onEnd);
        return () => {
            document.removeEventListener('touchmove', onMove);
            document.removeEventListener('touchend', onEnd);
            document.removeEventListener('touchcancel', onEnd);
            cancelAnimationFrame(scrollFrame.current);
        };
    }, [update, endGesture]);

    // Keyboard: arrows move between tiles (Shift extends the selection), Space toggles.
    const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
        // The viewer or a dialog is on top: its keys (Space for a video, arrows to page) are not ours.
        if (document.querySelector('.pswp--open, [role="dialog"][aria-modal="true"]')) return;
        const tile = (e.target as Element).closest<HTMLElement>('[data-index]');
        const root = container.current;
        if (!root) return;
        const current = tile ? Number(tile.dataset.index) : -1;
        if (e.key === ' ' && tile) {
            e.preventDefault();
            onSelect(current, 'toggle');
            return;
        }
        const tiles = [...root.querySelectorAll<HTMLElement>('[data-index]')];
        if (!tiles.length) return;
        const columns = Math.max(1, tiles.filter(t => t.offsetTop === tiles[0].offsetTop).length);
        const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -Infinity, End: Infinity };
        if (!(e.key in moves) || e.altKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        const next = current < 0 ? 0 : Math.min(tiles.length - 1, Math.max(0, current + moves[e.key]));
        tiles[next].focus();
        tiles[next].scrollIntoView({ block: 'nearest' });
        // Arrows only move; Shift+arrows select from where the move started.
        if (e.shiftKey) {
            if (current >= 0 && !latest.current.selected.has(latest.current.items[current].key)) onSelect(current, 'toggle');
            onSelect(next, 'range');
        }
    };

    return (
        <main
            ref={container}
            className={view === 'list'
                ? 'relative flex flex-1 select-none flex-col p-1 pb-24 sm:p-2'
                : 'relative grid flex-1 select-none content-start grid-cols-[repeat(auto-fill,minmax(6.75rem,1fr))] gap-0.5 p-1 pb-24 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] sm:gap-1 sm:p-2'}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onKeyDown={onKeyDown}
        >
            {view === 'list' && (
                <div className="sticky top-12 z-10 -mx-1 -mt-1 mb-1 hidden items-center gap-3 border-b border-slate-900/10 bg-white/95 px-3 py-2 text-xs font-medium text-slate-500 backdrop-blur-sm sm:-mx-2 sm:-mt-2 sm:flex sm:px-4 dark:border-white/10 dark:bg-slate-900/95 dark:text-slate-400" aria-hidden>
                    <span className="min-w-0 flex-1 pl-13">{t.sortByName}</span>
                    {columns.map(c => <span key={c.label} className={columnClass(c)}>{c.label}</span>)}
                </div>
            )}
            {items.map((item, index) => (
                <Card
                    key={item.key}
                    item={item}
                    index={index}
                    view={view}
                    columns={columns}
                    onDragItems={finePointer && onDragItems ? () => onDragItems(index) : undefined}
                    selected={selected.has(item.key)}
                    selecting={selecting}
                    onSelect={mode => onSelect(index, mode)}
                    onLongPress={(x, y) => onLongPress(index, x, y)}
                    onActivate={onActivate ? () => onActivate(index) : undefined}
                >
                    {item.kind === 'dir' ? <FolderFace />
                        : item.kind === 'image' || item.kind === 'video' ? <MediaFace item={item} small={view === 'list'} />
                            : <FileFace />}
                </Card>
            ))}
            {band && (
                <div
                    className="pointer-events-none absolute z-10 rounded-sm border border-blue-500 bg-blue-500/15"
                    style={{ left: band.x0, top: band.y0, width: band.x1 - band.x0, height: band.y1 - band.y0 }}
                    aria-hidden
                />
            )}
        </main>
    );
});

type CardProps = {
    item: GridItem;
    index: number;
    view: View;
    columns: GridColumn[];
    onDragItems?: () => { payload: DragPayload; label: string } | null;
    selected: boolean;
    selecting: boolean;
    onSelect: (mode: SelectMode) => void;
    /** Touch long-press at a point: selects and starts selecting by sliding. */
    onLongPress: (x: number, y: number) => void;
    /** Returns true when it handled opening. */
    onActivate?: () => boolean;
    children: ReactNode;
};

function Card({ item, index, view, columns, onDragItems, selected, selecting, onSelect, onLongPress, onActivate, children }: CardProps) {
    const navigate = useNavigate();
    const drop = useDropTarget(item.dropPath);
    const press = useRef<{ timer: number; x: number; y: number } | null>(null);
    const longPressed = useRef(false);
    const lastPointer = useRef('mouse');

    const cancelPress = () => {
        if (press.current) clearTimeout(press.current.timer);
        press.current = null;
    };

    const open = () => {
        if (onActivate?.()) return;
        if (!item.href) return;
        if (item.isLink) navigate(item.href);
        else window.location.assign(item.href);
    };

    const dot = item.kind === 'dir' ? -1 : item.name.lastIndexOf('.');
    const label = dot > 0 ? item.name.slice(0, dot) : item.name;
    const ext = dot > 0 ? item.name.slice(dot + 1).toUpperCase() : '';

    const className = `group relative flex min-w-0 select-none rounded-lg text-left transition-colors [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:outline-blue-500 ${view === 'list' ? 'items-center gap-3 px-2 py-1.5' : 'flex-col items-center gap-1 p-1'} ${drop.over ? 'bg-blue-100 ring-2 ring-blue-500 dark:bg-blue-500/25' : selected ? 'bg-blue-100 dark:bg-blue-500/25' : 'hover:bg-slate-100 dark:hover:bg-slate-800'}`;

    const check = (
        <span
            role="checkbox"
            aria-label={item.name}
            aria-checked={selected}
            onClick={e => {
                e.preventDefault();
                e.stopPropagation();
                onSelect(e.shiftKey ? 'range' : 'toggle');
            }}
            className={`absolute grid place-items-center rounded-full border-2 transition-opacity ${view === 'list' ? '-top-1.5 -left-1.5 size-6' : 'top-1.5 left-1.5 size-7'} ${selected
                ? 'border-blue-600 bg-blue-600 text-white opacity-100'
                : `border-white bg-black/20 text-transparent shadow ${selecting ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}`}
        >
            <Check className={view === 'list' ? 'size-3.5' : 'size-4'} strokeWidth={3} />
        </span>
    );

    const handlers = {
        onPointerDown: (e: React.PointerEvent) => {
            lastPointer.current = e.pointerType;
            longPressed.current = false;
            if (e.pointerType === 'mouse') return;
            cancelPress();
            press.current = {
                x: e.clientX,
                y: e.clientY,
                timer: window.setTimeout(() => {
                    const { x, y } = press.current ?? { x: 0, y: 0 };
                    longPressed.current = true;
                    press.current = null;
                    navigator.vibrate?.(10);
                    onLongPress(x, y);
                }, LONG_PRESS_MS),
            };
        },
        onPointerMove: (e: React.PointerEvent) => {
            // Scrolling is not a long-press.
            if (press.current && Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > 10) cancelPress();
        },
        onPointerUp: cancelPress,
        onPointerCancel: cancelPress,
        onContextMenu: (e: React.MouseEvent) => {
            // Touch long-press would also open the browser's link menu.
            if (lastPointer.current !== 'mouse') e.preventDefault();
        },
        onClick: (e: React.MouseEvent) => {
            // Links still work for middle-click and "open in new tab"; plain clicks are handled here.
            e.preventDefault();
            if (longPressed.current) {
                longPressed.current = false;
                return;
            }
            // Enter on a focused tile (detail 0) opens it.
            if (e.detail === 0) return open();

            // Safari doesn't focus links on click; focus is where the arrow keys continue from.
            if (lastPointer.current !== 'touch') (e.currentTarget as HTMLElement).focus({ preventScroll: true });
            // As in photo galleries: a click opens; selecting is the check mark, Shift/Ctrl+click,
            // or any click once something is selected. A second click of a double-click does nothing.
            if (e.detail >= 2) return;
            if (e.shiftKey) onSelect('range');
            else if (e.metaKey || e.ctrlKey || selecting) onSelect('toggle');
            else open();
        },
    };

    // List row: thumbnail (with the check mark), the full name, then the columns; phones get a subtitle.
    const row = (
        <>
            <div className="relative size-10 shrink-0">
                {children}
                {check}
            </div>
            <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{item.name}</div>
                {item.subtitle && <div className="truncate text-xs text-slate-500 sm:hidden dark:text-slate-400">{item.subtitle}</div>}
            </div>
            {columns.map((c, i) => (
                <span key={c.label} className={`${columnClass(c)} text-sm text-slate-500 dark:text-slate-400`}>{item.cells?.[i] ?? ''}</span>
            ))}
        </>
    );

    const tile = (
        <>
            <div className={`relative aspect-square w-full transition-transform duration-150 ${selected ? 'scale-[0.92]' : ''}`}>
                {children}
                {ext && item.kind !== 'dir' && (
                    <span className="absolute bottom-1 left-1 rounded bg-white/85 px-1 py-px text-[10px] font-medium text-slate-700 dark:bg-slate-900/80 dark:text-slate-200">
                        {ext}
                    </span>
                )}
            </div>
            <span className="w-full truncate px-1 text-center text-sm">{label}</span>
            {item.detail && <span className="-mt-1 w-full truncate px-1 text-center text-xs text-slate-500 dark:text-slate-400">{item.detail}</span>}
            {check}
        </>
    );
    const body = view === 'list' ? row : tile;

    const drag = onDragItems ? {
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
            const data = onDragItems();
            if (data) startDrag(e, data.payload, data.label);
            else e.preventDefault();
        },
        onDragEnd: endDrag,
    } : { draggable: false };
    const common = { className, title: item.title ?? item.name, 'data-key': item.key, 'data-index': index, ...handlers, ...drag, ...drop.handlers };
    if (!item.href) return <button type="button" aria-pressed={selected} {...common}>{body}</button>;
    return item.isLink
        ? <Link to={item.href} {...common}>{body}</Link>
        : <a href={item.href} {...common}>{body}</a>;
}

/**
 * Selection state for a grid: `single`/`toggle`/`range` clicks, Ctrl/Cmd+A, Escape.
 * Keys are the grid items' keys.
 */
export function useGridSelection(items: GridItem[], options: { enabled?: boolean } = {}) {
    const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
    const anchor = useRef<number | null>(null);

    const onSelect = useCallback((index: number, mode: SelectMode) => {
        const key = items[index]?.key;
        if (key === undefined) return;
        setSelected(prev => {
            if (mode === 'single') return new Set([key]);
            const next = new Set(prev);
            if (mode === 'range' && anchor.current !== null) {
                const [from, to] = anchor.current < index ? [anchor.current, index] : [index, anchor.current];
                for (let i = from; i <= to; i++) next.add(items[i].key);
            } else if (!next.delete(key)) {
                next.add(key);
            }
            return next;
        });
        // Shift+click extends from the same anchor; without one, it starts here.
        if (mode !== 'range' || anchor.current === null) anchor.current = index;
    }, [items]);

    const clear = useCallback(() => {
        setSelected(new Set());
        anchor.current = null;
    }, []);

    // Keep only keys that still exist (after a refresh, move, delete).
    useEffect(() => {
        setSelected(prev => {
            const keys = new Set(items.map(i => i.key));
            const kept = [...prev].filter(k => keys.has(k));
            return kept.length === prev.size ? prev : new Set(kept);
        });
    }, [items]);

    const enabled = options.enabled ?? true;
    useEffect(() => {
        if (!enabled) return;
        const onKey = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement;
            if (target.closest('input, textarea, [contenteditable="true"]') || document.querySelector('[role="dialog"], .pswp--open')) return;
            if (e.key === 'Escape') clear();
            if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setSelected(new Set(items.map(i => i.key)));
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [enabled, items, clear]);

    return { selected, setSelected, onSelect, clear };
}

function FolderFace() {
    return (
        <div className="grid size-full place-items-center">
            <Folder className="size-3/5 fill-amber-300 text-amber-400" strokeWidth={1} />
        </div>
    );
}

function FileFace() {
    return (
        <div className="grid size-full place-items-center">
            <File className="size-2/5 text-slate-400" strokeWidth={1.25} />
        </div>
    );
}

function MediaFace({ item, small = false }: { item: GridItem; small?: boolean }) {
    const [failed, setFailed] = useState(!item.thumb);
    const src = useQueuedThumb(item.thumb);
    return (
        <div className="absolute inset-0 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
            {failed ? (
                <div className="grid size-full place-items-center text-slate-400">
                    <ImageOff className="size-1/3" strokeWidth={1.25} />
                </div>
            ) : (
                <img
                    ref={src.ref}
                    src={src.url}
                    alt=""
                    decoding="async"
                    draggable={false}
                    data-slide-index={item.slideIndex}
                    onLoad={src.loaded}
                    onError={() => { src.loaded(); setFailed(true); }}
                    className="size-full object-cover"
                />
            )}
            {item.kind === 'video' && (
                <div className="absolute inset-0 grid place-items-center">
                    <div className={`rounded-full bg-black/50 text-white backdrop-blur-sm ${small ? 'p-1' : 'p-2'}`}>
                        <Play className={`${small ? 'size-3' : 'size-5'} fill-current`} />
                    </div>
                </div>
            )}
        </div>
    );
}

/**
 * The thumbnail URL once the tile is near the screen and its turn has come (see thumbqueue.ts).
 * Scrolled away before it loaded: the request is dropped and made again on return.
 */
function useQueuedThumb(url: string | undefined) {
    const ref = useRef<HTMLImageElement>(null);
    const [shown, setShown] = useState<string | undefined>();
    const state = useRef<{ ticket: Ticket | null; loaded: boolean }>({ ticket: null, loaded: false });

    useEffect(() => {
        const el = ref.current;
        if (!url || !el) return;
        const s = state.current;
        s.loaded = false;
        setShown(undefined);
        const stop = watchVisibility(el, visible => {
            if (s.loaded) return;
            if (visible && !s.ticket) {
                s.ticket = requestSlot(() => setShown(url));
            } else if (!visible && s.ticket) {
                s.ticket.cancel();
                s.ticket = null;
                setShown(undefined); // removing the src aborts the download
            }
        });
        return () => {
            stop();
            s.ticket?.cancel();
            s.ticket = null;
        };
    }, [url]);

    const loaded = useCallback(() => {
        const s = state.current;
        s.loaded = true;
        s.ticket?.done();
        s.ticket = null;
    }, []);

    return { ref, url: shown, loaded };
}
