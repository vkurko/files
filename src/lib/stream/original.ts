import {createReadStream, Stats} from 'fs';
import {Readable} from 'stream';
import {getMimeType} from '$lib/stream/utils';

export function streamOriginal(orig: string, origStats: Stats) {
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

export function streamRange(range: string, orig: string, origStats: Stats) {
    const positions = range.replace(/bytes=/, '').split('-');
    const start = parseInt(positions[0], 10);
    const total = origStats.size;
    const end = positions[1] ? parseInt(positions[1], 10) : total - 1;
    const chunkSize = (end - start) + 1;

    const stream = createReadStream(orig, { start: start, end: end });

    return new Response(
        Readable.toWeb(stream) as ReadableStream,
        {
            status: 206,
            headers: {
                'Content-Range': 'bytes ' + start + '-' + end + '/' + total,
                'Content-Type': getMimeType(orig),
                'Content-Length': String(chunkSize)
            }
        }
    );
}
