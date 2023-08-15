import type { PageServerLoad } from './$types';
import { resolve, relative } from 'path';
import { readdir } from 'fs/promises';
import { execFile } from 'child_process';
import mime from 'mime';
import sharp from 'sharp';
import type { Metadata } from 'sharp';
import Config from '$lib/config';

export const load: PageServerLoad = async function({ params }) {
    return {
        path: params.path == '' ? [] : params.path.split('/'),
        entries: await getEntries(params.path)
    };
}

async function getEntries(path: string) {
    path = resolve(Config.path.files, path);

    try {
        return Promise.all(
            (await readdir(path, { withFileTypes: true }))
                .map(async dirent => {
                    path = resolve(dirent.path, dirent.name);

                    const entry: Entry = {
                        name: dirent.name,
                        path: relative(Config.path.files, path),
                        dir: dirent.isDirectory(),
                    };

                    if (!entry.dir) {
                        // Add mime type
                        entry.mime = mime.getType(path);

                        if (entry.mime?.startsWith('image/')) {
                            // Add width & height
                            // Object.assign(entry, getNormalSize(await sharp(path).metadata()));
                        } else if (entry.mime?.startsWith('video/')) {
                            // Object.assign(entry, getNormalSize(await getVideoSize(path)));
                        }
                    }

                    return entry;
                })
        );
    } catch (err) {
        return [];
    }
}

function getNormalSize({ width, height, orientation }: Metadata) {
    return (orientation || 0) >= 5
        ? { width: height, height: width }
        : { width, height };
}

async function getVideoSize(path: string) {
    return new Promise((resolve, reject) => {
        execFile('ffprobe', [
            '-select_streams', 'v',
            '-show_entries', 'stream=width,height:stream_side_data=rotation',
            '-of', 'csv=p=0:s=x',
            '-v', 'quiet',
            path
        ], (error, stdout, stderr) => {
            if (error) {
                reject(stderr);
            } else {
                const sizes = stdout.split('x');
                resolve({width: sizes[0], height: sizes[1], orientation: Number(sizes[2]) == 90 || Number(sizes[2]) == -90 ? 5 : 1});
            }
        });
    });
}

export type Entry = {
    name: string,
    path: string,
    dir: boolean,
    mime?: string|null,
    height?: number,
    width?: number
};
