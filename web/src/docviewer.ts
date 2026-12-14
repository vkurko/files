/**
 * Shows documents inside the viewer: PDF (pdf.js, every page), plain text and code, Markdown
 * (rendered, with HTML in the file switched off) and CSV/TSV (a table). Loaded only when a
 * document is opened, so the rest of the app doesn't carry it.
 */
import { t } from './i18n';

export type DocType = 'pdf' | 'text' | 'markdown' | 'csv';

/** Text files are read up to this size; the rest is cut off with a note. */
const TEXT_LIMIT = 1024 * 1024;
const CSV_ROWS = 2000;

/** Returns a cleanup function. */
export async function mountDoc(box: HTMLElement, type: DocType, url: string): Promise<() => void> {
    const page = document.createElement('div');
    box.replaceChildren(page);
    try {
        if (type === 'pdf') return await mountPdf(box, url);
        const { text, truncated } = await readText(url);
        if (type === 'markdown') await renderMarkdown(page, text);
        else if (type === 'csv') renderCsv(page, text, guessSeparator(text));
        else renderText(page, text);
        if (truncated) page.append(note(t.docTruncated));
    } catch {
        box.replaceChildren(note(t.docError));
    }
    return () => {};
}

function note(text: string) {
    const p = document.createElement('p');
    p.className = 'pswp-doc__note';
    p.textContent = text;
    return p;
}

async function readText(url: string) {
    const response = await fetch(url, { headers: { Range: `bytes=0-${TEXT_LIMIT - 1}` } });
    if (!response.ok) throw new Error(String(response.status));
    const bytes = new Uint8Array(await response.arrayBuffer());
    const total = Number(response.headers.get('Content-Range')?.split('/')[1] ?? bytes.length);
    // A cut in the middle of a character only spoils that one character.
    const text = new TextDecoder('utf-8').decode(bytes.subarray(0, TEXT_LIMIT));
    return { text, truncated: total > TEXT_LIMIT };
}

function renderText(page: HTMLElement, text: string) {
    page.className = 'pswp-doc__page pswp-doc__page--text';
    const pre = document.createElement('pre');
    pre.textContent = text;
    page.append(pre);
}

async function renderMarkdown(page: HTMLElement, text: string) {
    const { default: MarkdownIt } = await import('markdown-it');
    // html: false — tags in the file are shown as text, never run.
    const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
    // Links open in a new tab; images are not loaded (they would point to other sites or to
    // paths relative to the file, which the viewer can't resolve): their text is shown instead.
    md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
        tokens[i].attrSet('target', '_blank');
        tokens[i].attrSet('rel', 'noopener noreferrer');
        return self.renderToken(tokens, i, options);
    };
    md.renderer.rules.image = (tokens, i) => `<span class="pswp-doc__img">[${md.utils.escapeHtml(tokens[i].content || 'image')}]</span>`;
    page.className = 'pswp-doc__page pswp-doc__page--md';
    page.innerHTML = md.render(text);
}

function renderCsv(page: HTMLElement, text: string, separator: string) {
    page.className = 'pswp-doc__page pswp-doc__page--csv';
    const rows = parseCsv(text, separator, CSV_ROWS + 1);
    const table = document.createElement('table');
    rows.slice(0, CSV_ROWS).forEach((row, r) => {
        const tr = table.insertRow();
        for (const value of row) {
            const cell = document.createElement(r === 0 ? 'th' : 'td');
            cell.textContent = value;
            tr.append(cell);
        }
    });
    page.append(table);
    if (rows.length > CSV_ROWS) page.append(note(t.docRowsLimit(CSV_ROWS)));
}

/** Comma, semicolon (Excel in many locales) or tab: whichever the first line has most of. */
export function guessSeparator(text: string): string {
    const line = text.slice(0, text.search(/\r?\n|$/));
    const counts = [',', ';', '\t'].map(c => [c, line.split(c).length - 1] as const);
    return counts.reduce((a, b) => (b[1] > a[1] ? b : a))[1] > 0 ? counts.reduce((a, b) => (b[1] > a[1] ? b : a))[0] : ',';
}

/** CSV with quoted fields ("a, b", doubled "" inside quotes), up to `limit` rows. */
export function parseCsv(text: string, separator: string, limit = Infinity): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < text.length && rows.length < limit; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
            else if (c === '"') quoted = false;
            else field += c;
        } else if (c === '"' && field === '') {
            quoted = true;
        } else if (c === separator) {
            row.push(field);
            field = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && text[i + 1] === '\n') i++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else {
            field += c;
        }
    }
    if ((field || row.length) && rows.length < limit) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

async function mountPdf(box: HTMLElement, url: string): Promise<() => void> {
    const pdfjs = await import('pdfjs-dist');
    if (!pdfjs.GlobalWorkerOptions.workerSrc) {
        pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    }
    const task = pdfjs.getDocument({ url });
    let closed = false;
    const cleanup = () => {
        closed = true;
        observer.disconnect();
        void task.destroy();
    };

    // Pages are laid out at once (so the scrollbar is right) and drawn when they come near the screen.
    const observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            observer.unobserve(entry.target);
            (entry.target as HTMLElement & { draw?: () => void }).draw?.();
        }
    }, { root: box, rootMargin: '100% 0px' });

    const doc = await task.promise;
    if (closed) return cleanup;
    const pages = document.createElement('div');
    pages.className = 'pswp-doc__pdf';
    box.replaceChildren(pages);

    const width = () => Math.min(box.clientWidth - 16, 960);
    for (let n = 1; n <= doc.numPages; n++) {
        const pdfPage = await doc.getPage(n);
        if (closed) return cleanup;
        const base = pdfPage.getViewport({ scale: 1 });
        const holder = document.createElement('div') as HTMLDivElement & { draw?: () => void };
        holder.className = 'pswp-doc__pdf-page';
        holder.style.aspectRatio = `${base.width} / ${base.height}`;
        holder.style.width = `${width()}px`;
        holder.draw = () => {
            const scale = (width() / base.width) * Math.min(window.devicePixelRatio || 1, 2);
            const viewport = pdfPage.getViewport({ scale });
            const canvas = document.createElement('canvas');
            canvas.width = Math.floor(viewport.width);
            canvas.height = Math.floor(viewport.height);
            holder.append(canvas);
            pdfPage.render({ canvas, viewport }).promise.catch(() => {});
        };
        pages.append(holder);
        observer.observe(holder);
    }
    return cleanup;
}
