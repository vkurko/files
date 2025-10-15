import type {RequestHandler} from './$types';
import {resolve} from 'path';
import Config from '$lib/config';
import type {ConvertTypes, MediaExt} from '$lib/config';
import {getStats} from '$lib/stream/utils';
import {streamConverted} from '$lib/stream/converted';
import {streamOriginal, streamRange} from '$lib/stream/original';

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
                    const convert = getConvert(type, path);
                    if (convert) {
                        response = await streamConverted(path, orig, origStats, convert);
                    } else {
                        const range = request.headers.get('Range');
                        response = range ? streamRange(range, orig, origStats) : streamOriginal(orig, origStats);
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

function getConvert(type: keyof ConvertTypes|null, path: string) {
    if (type && type in Config.convert) {
        const convert = Config.convert[type];
        const ext = path.substring(path.lastIndexOf('.') + 1).toLowerCase() as MediaExt;
        return convert[ext] ?? convert.all;
    }
    return undefined;
}
