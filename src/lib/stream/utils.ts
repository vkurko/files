import {stat} from 'fs/promises';
import mime from 'mime';
import {execFile} from 'child_process';
import type {Metadata} from 'sharp';

export function getStats(path: string) {
    return stat(path)
        .catch(err => {
            if (err.code === 'ENOENT') {
                return null;  // File does not exist
            }
            throw err;
        });
}

export function getMimeType(path: string) {
    return mime.getType(path) ?? 'application/octet-stream';
}

export function getNormalSize({ width, height, orientation }: Metadata) {
    return (orientation || 0) >= 5
        ? { width: height, height: width }
        : { width, height };
}

export async function getVideoSize(path: string) {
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
                resolve({
                    width: sizes[0],
                    height: sizes[1],
                    orientation: Number(sizes[2]) == 90 || Number(sizes[2]) == -90 ? 5 : 1
                } as Metadata);
            }
        });
    });
}