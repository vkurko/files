/**
 * Dragging selected files onto a folder (in the tree or in the grid) to move them, or to copy them
 * with Option/Alt held, as in desktop file managers. Mouse only.
 */
import { useEffect, useRef, useState } from 'react';
import { join } from './api';
import { useAccess } from './access';

export type DragPayload = { from: string; names: string[] };
export type DropDetail = DragPayload & { op: 'move' | 'copy'; dest: string };

/** The page's own drags carry this type; other drags (files from the desktop, text) are ignored. */
const DRAG_TYPE = 'application/x-files-items';
export const DROP_EVENT = 'files:drop';
/** Hovering this long over a collapsed tree folder opens it. */
const SPRING_MS = 700;

/** Drop targets can't read the dragged data until the drop, so the drag in progress is kept here. */
let current: DragPayload | null = null;

export function startDrag(e: React.DragEvent, payload: DragPayload, label: string) {
    current = payload;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData(DRAG_TYPE, '1');
    e.dataTransfer.setData('text/plain', payload.names.join('\n'));
    // A small label under the pointer instead of a picture of the whole tile.
    const ghost = document.createElement('div');
    ghost.textContent = label;
    ghost.style.cssText = 'position:fixed;top:-100px;left:0;max-width:260px;padding:6px 12px;border-radius:10px;background:#2563eb;color:#fff;font:500 13px system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    document.body.append(ghost);
    e.dataTransfer.setDragImage(ghost, -12, -12);
    setTimeout(() => ghost.remove());
}

export function endDrag() {
    current = null;
}

/** Not a dragged folder nor anything inside it: nothing can go there, at any depth. */
function outsideDragged(dest: string, payload: DragPayload): boolean {
    return payload.names.every(name => {
        const path = join(payload.from, name);
        return dest !== path && !dest.startsWith(path + '/');
    });
}

/** Not into the folder the items are in, nor into a dragged folder or anything inside it. */
export function canDropInto(dest: string, payload = current): boolean {
    return !!payload && dest !== payload.from && outsideDragged(dest, payload);
}

/**
 * Whether hovering may open the folder. This includes the folder the items are in: they can't be
 * dropped there, but they can go into its subfolders.
 */
function canOpen(dest: string, payload = current): boolean {
    return !!payload && outsideDragged(dest, payload);
}

const opOf = (e: React.DragEvent): 'move' | 'copy' => (e.altKey || e.ctrlKey ? 'copy' : 'move');

/**
 * Makes an element a drop target for folder `dest`. `over` is true while a valid drag is above it;
 * `onSpring` runs after hovering a while (to open a collapsed folder).
 */
export function useDropTarget(dest: string | undefined, onSpring?: () => void) {
    const [over, setOver] = useState(false);
    const timer = useRef(0);
    useEffect(() => () => clearTimeout(timer.current), []);

    const { canEditAt } = useAccess();
    const ours = (e: React.DragEvent) => dest !== undefined && e.dataTransfer.types.includes(DRAG_TYPE);
    // Only folders where the user may change things take drops.
    const accepts = (e: React.DragEvent) => ours(e) && canEditAt(dest!) && canDropInto(dest!);
    const leave = () => {
        clearTimeout(timer.current);
        timer.current = 0;
        setOver(false);
    };

    const handlers = dest === undefined ? {} : {
        onDragEnter: (e: React.DragEvent) => {
            if (onSpring && !timer.current && ours(e) && canOpen(dest!)) timer.current = window.setTimeout(onSpring, SPRING_MS);
            if (!accepts(e)) return;
            e.preventDefault();
            setOver(true);
        },
        onDragOver: (e: React.DragEvent) => {
            if (!accepts(e)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = opOf(e);
            setOver(true);
        },
        onDragLeave: (e: React.DragEvent) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) leave();
        },
        onDrop: (e: React.DragEvent) => {
            if (!accepts(e) || !current) return;
            e.preventDefault();
            e.stopPropagation();
            leave();
            const detail: DropDetail = { ...current, op: opOf(e), dest: dest! };
            endDrag();
            window.dispatchEvent(new CustomEvent<DropDetail>(DROP_EVENT, { detail }));
        },
    };
    return { over, handlers };
}
