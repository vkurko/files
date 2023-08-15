import type { RequestHandler } from './$types';
import { resolve, basename } from 'path';
import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { Readable } from 'stream';
import mime from 'mime';
import Config from '$lib/config';

export const GET: RequestHandler = async ({ url , request}) => {
    const path = url.searchParams.get('path');

    if (path) {
        const orig = resolve(Config.path.files, path);

        if (orig.startsWith(Config.path.files)) {
            try {
                const origStats = await getStats(orig);

                if (origStats) {
                    const stream = createReadStream(orig);

                    return new Response(
                        Readable.toWeb(stream) as ReadableStream,
                        {
                            status: 200,
                            headers: {
                                'Content-Disposition': 'attachment;filename="' + basename(path) + '"',
                                'Content-Type': getMimeType(orig),
                                'Content-Length': String(origStats.size)
                            }
                        }
                    );
                } else {
                    return new Response(null, { status: 404 });
                }
            } catch (err) {
                console.log(err);
            }
        }
    }

    return new Response('Something went wrong :(', { status: 400 });
};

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