import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Stats } from 'node:fs';
import { mkdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Config } from './config.ts';
import { isVideo } from './media.ts';
import { HttpError } from './paths.ts';

import { cacheFile, type Variant } from './cachepath.ts';

export type { Variant };

/**
 * A cached file carries its source's mtime. Node rounds Stats.mtime to whole milliseconds while
 * mtimeMs keeps the fraction, so the two can differ by up to 1 ms: compare with that tolerance.
 */
export const sameMtime = (a: number, b: number) => Math.abs(a - b) < 1;

/** The request went away: never a reason to mark a file as broken. */
const abortError = () => new DOMException('The request went away while waiting', 'AbortError');

/**
 * Limits how many conversions run at once; waiting callers can give up via AbortSignal.
 * The newest waiter goes first: when someone scrolls through a big folder, the thumbnails now on
 * screen are made before the ones scrolled past (those still come, just later).
 */
export class Semaphore {
    private active = 0;
    private readonly queue: Array<() => void> = [];
    private readonly limit: number;

    constructor(limit: number) {
        this.limit = limit;
    }

    async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
        await this.acquire(signal);
        try {
            return await task();
        } finally {
            this.active--;
            this.queue.pop()?.();
        }
    }

    private acquire(signal?: AbortSignal): Promise<void> {
        if (signal?.aborted) throw abortError();
        if (this.active < this.limit) {
            this.active++;
            return Promise.resolve();
        }
        return new Promise((resolve, reject) => {
            const wake = () => {
                signal?.removeEventListener('abort', onAbort);
                this.active++;
                resolve();
            };
            const onAbort = () => {
                const i = this.queue.indexOf(wake);
                if (i !== -1) this.queue.splice(i, 1);
                // Always an AbortError, whatever reason the caller gave (the HTTP server gives a plain
                // Error): otherwise a request the browser dropped would mark the file as broken.
                reject(abortError());
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            this.queue.push(wake);
        });
    }
}

export function run(cmd: string, args: string[], timeoutMs = 120_000): Promise<string> {
    return new Promise((resolve, reject) => {
        const ps = spawn(cmd, args, {
            stdio: ['ignore', 'pipe', 'pipe'],
            // English messages in logs; keep the UTF-8 ctype so non-ASCII file names work.
            env: { ...process.env, LC_MESSAGES: 'C' },
            timeout: timeoutMs,
        });
        let stdout = '';
        let stderr = '';
        ps.stdout.on('data', chunk => { if (stdout.length < 1_000_000) stdout += chunk; });
        ps.stderr.on('data', chunk => { if (stderr.length < 4000) stderr += chunk; });
        ps.on('error', reject);
        ps.on('close', (code, signal) => {
            if (code === 0) resolve(stdout);
            else reject(new Error(`${cmd} exited with ${code ?? signal}: ${stderr.trim()}`));
        });
    });
}

export const isAbort = (err: unknown) => err instanceof Error && err.name === 'AbortError';

/** libvips parses `[options]` at the end of a filename; an empty suffix makes any name safe. */
export const vipsInput = (path: string) => path + '[]';

async function imageSize(path: string): Promise<{ width: number; height: number }> {
    const out = await run('vipsheader', ['-a', vipsInput(path)]);
    const field = (name: string) => Number(new RegExp(`^${name}: (\\d+)`, 'm').exec(out)?.[1] ?? NaN);
    let width = field('width');
    let height = field('height');
    if (!(width > 0 && height > 0)) throw new Error(`Cannot read size of ${path}`);
    // EXIF orientations 5–8 rotate by 90°; vipsthumbnail applies them automatically.
    if (field('orientation') >= 5) [width, height] = [height, width];
    return { width, height };
}

async function imageToWebp(src: string, dest: string, variant: Variant, config: Config): Promise<void> {
    let size: string;
    let quality: number;
    if (variant === 'thumb') {
        // Short side = thumb size, so the square grid cell is fully covered.
        const { width, height } = await imageSize(src);
        size = width >= height ? `x${config.thumb.size}>` : `${config.thumb.size}x>`;
        quality = config.thumb.quality;
    } else {
        size = `${config.preview.size}x${config.preview.size}>`;
        quality = config.preview.quality;
    }
    await run('vipsthumbnail', [vipsInput(src), '--size', size, '-o', `${dest}[Q=${quality},keep=icc]`]);
}

/**
 * One frame of a video, as a PNG. Only key frames are decoded (`-skip_frame nokey`): a full frame
 * of a phone video is costly to decode on a small CPU, a key frame needs no others. For a thumbnail
 * ffmpeg also scales it down right away (short side = `shortSide`), so no full-size image is
 * written and read again. Rotation from the video's metadata is applied by ffmpeg.
 * PNG: JPEG encoding refuses some limited-range videos.
 */
async function videoFrame(src: string, dest: string, shortSide?: number): Promise<void> {
    const scale = shortSide ? ['-vf', `scale=${shortSide}:${shortSide}:force_original_aspect_ratio=increase`] : [];
    const args = (seek: boolean) => [
        '-v', 'error', '-nostdin', '-skip_frame', 'nokey',
        ...(seek ? ['-ss', '1'] : []),
        '-i', src, '-an', '-sn', '-frames:v', '1', ...scale, '-y', dest,
    ];
    // Skip the first second (often black or blurry). For clips of a second or less there is no
    // key frame there, and ffmpeg fails or writes nothing: fall back to the first frame.
    await run('ffmpeg', args(true)).catch(() => {});
    if (!(await stat(dest).catch(() => null))?.size) {
        await run('ffmpeg', args(false));
    }
}

export class Converter {
    private readonly semaphore: Semaphore;
    private readonly inflight = new Map<string, Promise<string>>();
    /** Files that failed to convert, by cache path → source mtime, so they are not retried on every view. */
    private readonly failed = new Map<string, number>();
    private readonly config: Config;

    constructor(config: Config) {
        this.config = config;
        this.semaphore = new Semaphore(config.convertConcurrency);
    }

    /** After the cache is cleaned, broken files get another chance. */
    forgetFailures() {
        this.failed.clear();
    }

    cachePath(variant: Variant, relPath: string): string {
        return cacheFile(this.config.cacheRoot, variant, relPath);
    }

    /**
     * Returns the path of an up-to-date cached variant, generating it if needed.
     * The cache file's mtime mirrors the source's, which is how staleness is detected.
     */
    async get(variant: Variant, srcPath: string, srcStats: Stats, relPath: string, signal?: AbortSignal): Promise<string> {
        const dest = this.cachePath(variant, relPath);
        const srcMtime = srcStats.mtimeMs;

        const cached = await stat(dest).catch(() => null);
        if (cached && sameMtime(cached.mtimeMs, srcMtime)) return dest;
        if (this.failed.get(dest) === srcMtime) throw new HttpError(415, 'Preview is not available for this file');

        let job = this.inflight.get(dest);
        if (!job) {
            job = this.semaphore
                .run(() => this.generate(variant, srcPath, srcStats, dest), signal)
                .then(
                    () => dest,
                    err => {
                        if (isAbort(err)) throw err;
                        this.failed.set(dest, srcMtime);
                        console.error(`[convert] ${variant} failed for ${relPath}: ${err instanceof Error ? err.message : err}`);
                        throw new HttpError(415, 'Preview is not available for this file');
                    },
                )
                .finally(() => this.inflight.delete(dest));
            this.inflight.set(dest, job);
        }
        try {
            return await job;
        } catch (err) {
            // The job was started by another request that has since gone away: start our own.
            if (isAbort(err) && !signal?.aborted) return this.get(variant, srcPath, srcStats, relPath, signal);
            throw err;
        }
    }

    private async generate(variant: Variant, srcPath: string, srcStats: Stats, dest: string): Promise<void> {
        await mkdir(dirname(dest), { recursive: true });
        const tmpId = randomBytes(6).toString('hex');
        const tmp = `${dest}.${tmpId}.tmp.webp`;
        const frame = `${dest}.${tmpId}.frame.png`;
        try {
            if (isVideo(srcPath)) {
                await videoFrame(srcPath, frame, variant === 'thumb' ? this.config.thumb.size : undefined);
                await imageToWebp(frame, tmp, variant, this.config);
            } else {
                await imageToWebp(srcPath, tmp, variant, this.config);
            }
            await utimes(tmp, srcStats.atime, srcStats.mtime);
            // Atomic: readers never see a half-written file.
            await rename(tmp, dest);
        } finally {
            await rm(tmp, { force: true });
            await rm(frame, { force: true });
        }
    }
}
