import type { FileInfo } from '../shared/types.ts';
import { run, vipsInput } from './convert.ts';

/** Reading a header is quick; anything slower means a broken or huge file. */
const TIMEOUT_MS = 15_000;

/**
 * Photo details from `vipsheader -a`: size and the EXIF fields people look for. The raw EXIF value
 * comes before " (", e.g. `exif-ifd2-FNumber: 18/10 (f/1.8, Rational, …)`; the part in brackets is
 * formatted for the server's locale, so only the raw part is used.
 */
export async function imageInfo(path: string): Promise<FileInfo> {
    const out = await run('vipsheader', ['-a', vipsInput(path)], TIMEOUT_MS);
    return parseVipsHeader(out);
}

export function parseVipsHeader(out: string): FileInfo {
    const fields = new Map<string, string>();
    for (const line of out.split('\n')) {
        const colon = line.indexOf(': ');
        if (colon > 0) fields.set(line.slice(0, colon), line.slice(colon + 2));
    }
    const raw = (key: string) => {
        const value = fields.get(key);
        if (value === undefined) return undefined;
        const cut = value.indexOf(' (');
        const text = (cut >= 0 ? value.slice(0, cut) : value).trim();
        return text || undefined;
    };
    const num = (key: string) => {
        const text = raw(key);
        if (!text) return undefined;
        const [a, b] = text.split('/').map(Number);
        const value = b === undefined ? a : b ? a / b : NaN;
        return Number.isFinite(value) ? value : undefined;
    };

    const info: FileInfo = {};
    let width = num('width'), height = num('height');
    // EXIF orientations 5–8 turn the picture by 90°.
    if ((num('orientation') ?? 1) >= 5) [width, height] = [height, width];
    if (width && height) Object.assign(info, { width, height });

    const make = raw('exif-ifd0-Make');
    const model = raw('exif-ifd0-Model');
    // Models often repeat the brand ("Canon" + "Canon EOS R6").
    const camera = model && make && !model.toLowerCase().startsWith(make.toLowerCase()) ? `${make} ${model}` : model ?? make;
    if (camera) info.camera = camera;
    const lens = raw('exif-ifd2-LensModel');
    if (lens) info.lens = lens;

    const taken = raw('exif-ifd2-DateTimeOriginal') ?? raw('exif-ifd0-DateTime');
    // "2024:05:17 14:03:21" → "2024-05-17T14:03:21"
    const m = taken && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/.exec(taken);
    if (m && m[1] !== '0000') info.taken = `${m[1]}-${m[2]}-${m[3]}T${m[4]}`;

    const exposure = raw('exif-ifd2-ExposureTime');
    if (exposure) info.exposure = simplifyExposure(exposure);
    const aperture = num('exif-ifd2-FNumber');
    if (aperture) info.aperture = Math.round(aperture * 10) / 10;
    const iso = num('exif-ifd2-ISOSpeedRatings') ?? num('exif-ifd2-PhotographicSensitivity');
    if (iso) info.iso = iso;
    const focal = num('exif-ifd2-FocalLength');
    if (focal) info.focalLength = Math.round(focal * 10) / 10;
    const focal35 = num('exif-ifd2-FocalLengthIn35mmFilm');
    if (focal35) info.focal35 = focal35;

    const lat = gpsCoordinate(raw('exif-ifd3-GPSLatitude'), raw('exif-ifd3-GPSLatitudeRef'));
    const lon = gpsCoordinate(raw('exif-ifd3-GPSLongitude'), raw('exif-ifd3-GPSLongitudeRef'));
    if (lat !== undefined && lon !== undefined && !(lat === 0 && lon === 0)) info.gps = { lat, lon };
    return info;
}

/** "1/120" stays; "10/1200" becomes "1/120"; "2/1" becomes "2". */
function simplifyExposure(text: string): string {
    const [a, b] = text.split('/').map(Number);
    if (!b || !Number.isFinite(a)) return text;
    if (a >= b) return String(Math.round((a / b) * 10) / 10);
    return `1/${Math.round(b / a)}`;
}

/** "55/1 45/1 2100/100" + "N" → 55.7558… (degrees, minutes, seconds as rationals). */
function gpsCoordinate(value: string | undefined, ref: string | undefined): number | undefined {
    if (!value) return undefined;
    const parts = value.split(/\s+/).map(p => {
        const [a, b] = p.split('/').map(Number);
        return b === undefined ? a : a / b;
    });
    if (parts.length !== 3 || parts.some(p => !Number.isFinite(p))) return undefined;
    const degrees = parts[0] + parts[1] / 60 + parts[2] / 3600;
    return Math.round((/^[SW]/i.test(ref ?? '') ? -degrees : degrees) * 1e6) / 1e6;
}

type Probe = {
    streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; side_data_list?: Array<{ rotation?: number }>; tags?: { rotate?: string } }>;
    format?: { duration?: string; tags?: Record<string, string> };
};

/** Video details from ffprobe: resolution (as shown, rotation applied), length, codecs, recording time. */
export async function videoInfo(path: string): Promise<FileInfo> {
    const out = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], TIMEOUT_MS);
    return parseProbe(JSON.parse(out) as Probe);
}

export function parseProbe(probe: Probe): FileInfo {
    const info: FileInfo = {};
    const video = probe.streams?.find(s => s.codec_type === 'video');
    const audio = probe.streams?.find(s => s.codec_type === 'audio');
    if (video?.width && video.height) {
        const rotation = Math.abs(Number(video.side_data_list?.find(d => d.rotation !== undefined)?.rotation ?? video.tags?.rotate ?? 0));
        const turned = rotation === 90 || rotation === 270;
        info.width = turned ? video.height : video.width;
        info.height = turned ? video.width : video.height;
    }
    if (video?.codec_name) info.videoCodec = video.codec_name;
    if (audio?.codec_name) info.audioCodec = audio.codec_name;
    const duration = Number(probe.format?.duration);
    if (duration > 0) info.duration = Math.round(duration * 10) / 10;

    const tags = probe.format?.tags ?? {};
    // A tag written twice comes joined with ";": the first value is enough.
    const tag = (name: string) => Object.entries(tags).find(([k]) => k.toLowerCase() === name)?.[1]?.split(';')[0].trim();
    const created = tag('com.apple.quicktime.creationdate') ?? tag('creation_time');
    if (created && !created.startsWith('1970') && !created.startsWith('0000')) info.taken = created;
    const make = tag('com.apple.quicktime.make');
    const model = tag('com.apple.quicktime.model');
    const camera = [make, model && make && model.startsWith(make) ? model.slice(make.length).trim() : model].filter(Boolean).join(' ');
    if (camera) info.camera = camera;
    // ISO 6709, e.g. "+55.7558+037.6173+150.000/"
    const location = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(tag('com.apple.quicktime.location.iso6709') ?? tag('location') ?? '');
    if (location) info.gps = { lat: Number(location[1]), lon: Number(location[2]) };
    return info;
}
