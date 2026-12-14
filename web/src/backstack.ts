/**
 * The browser's Back (the phone's back button or gesture) closes what is open on top first —
 * a menu, a dialog, the viewer, the folder drawer, the selection — and only then goes to the
 * previous folder, as phone apps do.
 *
 * Browsers don't let a page intercept Back, so while anything is open one extra history entry
 * (a "guard", same URL) sits on top. Back removes it: we close the topmost layer, and put the guard
 * back if more layers are still open. Closed another way (X, Escape, a click), the last layer takes
 * the guard away again, so the next Back isn't wasted.
 *
 * The router never sees the guard: it is added with pushState, and the popstate events that only
 * concern it are stopped before the router's listener (ours runs first, in the capture phase).
 */
import { useEffect, useRef } from 'react';

const KEY = '__overlay';

/** Close functions of what is open, bottom to top. */
const layers: Array<() => void> = [];
/** Id of our guard entry while it exists. */
let guard: number | null = null;
let nextGuard = 1;
/** popstate events caused by our own history.back(), to be ignored. */
let ownBacks = 0;

function pushGuard() {
    guard = nextGuard++;
    history.pushState({ ...history.state, [KEY]: guard }, '');
}

window.addEventListener('popstate', event => {
    if (ownBacks > 0) {
        ownBacks--;
        event.stopImmediatePropagation();
        return;
    }
    const here = (history.state as Record<string, unknown> | null)?.[KEY];
    if (guard !== null && here !== guard && layers.length) {
        // Back left the guard: close the top layer only.
        event.stopImmediatePropagation();
        guard = null;
        layers.pop()?.();
        if (layers.length) pushGuard();
        return;
    }
    if (here !== undefined && !(here === guard && layers.length)) {
        // Arrived on a guard that no longer guards anything (left behind when a layer opened a new
        // page, e.g. a folder picked in the drawer): skip it, to the page before.
        event.stopImmediatePropagation();
        history.back();
    }
}, true);

/** Registers an open layer; returns the function to call once it has closed by other means. */
export function openLayer(close: () => void): () => void {
    layers.push(close);
    if (guard === null) pushGuard();
    return () => {
        const i = layers.indexOf(close);
        if (i === -1) return; // closed by Back: its guard is already gone
        layers.splice(i, 1);
        // Wait a moment: closing a menu often opens a dialog right away, which keeps the guard.
        setTimeout(() => {
            if (layers.length || guard === null) return;
            const here = (history.state as Record<string, unknown> | null)?.[KEY];
            if (here === guard) {
                ownBacks++;
                history.back();
            }
            guard = null;
        });
    };
}

/** While `open`, Back calls `close` instead of leaving the page. */
export function useBackToClose(open: boolean, close: () => void) {
    const latest = useRef(close);
    latest.current = close;
    useEffect(() => {
        if (!open) return;
        return openLayer(() => latest.current());
    }, [open]);
}
