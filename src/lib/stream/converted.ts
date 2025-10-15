import {createReadStream, existsSync, Stats} from 'fs';
import Config from '$lib/config';
import mime from 'mime';
import {spawn} from 'child_process';
import {dirname, resolve} from 'path';
import sharp from 'sharp';
import {Readable} from 'stream';
import {mkdir, utimes} from 'fs/promises';
import type {Convert} from '$lib/config';
import {getMimeType, getNormalSize, getStats, getVideoSize} from '$lib/stream/utils';

export async function streamConverted(path: string, orig: string, origStats: Stats, convert: Convert) {
    return convert.cache
        ? streamCached(path, orig, origStats, convert)
        : streamNoCache(orig, convert);
}

async function streamCached(path: string, orig: string, origStats: Stats, convert: Convert) {
    const size = convert.size ?? 'original';
    const cache = resolve(Config.path.cache, path, size + '.' + convert.to);

    let cacheStats = await getStats(cache);
    if (!cacheStats || cacheStats.mtime.getTime() !== origStats.mtime.getTime()) {
        await createCache(orig, cache, size, origStats);
        cacheStats = await getStats(cache);
    }

    if (cacheStats) {
        const stream = createReadStream(cache);

        return new Response(
            Readable.toWeb(stream) as ReadableStream,
            {
                status: 200,
                headers: {
                    'Content-Type': getMimeType(cache),
                    'Content-Length': String(cacheStats.size)
                },
            }
        );
    }

    return null;
}

async function createCache(orig: string, cache: string, size: string, origStats: Stats) {
    const dir = dirname(cache);
    if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true });
    }

    return new Promise(async function (resolve, reject) {
        const mimeType = mime.getType(orig) ?? '';
        let ps;
        if (mimeType.startsWith('video/')) {
            if (size === 'original') {
                ps = spawn('ffmpeg', [
                    '-i', orig,
                    '-frames:v', '1',
                    '-vf', 'thumbnail=2',
                    '-v', 'quiet',
                    '-y',
                    cache
                ]);
            } else {
                const {width, height} = getNormalSize(await getVideoSize(orig));
                ps = spawn('ffmpeg', [
                    '-i', orig,
                    '-frames:v', '1',
                    '-vf', 'thumbnail=2,scale=' + (width > height ? '-1:' + size : size + ':-1'),
                    '-v', 'quiet',
                    '-y',
                    cache
                ]);
            }
        } else {
            if (size === 'original') {
                ps = spawn('vips', ['copy', orig, cache]);
            } else {
                const {width, height} = getNormalSize(await sharp(orig).metadata());
                ps = spawn('vipsthumbnail', [
                    orig,
                    '-o', cache + '[Q=100,strip]',
                    '--size', width > height ? 'x' + size : size + 'x'
                ]);
            }
        }

        ps.on('close', code => {
            utimes(cache, origStats.atime, origStats.mtime);
            resolve(code);
        });
        ps.on('error', reject);
    });

    // return sharp(orig)
    //     .rotate()
    //     .resize(220, 220, {fit: 'inside'})
    //     .toFile(cache)
    //     .then(() => {utimes(cache, origStats.atime, origStats.mtime); console.timeEnd(orig);});
}

async function streamNoCache(orig: string, convert: Convert) {
    const stream = new ReadableStream({
        async start(controller) {
            const mimeType = mime.getType(orig) ?? '';
            const size = convert.size ?? 'original';
            let ps;
            if (mimeType.startsWith('video/')) {
                // Convert video to image
                let scale = '';
                if (size !== 'original') {
                    const {width, height} = getNormalSize(await getVideoSize(orig));
                    scale = ',scale=' + (width > height ? '-1:' + size : size + ':-1')
                }
                ps = spawn('ffmpeg', [
                    '-i', orig,
                    '-frames:v', '1',
                    '-vf', 'thumbnail=2' + scale,
                    '-v', 'quiet',
                    '-f', convert.to,
                    'pipe:1'
                ]);
            } else {
                // Convert image to image
                if (size === 'original') {
                    ps = spawn('vips', ['copy', orig, '.' + convert.to]);
                } else {
                    const {width, height} = getNormalSize(await sharp(orig).metadata());
                    ps = spawn('vipsthumbnail', [
                        orig,
                        '-o', '.' + convert.to,
                        '--size', width > height ? 'x' + size : size + 'x'
                    ]);
                }
            }
            ps.stdout.on('data', controller.enqueue.bind(controller));
            ps.on('close', controller.close.bind(controller));
            ps.on('error', controller.error.bind(controller));
        },
        type: 'bytes'
    });

    return new Response(
        stream,
        {
            status: 200,
            headers: {
                'Content-Type': getMimeType('image.' + convert.to)
            }
        }
    );
}
