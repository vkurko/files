import type { RequestHandler } from './$types';
import { resolve, dirname } from 'path';
import { createReadStream, Stats, existsSync } from 'fs';
import { stat, utimes, mkdir } from 'fs/promises';
import { Readable } from 'stream';
import mime from 'mime';
import { spawn } from 'child_process';
import Config from '$lib/config';
import type { Convert, ConvertTypes, ConvertType, ImageType } from '$lib/config';

export const GET: RequestHandler = async ({ url , request}) => {
    const path = url.searchParams.get('path');
    const type = url.searchParams.get('convert') as keyof ConvertTypes|null;

    if (path) {
        const orig = resolve(Config.path.files, path);

        if (orig.startsWith(Config.path.files)) {
            try {
                const origStats = await getStats(orig);

                if (origStats) {
                    const mtime = origStats.mtime.toUTCString();
                    if (request.headers.get('If-Modified-Since') === mtime) {
                        return new Response(null, { status: 304 });
                    }

                    let response;
                    if (type && type in Config.convert) {
                        response = await streamConverted(path, orig, origStats, Config.convert[type]);
                    } else {
                        response = await streamOrig(orig, origStats, undefined, request);
                    }

                    if (response) {
                        response.headers.append('Cache-Control', 'no-cache');
                        response.headers.append('Last-Modified', mtime);
                        return response;
                    }
                }
            } catch (err) {
                console.log(err);
            }
        }
    }

    return new Response('Something went wrong :(', { status: 400 });
};

async function streamConverted(path: string, orig: string, origStats: Stats, type: ConvertType) {
    const img = path.substring(path.lastIndexOf('.') + 1) as ImageType;
    const convert = type[img] ?? type.all;

    return convert && convert.cache
        ? streamCached(path, orig, origStats, convert)
        : streamOrig(orig, origStats, convert);
}

async function streamOrig(orig: string, origStats: Stats, convert?: Convert, request?: Request) {
    if (convert) {
        const stream = new ReadableStream({
            start(controller) {
                const mimeType = mime.getType(orig) ?? '';
                let size = convert.size ?? 'original';
                let ps;
                if (mimeType.startsWith('video/')) {
                    if (size === 'original') {
                        ps = spawn('ffmpeg', [
                            '-i', orig,
                            '-frames:v', '1',
                            '-vf', 'thumbnail=2',
                            '-v', 'quiet',
                            '-f', 'webp',
                            'pipe:1'
                        ]);
                    } else {
                        size = size.startsWith('x') ? size.replace('x', '-1:') : size.replace('x', ':-1');
                        ps = spawn('ffmpeg', [
                            '-i', orig,
                            '-frames:v', '1',
                            '-vf', 'thumbnail=2,scale=' + size,
                            '-v', 'quiet',
                            '-f', 'webp',
                            'pipe:1'
                        ]);
                    }
                } else {
                    if (size === 'original') {
                        ps = spawn('vips', ['copy', orig, '.' + convert.to]);
                    } else {
                        ps = spawn('vipsthumbnail', [orig, '-o', '.' + convert.to, '--size', size]);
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
    } else {
        const range = request?.headers.get('Range');
        if (range) {
            const positions = range.replace(/bytes=/, '').split('-');
            const start = parseInt(positions[0], 10);
            const total = origStats.size;
            const end = positions[1] ? parseInt(positions[1], 10) : total - 1;
            const chunksize = (end - start) + 1;

            const stream = createReadStream(orig, { start: start, end: end });

            return new Response(
                Readable.toWeb(stream) as ReadableStream,
                {
                    status: 206,
                    headers: {
                        'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
                        'Content-Type': getMimeType(orig),
                        'Content-Length': String(chunksize)
                    }
                }
            );
        }

        const stream = createReadStream(orig);

        return new Response(
            Readable.toWeb(stream) as ReadableStream,
            {
                status: 200,
                headers: {
                    'Content-Type': getMimeType(orig),
                    'Content-Length': String(origStats.size)
                }
            }
        );
    }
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

    return new Promise(function (resolve, reject) {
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
                size = size.startsWith('x') ? size.replace('x', '-1:') : size.replace('x', ':-1');
                ps = spawn('ffmpeg', [
                    '-i', orig,
                    '-frames:v', '1',
                    '-vf', 'thumbnail=2,scale=' + size,
                    '-v', 'quiet',
                    '-y',
                    cache
                ]);
            }
        } else {
            if (size === 'original') {
                ps = spawn('vips', ['copy', orig, cache]);
            } else {
                ps = spawn('vipsthumbnail', [orig, '-o', cache + '[Q=100,strip]', '--size', size]);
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

function getStats(path: string) {
    return stat(path)
        .catch(err => {
            if (err.code === 'ENOENT') {
                return null;  // File does not exist
            }
            throw err;
        });
}

function getMimeType(path: string) {
    return mime.getType(path) ?? 'application/octet-stream';
}