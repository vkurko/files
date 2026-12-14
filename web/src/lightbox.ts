import type PhotoSwipe from 'photoswipe';
import type { SlideData } from 'photoswipe';
import PhotoSwipeLightbox from 'photoswipe/lightbox';
import 'photoswipe/style.css';
import { useCallback, useEffect, useRef } from 'react';
import { openLayer } from './backstack';
import { registerViewerBar } from './viewerbar';
import { t } from './i18n';
import PhotoSwipeVideoPlugin from './lib/photoswipe-video-plugin.js';
import type { DocType } from './docviewer';

export type MediaSlide = SlideData & {
    name: string;
    /** Shown after the name, dimmed (e.g. where a trashed file came from). */
    caption?: string;
    downloadUrl: string;
    /** Set when `src` is a generated preview rather than the original. */
    originalUrl?: string;
    /** Grid thumbnail, used for the initial size until the real image loads. */
    thumbEl?: HTMLImageElement | null;
    /** A document shown in the slide (PDF, text, Markdown, CSV). */
    doc?: { type: DocType; url: string };
    /** Opens the file's details (over the viewer). */
    onInfo?: () => void;
    /** A video paused while it was still sliding in: it must not start by itself on arrival. */
    startPaused?: boolean;
};

const TEXT_EXTS = new Set(['txt', 'log', 'json', 'xml', 'yml', 'yaml', 'toml', 'ini', 'conf', 'cfg', 'env', 'sh', 'bash', 'zsh',
    'py', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'css', 'scss', 'html', 'htm', 'php', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'h',
    'cpp', 'hpp', 'cs', 'sql', 'srt', 'vtt', 'nfo', 'diff', 'patch', 'gitignore', 'dockerfile']);

/** What the viewer can show for a file that isn't a photo or video, by its extension. */
export function docTypeOf(name: string): DocType | null {
    const dot = name.lastIndexOf('.');
    const ext = dot >= 0 ? name.slice(dot + 1).toLowerCase() : name.toLowerCase();
    if (ext === 'pdf') return 'pdf';
    if (ext === 'md' || ext === 'markdown') return 'markdown';
    if (ext === 'csv' || ext === 'tsv') return 'csv';
    if (TEXT_EXTS.has(ext)) return 'text';
    return null;
}

const icon = (path: string) =>
    `<svg class="pswp__icn" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="var(--pswp-icon-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="fill:none;padding:2px;filter:drop-shadow(0 0 1.5px rgb(0 0 0 / 0.7))">${path}</svg>`;
const DOWNLOAD_ICON = icon('<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>');
const INFO_ICON = icon('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>');
// PhotoSwipe's own buttons, redrawn in the same style (Lucide) as ours.
// The zoom icon's vertical bar carries PhotoSwipe's class, so it hides when zoomed in (+ becomes −).
const ZOOM_ICON = icon('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/><path d="M8 11h6"/><path class="pswp__zoom-icn-bar-v" d="M11 8v6"/>');
const CLOSE_ICON = icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');
// One chevron for both arrows: PhotoSwipe mirrors the icon of the "next" arrow.
const ARROW_ICON = '<svg class="pswp__icn" viewBox="0 0 24 24" width="60" height="60" fill="none" stroke="var(--pswp-icon-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="fill:none;padding:11px;filter:drop-shadow(0 0 1.5px rgb(0 0 0 / 0.7))"><path d="m15 18-6-6 6-6"/></svg>';
const ORIGINAL_ICON = icon('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>');

/** Data of the current slide; undefined while the UI is still being built. */
const current = (pswp: PhotoSwipe) => pswp.currSlide?.data as MediaSlide | undefined;

/** Zoom levels of a video slide (PhotoSwipe passes its ZoomLevel object to the zoom options). */
const isVideoLevel = (zoom: unknown) => (zoom as { itemData?: SlideData }).itemData?.type === 'video';

function createLightbox() {
    const lightbox = new PhotoSwipeLightbox({
        pswpModule: () => import('photoswipe'),
        showHideAnimationType: 'fade',
        zoomSVG: ZOOM_ICON,
        closeSVG: CLOSE_ICON,
        arrowPrevSVG: ARROW_ICON,
        arrowNextSVG: ARROW_ICON,
        preloaderDelay: 0,
        bgOpacity: 0.95,
        // File cards and videos can't be zoomed; a click on them must not close the viewer.
        clickToCloseNonZoomable: false,
        // Details open in a dialog over the viewer; it must be able to take the focus.
        trapFocus: false,
        // Videos may be zoomed past their own size (photos stop at 100%: beyond it they only blur).
        secondaryZoomLevel: zoom => (isVideoLevel(zoom) ? zoom.fit * 2.5 : undefined) as number,
        maxZoomLevel: zoom => (isVideoLevel(zoom) ? zoom.fit * 6 : undefined) as number,
    });

    // Until the image loads, size the slide like its thumbnail (same aspect ratio).
    lightbox.addFilter('itemData', data => {
        const slide = data as MediaSlide;
        if (slide.html) return slide; // file cards fill the screen
        if (!slide.width || !slide.height) {
            const thumb = slide.thumbEl;
            slide.width = thumb?.naturalWidth || 1600;
            slide.height = thumb?.naturalHeight || 1200;
        }
        return slide;
    });

    // Real dimensions are only known after load: update the slide when they are.
    lightbox.on('contentLoadImage', e => {
        e.preventDefault();
        const { content } = e;
        const img = content.element as HTMLImageElement;
        img.src = content.data.src ?? '';
        img.alt = content.data.alt ?? '';
        content.state = 'loading';

        const onLoaded = () => {
            content.width = content.data.width = img.naturalWidth;
            content.height = content.data.height = img.naturalHeight;
            if (content.slide) {
                content.slide.width = content.width;
                content.slide.height = content.height;
                content.slide.resize();
            }
            content.onLoaded();
        };
        if (img.complete && img.naturalWidth) {
            onLoaded();
        } else {
            img.onload = onLoaded;
            img.onerror = () => content.onError();
        }
    });

    lightbox.on('uiRegister', () => {
        const ui = lightbox.pswp?.ui;
        if (!ui) return;

        ui.registerElement({
            name: 'download',
            title: t.download,
            order: 8,
            isButton: true,
            tagName: 'a',
            html: DOWNLOAD_ICON,
            onInit: (el, pswp) => {
                el.setAttribute('download', '');
                const update = () => { (el as HTMLAnchorElement).href = current(pswp)?.downloadUrl ?? ''; };
                pswp.on('change', update);
                update();
            },
        });

        ui.registerElement({
            name: 'info',
            title: t.details,
            order: 7,
            isButton: true,
            html: INFO_ICON,
            onClick: (_e, _el, pswp) => current(pswp)?.onInfo?.(),
            onInit: (el, pswp) => {
                const update = () => { el.style.display = current(pswp)?.onInfo ? '' : 'none'; };
                pswp.on('change', update);
                update();
            },
        });

        ui.registerElement({
            name: 'original',
            title: t.openOriginal,
            order: 9,
            isButton: true,
            tagName: 'a',
            html: ORIGINAL_ICON,
            onInit: (el, pswp) => {
                el.setAttribute('target', '_blank');
                el.setAttribute('rel', 'noopener');
                const update = () => {
                    const url = current(pswp)?.originalUrl;
                    el.style.display = url ? '' : 'none';
                    if (url) (el as HTMLAnchorElement).href = url;
                };
                pswp.on('change', update);
                update();
            },
        });

        ui.registerElement({
            name: 'filename',
            order: 6,
            className: 'pswp__filename',
            onInit: (el, pswp) => {
                // Name, and below it (smaller) the caption, if any.
                const update = () => {
                    const slide = current(pswp);
                    const name = document.createElement('span');
                    name.className = 'pswp__filename-name';
                    name.textContent = slide?.name ?? '';
                    el.replaceChildren(name);
                    if (slide?.caption) {
                        const caption = document.createElement('span');
                        caption.className = 'pswp__caption-text';
                        caption.textContent = slide.caption;
                        el.append(caption);
                    }
                };
                pswp.on('change', update);
                update();
            },
        });
    });

    // Documents load when their slide becomes the current one, and are released when it goes.
    const mounted = new Map<HTMLElement, () => void>();
    const mountCurrent = () => requestAnimationFrame(() => {
        const pswp = lightbox.pswp;
        const doc = pswp && current(pswp)?.doc;
        const box = pswp?.currSlide?.container.querySelector<HTMLElement>('.pswp-doc');
        if (!doc || !box || mounted.has(box)) return;
        mounted.set(box, () => {});
        // Mouse: select text and scroll with the wheel instead of dragging the slide.
        // Touch: vertical swipes scroll the document (touch-action: pan-y), horizontal ones page.
        box.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') e.stopPropagation(); });
        box.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
        void import('./docviewer')
            .then(m => m.mountDoc(box, doc.type, doc.url))
            .then(cleanup => {
                if (mounted.has(box)) mounted.set(box, cleanup);
                else cleanup();
            });
    });
    const release = (box: Element | null | undefined) => {
        if (!(box instanceof HTMLElement)) return;
        mounted.get(box)?.();
        mounted.delete(box);
    };
    // On opening, the slide's content reaches the page only after these events: also try when it does.
    lightbox.on('change', mountCurrent);
    lightbox.on('afterInit', mountCurrent);
    lightbox.on('contentAppend', mountCurrent);
    lightbox.on('openingAnimationEnd', mountCurrent);
    lightbox.on('contentRemove', ({ content }) => release(content.element?.querySelector('.pswp-doc')));
    lightbox.on('destroy', () => {
        for (const cleanup of mounted.values()) cleanup();
        mounted.clear();
    });

    // Back closes the viewer instead of leaving the folder.
    let releaseBack: (() => void) | null = null;
    lightbox.on('beforeOpen', () => {
        releaseBack = openLayer(() => {
            releaseBack = null;
            lightbox.pswp?.close();
        });
    });
    lightbox.on('close', () => {
        releaseBack?.();
        releaseBack = null;
    });

    registerViewerBar(lightbox);
    new PhotoSwipeVideoPlugin(lightbox, { unsupportedText: t.videoUnsupported, downloadLabel: t.download });
    lightbox.init();
    return lightbox;
}

/** Returns a function that opens the lightbox on `slides[index]`. */
export function useLightbox() {
    const ref = useRef<PhotoSwipeLightbox | null>(null);

    useEffect(() => {
        const lightbox = createLightbox();
        ref.current = lightbox;
        return () => {
            lightbox.destroy();
            ref.current = null;
        };
    }, []);

    return useCallback((slides: MediaSlide[], index: number) => {
        ref.current?.loadAndOpen(index, slides);
    }, []);
}

const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const FILE_ICON = '<svg viewBox="0 0 24 24" width="72" height="72" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>';

/**
 * A slide for a file the viewer can't show: its name, details and a download button.
 * The viewer pages through it like any photo.
 */
export function fileCardSlide(card: {
    name: string;
    rows: Array<[string, string]>;
    downloadUrl?: string;
    message: string;
    downloadLabel: string;
}): MediaSlide {
    const rows = card.rows
        .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`)
        .join('');
    const download = card.downloadUrl
        ? `<a class="pswp-file__download" href="${escapeHtml(card.downloadUrl)}" download>${escapeHtml(card.downloadLabel)}</a>`
        : '';
    return {
        name: card.name,
        alt: card.name,
        downloadUrl: card.downloadUrl ?? '',
        html: `<div class="pswp-file"><div class="pswp-file__card">${FILE_ICON}`
            + `<h2>${escapeHtml(card.name)}</h2><p>${escapeHtml(card.message)}</p><dl>${rows}</dl>${download}</div></div>`,
    };
}

/** A slide that shows a document (PDF, text, Markdown, CSV) inside the viewer. */
export function docSlide(slide: { name: string; type: DocType; url: string; downloadUrl: string; caption?: string }): MediaSlide {
    return {
        name: slide.name,
        alt: slide.name,
        caption: slide.caption,
        downloadUrl: slide.downloadUrl,
        doc: { type: slide.type, url: slide.url },
        html: '<div class="pswp-doc"><div class="pswp-doc__loading" aria-hidden="true"></div></div>',
    };
}
