import { extname } from 'node:path';
import type { EntryKind } from '../shared/types.ts';

/** Images browsers can display as is. */
const BROWSER_IMAGES = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp']);
/** Images that need conversion before a browser can display them. */
const CONVERTIBLE_IMAGES = new Set(['heic', 'heif', 'tif', 'tiff']);
const VIDEOS = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', '3gp', 'mts', 'm2ts', 'mpg', 'mpeg', 'wmv']);
/** Image formats libvips (as packaged in the image) can read for thumbnails. */
const THUMBNAILABLE_IMAGES = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'heic', 'heif', 'tif', 'tiff']);

/** Browser-native images bigger than this are shown as a downscaled preview first. */
const PREVIEW_ABOVE_BYTES = 3 * 1024 * 1024;

export function extOf(name: string): string {
    return extname(name).slice(1).toLowerCase();
}

export function kindOf(name: string, isDir: boolean): EntryKind {
    if (isDir) return 'dir';
    const ext = extOf(name);
    if (BROWSER_IMAGES.has(ext) || CONVERTIBLE_IMAGES.has(ext)) return 'image';
    if (VIDEOS.has(ext)) return 'video';
    return 'file';
}

export function isVideo(name: string): boolean {
    return VIDEOS.has(extOf(name));
}

export function canThumbnail(name: string): boolean {
    const ext = extOf(name);
    return THUMBNAILABLE_IMAGES.has(ext) || VIDEOS.has(ext);
}

/** Whether the lightbox should load a generated preview instead of the original image. */
export function needsPreview(name: string, size: number): boolean {
    const ext = extOf(name);
    if (CONVERTIBLE_IMAGES.has(ext)) return true;
    if (ext === 'gif') return false; // keep animation
    // Previews are made by libvips, which reads only these (not BMP, as packaged in the image).
    return BROWSER_IMAGES.has(ext) && THUMBNAILABLE_IMAGES.has(ext) && size > PREVIEW_ABOVE_BYTES;
}

const MIME: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    avif: 'image/avif', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff',
    tiff: 'image/tiff', svg: 'image/svg+xml', ico: 'image/x-icon',
    mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
    avi: 'video/x-msvideo', '3gp': 'video/3gpp', mts: 'video/mp2t', m2ts: 'video/mp2t', mpg: 'video/mpeg',
    mpeg: 'video/mpeg', wmv: 'video/x-ms-wmv',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg',
    opus: 'audio/opus',
    pdf: 'application/pdf', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8',
    json: 'application/json', xml: 'application/xml', csv: 'text/csv; charset=utf-8',
    html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8',
    zip: 'application/zip', '7z': 'application/x-7z-compressed', rar: 'application/vnd.rar',
    gz: 'application/gzip', tar: 'application/x-tar',
};

export function mimeOf(name: string): string {
    return MIME[extOf(name)] ?? 'application/octet-stream';
}
