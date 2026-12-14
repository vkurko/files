/**
 * Loads grid thumbnails a few at a time. Over plain HTTP a browser opens at most 6 connections to
 * a server; if all of them wait for thumbnails being made, a video, a preview or the next folder
 * waits too. So thumbnails get at most MAX_ACTIVE of them, the ones on screen now go first, and
 * a thumbnail that scrolls away before it starts loading gives its place up.
 */

const MAX_ACTIVE = 3;
/** Start loading a little before a tile scrolls into view. */
const MARGIN = '200px';

type Job = { start: () => void; state: 'waiting' | 'active' | 'over' };

let active = 0;
const waiting: Job[] = [];

function pump() {
    while (active < MAX_ACTIVE && waiting.length) {
        const job = waiting.pop()!; // newest first: what is on screen now
        job.state = 'active';
        active++;
        job.start();
    }
}

export type Ticket = {
    /** The image finished loading (or failed): frees its place. */
    done(): void;
    /** No longer wanted: leaves the queue, or frees its place if it was loading. */
    cancel(): void;
};

export function requestSlot(start: () => void): Ticket {
    const job: Job = { start, state: 'waiting' };
    waiting.push(job);
    const finish = () => {
        if (job.state === 'waiting') waiting.splice(waiting.indexOf(job), 1);
        else if (job.state === 'active') active--;
        job.state = 'over';
        pump();
    };
    queueMicrotask(pump); // let tiles that appear together queue up first, so the order holds
    return { done: finish, cancel: finish };
}

// One observer for all tiles.
const callbacks = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | null = null;

export function watchVisibility(el: Element, onChange: (visible: boolean) => void): () => void {
    observer ??= new IntersectionObserver(entries => {
        for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
    }, { rootMargin: `${MARGIN} 0px` });
    callbacks.set(el, onChange);
    observer.observe(el);
    return () => {
        callbacks.delete(el);
        observer?.unobserve(el);
    };
}
