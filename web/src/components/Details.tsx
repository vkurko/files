import { useQuery } from '@tanstack/react-query';
import { Download, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FileInfo } from '../../../shared/types';
import { lang, t } from '../i18n';
import { InfoList, Modal } from './ui';

type Row = [string, ReactNode];

/**
 * "Details" of a file or folder: the rows the caller already knows (type, size, dates, place),
 * then what the server reads from the file itself (dimensions, length, camera data).
 */
export function DetailsDialog({ title, rows, queryKey, load, footer, onClose }: {
    title: string;
    rows: Row[];
    queryKey: unknown[];
    load: (signal: AbortSignal) => Promise<FileInfo>;
    footer?: ReactNode;
    onClose: () => void;
}) {
    const details = useQuery({ queryKey: ['details', ...queryKey], queryFn: ({ signal }) => load(signal), staleTime: 60_000 });
    return (
        <Modal title={title} onClose={onClose} footer={footer}>
            <InfoList rows={[...rows, ...(details.data ? detailRows(details.data) : [])]} />
            {details.isPending && (
                <div className="grid h-10 place-items-center text-slate-400"><LoaderCircle className="size-5 animate-spin" /></div>
            )}
        </Modal>
    );
}

const CODECS: Record<string, string> = { h264: 'H.264', hevc: 'HEVC (H.265)', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', aac: 'AAC', opus: 'Opus', mp3: 'MP3' };
const codec = (name: string) => CODECS[name] ?? name.toUpperCase();

/** 75.4 → "1:15", 3725 → "1:02:05". */
function formatDuration(seconds: number) {
    const s = Math.round(seconds);
    const parts = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60];
    const [h, m, sec] = parts;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** Camera time: without a zone it is the camera's local time and is shown as is. */
function formatTaken(text: string) {
    const date = new Date(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
    return Number.isNaN(date.getTime()) ? text : date.toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' });
}

const number = (n: number) => n.toLocaleString(lang, { maximumFractionDigits: 1 });

export function detailRows(info: FileInfo): Row[] {
    const rows: Row[] = [];
    if (info.items !== undefined) rows.push([t.containsLabel, t.items(info.items)]);
    if (info.width && info.height) {
        const mp = (info.width * info.height) / 1e6;
        rows.push([t.dimensionsLabel, `${info.width} × ${info.height}${mp >= 1 ? ` (${number(mp)} ${t.megapixels})` : ''}`]);
    }
    if (info.duration) rows.push([t.durationLabel, formatDuration(info.duration)]);
    if (info.videoCodec) rows.push([t.codecLabel, [codec(info.videoCodec), info.audioCodec && `${t.audio} ${codec(info.audioCodec)}`].filter(Boolean).join(', ')]);
    if (info.taken) rows.push([t.takenLabel, formatTaken(info.taken)]);
    if (info.camera) rows.push([t.cameraLabel, info.camera]);
    if (info.lens) rows.push([t.lensLabel, info.lens]);
    const shot = [
        info.exposure && `${info.exposure} ${t.seconds}`,
        info.aperture && `f/${number(info.aperture)}`,
        info.iso && `ISO ${info.iso}`,
        info.focalLength && `${number(info.focalLength)} ${t.millimetres}${info.focal35 && info.focal35 !== Math.round(info.focalLength) ? ` (${t.equivalent(info.focal35)})` : ''}`,
    ].filter(Boolean);
    if (shot.length) rows.push([t.exposureLabel, shot.join(', ')]);
    if (info.gps) {
        const { lat, lon } = info.gps;
        rows.push([t.locationLabel, (
            <a
                href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=16/${lat}/${lon}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-blue-600 hover:underline dark:text-blue-400"
            >
                {lat.toFixed(5)}, {lon.toFixed(5)} — {t.openMap}
            </a>
        )]);
    }
    return rows;
}

/** The dialog's Download button (a link, so the browser downloads it). */
export function DownloadLink({ href, onClick }: { href: string; onClick?: () => void }) {
    return (
        <a
            href={href}
            onClick={onClick}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 font-medium text-white hover:bg-blue-700 sm:min-h-9 sm:rounded-lg sm:text-sm"
        >
            <Download className="size-4" />{t.download}
        </a>
    );
}
