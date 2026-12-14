export type ByteRange = { start: number; end: number };

/**
 * Parses a `Range` header for a resource of `size` bytes.
 * Returns `null` when the header should be ignored (serve the full body),
 * `'unsatisfiable'` for a 416 response, or the inclusive byte range.
 * Multiple ranges are not supported and are ignored, which RFC 9110 allows.
 */
export function parseRange(header: string | null | undefined, size: number): ByteRange | 'unsatisfiable' | null {
    if (!header) return null;
    const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
    if (!match) return null;
    const [, rawStart, rawEnd] = match;
    if (rawStart === '' && rawEnd === '') return null;

    if (rawStart === '') {
        // Suffix range: last N bytes.
        const length = Number(rawEnd);
        if (length === 0 || size === 0) return 'unsatisfiable';
        return { start: Math.max(0, size - length), end: size - 1 };
    }

    const start = Number(rawStart);
    if (start >= size) return 'unsatisfiable';
    const end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
    if (end < start) return null;
    return { start, end };
}

/** `Content-Disposition` value that survives non-ASCII names (RFC 6266 / 5987). */
export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
    const fallback = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    const encoded = encodeURIComponent(filename).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

/** Weak validator for a file version. */
export function etagOf(size: number, mtimeMs: number): string {
    return `W/"${size.toString(36)}-${Math.trunc(mtimeMs).toString(36)}"`;
}

/** True when the client's cached copy (by ETag or date) is still current. */
export function isNotModified(headers: Headers, etag: string, mtime: Date): boolean {
    const inm = headers.get('if-none-match');
    if (inm !== null) {
        return inm.split(',').some(tag => tag.trim() === etag || tag.trim() === '*');
    }
    const ims = headers.get('if-modified-since');
    if (ims !== null) {
        const since = Date.parse(ims);
        return !Number.isNaN(since) && Math.trunc(mtime.getTime() / 1000) <= Math.trunc(since / 1000);
    }
    return false;
}
