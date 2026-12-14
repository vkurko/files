import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAbort, Semaphore } from './convert.ts';

/** Occupies the only slot until `release` is called; resolves `started` once it runs. */
function blocker(semaphore: Semaphore) {
    let release!: () => void;
    let started!: () => void;
    const running = new Promise<void>(resolve => { started = resolve; });
    const done = semaphore.run(() => new Promise<void>(resolve => { release = resolve; started(); }));
    return { running, done, release: () => release() };
}

test('the newest waiting task runs first, none is dropped', async () => {
    const semaphore = new Semaphore(1);
    const order: number[] = [];
    const first = blocker(semaphore);
    await first.running;
    // Queued while the first one runs, oldest to newest (like scrolling down a folder).
    const waiting = [1, 2, 3].map(n => semaphore.run(async () => { order.push(n); }));
    first.release();
    await Promise.all([first.done, ...waiting]);
    assert.deepEqual(order, [3, 2, 1]);
});

test('a waiting task can still be cancelled', async () => {
    const semaphore = new Semaphore(1);
    const first = blocker(semaphore);
    await first.running;
    const controller = new AbortController();
    const cancelled = semaphore.run(async () => 'ran', controller.signal);
    const kept = semaphore.run(async () => 'kept');
    controller.abort();
    await assert.rejects(cancelled);
    first.release();
    assert.equal(await kept, 'kept');
    await first.done;
});

test('a waiter dropped for any reason fails as an abort, not as a broken file', async () => {
    const semaphore = new Semaphore(1);
    const first = blocker(semaphore);
    await first.running;
    const controller = new AbortController();
    const waiting = semaphore.run(async () => 'ran', controller.signal);
    controller.abort(new Error('aborted')); // what the HTTP server passes
    await assert.rejects(waiting, (err: unknown) => isAbort(err));
    first.release();
    await first.done;
});

test('a request that went away before queueing also fails as an abort', async () => {
    const controller = new AbortController();
    controller.abort(new Error('aborted'));
    await assert.rejects(new Semaphore(1).run(async () => 'ran', controller.signal), (err: unknown) => isAbort(err));
});
