/**
 * The viewer's bottom bar and video player.
 *
 * - Phones: the file name (and its caption) sits here, across the whole width; wider screens keep
 *   it in the top bar.
 * - Videos: play/pause, a seek bar with times, sound on/off. The bar is outside the picture, so a
 *   video zooms and pans like a photo while the controls stay put.
 * - While a video plays, both bars hide after a moment; a tap, a mouse move or a key shows them
 *   again. Paused, they stay.
 * - A big Play/Pause button in the middle shows with the bars (on mouse screens only while paused).
 * - Full screen (top-bar button, F) for any file: the whole viewer, so controls, zoom and paging
 *   keep working; a landscape video turns a phone's screen. iPhone Safari has no full screen for
 *   pages: there the button shows on videos only and opens the system player.
 * - Desktop: a click on the video plays or pauses it (photos zoom); Space does the same.
 */
import type PhotoSwipe from 'photoswipe';
import type PhotoSwipeLightbox from 'photoswipe/lightbox';
import { t } from './i18n';
import type { MediaSlide } from './lightbox';

const HIDE_AFTER_MS = 2500;

const svg = (body: string, cls = '') =>
    `<svg class="pswp-player__icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const PLAY = svg('<path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z" fill="currentColor"/>');
const PAUSE = svg('<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor"/>');
const SOUND = svg('<path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>');
const MUTED = svg('<path d="M11 5 6 9H3v6h3l5 4V5Z" fill="currentColor"/><path d="m16 9 6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>');

/** Sound off stays off from one video to the next. */
let muted = false;

const clock = (seconds: number) => {
    if (!Number.isFinite(seconds)) return '0:00';
    const s = Math.floor(seconds);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};

const current = (pswp: PhotoSwipe) => pswp.currSlide?.data as MediaSlide | undefined;
const currentVideo = (pswp: PhotoSwipe) => {
    const el = pswp.currSlide?.content?.element;
    return el instanceof HTMLVideoElement ? el : null;
};

export function registerViewerBar(lightbox: PhotoSwipeLightbox) {
    lightbox.on('uiRegister', () => {
        lightbox.pswp?.ui?.registerElement({
            name: 'fullscreen',
            title: t.fullScreen,
            order: 15,
            isButton: true,
            html: EXPAND_TOP,
            onInit: (el, pswp) => setUpFullScreen(el, pswp),
        });
        lightbox.pswp?.ui?.registerElement({
            name: 'bottom-bar',
            appendTo: 'root',
            className: 'pswp__bottom pswp__hide-on-close',
            onInit: (el, pswp) => setUp(el, pswp),
        });
    });
}

function setUp(bar: HTMLElement, pswp: PhotoSwipe) {
    bar.innerHTML = `
        <div class="pswp__bottom-name"><span class="pswp__bottom-title"></span><span class="pswp__bottom-caption"></span></div>
        <div class="pswp-player" hidden>
            <button type="button" class="pswp-player__button pswp-player__play" aria-label="${t.play}">${PLAY}</button>
            <span class="pswp-player__time pswp-player__now">0:00</span>
            <input class="pswp-player__seek" type="range" min="0" max="1000" step="1" value="0" aria-label="${t.seek}" />
            <span class="pswp-player__time pswp-player__total">0:00</span>
            <button type="button" class="pswp-player__button pswp-player__sound" aria-label="${t.sound}">${SOUND}</button>
        </div>`;
    const big = document.createElement('button');
    big.type = 'button';
    big.className = 'pswp-player__big pswp__hide-on-close';
    big.setAttribute('aria-label', t.play);
    big.innerHTML = PLAY;
    big.hidden = true;
    // Inside the viewer's gesture area, so a swipe that starts on the button still pages; a tap
    // without moving is a press (onPress). The viewer's own tap and double tap ignore the button.
    pswp.scrollWrap?.append(big);
    const onButton = (e: { originalEvent: Event }) => (e.originalEvent.target as Element | null)?.closest?.('.pswp-player__big');
    pswp.on('tapAction', e => { if (onButton(e)) e.preventDefault(); });
    pswp.on('doubleTapAction', e => { if (onButton(e)) e.preventDefault(); });
    pswp.on('imageClickAction', e => { if (onButton(e)) e.preventDefault(); });
    pswp.on('bgClickAction', e => { if (onButton(e)) e.preventDefault(); });

    const q = <T extends Element>(sel: string) => bar.querySelector<T>(sel)!;
    const title = q<HTMLElement>('.pswp__bottom-title');
    const caption = q<HTMLElement>('.pswp__bottom-caption');
    const player = q<HTMLElement>('.pswp-player');
    const play = q<HTMLButtonElement>('.pswp-player__play');
    const now = q<HTMLElement>('.pswp-player__now');
    const total = q<HTMLElement>('.pswp-player__total');
    const seek = q<HTMLInputElement>('.pswp-player__seek');
    const sound = q<HTMLButtonElement>('.pswp-player__sound');

    let video: HTMLVideoElement | null = null;
    let seeking = false;
    let hideTimer = 0;

    // ---- Showing and hiding the bars while a video plays ----
    const root = pswp.element!;
    const setUiVisible = (visible: boolean) => root.classList.toggle('pswp--ui-visible', visible);
    const scheduleHide = () => {
        clearTimeout(hideTimer);
        if (video && !video.paused && !seeking) hideTimer = window.setTimeout(() => setUiVisible(false), HIDE_AFTER_MS);
    };
    const wake = () => {
        if (!video || video.paused) return;
        setUiVisible(true);
        scheduleHide();
    };
    root.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') wake(); });
    bar.addEventListener('pointerdown', () => { clearTimeout(hideTimer); });
    bar.addEventListener('pointerup', scheduleHide);
    pswp.on('tapAction', () => { setTimeout(scheduleHide); }); // a tap toggles the bars; keep the timer going

    // ---- The video's state on the controls ----
    // Icons are swapped only when the state changes. Replacing them on every time update would
    // replace the element under a finger mid-tap, and the browser then drops the click (a real
    // tap lasts 50–150 ms; right after a video starts, its events come faster than that).
    const setIcon = (button: HTMLElement, html: string) => {
        if (button.dataset.icon !== html) {
            button.dataset.icon = html;
            button.innerHTML = html;
        }
    };
    const render = () => {
        if (!video) return;
        const playing = !video.paused && !video.ended;
        setIcon(play, playing ? PAUSE : PLAY);
        play.setAttribute('aria-label', playing ? t.pause : t.play);
        // In the middle, as in phone players: Pause while playing, Play while paused. It shows and
        // hides with the bars; on a mouse screen only while paused (a click anywhere pauses there).
        big.hidden = false;
        setIcon(big, playing ? PAUSE : PLAY);
        big.setAttribute('aria-label', playing ? t.pause : t.play);
        big.classList.toggle('pswp-player__big--playing', playing);
        setIcon(sound, video.muted ? MUTED : SOUND);
        sound.setAttribute('aria-label', video.muted ? t.soundOn : t.soundOff);
        total.textContent = clock(video.duration);
        if (!seeking) {
            now.textContent = clock(video.currentTime);
            seek.value = video.duration ? String(Math.round((video.currentTime / video.duration) * 1000)) : '0';
        }
        seek.style.setProperty('--progress', `${Number(seek.value) / 10}%`);
    };
    const onPlayState = () => {
        render();
        if (video?.paused) {
            clearTimeout(hideTimer);
            setUiVisible(true);
        } else {
            scheduleHide();
        }
    };
    const EVENTS = ['timeupdate', 'durationchange', 'loadedmetadata', 'volumechange'] as const;
    const bind = (next: HTMLVideoElement | null) => {
        if (video === next) return;
        if (video) {
            for (const name of EVENTS) video.removeEventListener(name, render);
            video.removeEventListener('play', onPlayState);
            video.removeEventListener('pause', onPlayState);
            video.removeEventListener('ended', onPlayState);
        }
        video = next;
        clearTimeout(hideTimer);
        player.hidden = !video;
        bar.classList.toggle('pswp__bottom--video', !!video);
        big.hidden = !video;
        if (!video) return;
        video.muted = muted;
        for (const name of EVENTS) video.addEventListener(name, render);
        video.addEventListener('play', onPlayState);
        video.addEventListener('pause', onPlayState);
        video.addEventListener('ended', onPlayState);
        // Can't play: the plugin swaps the video for a message panel; drop the controls then.
        video.addEventListener('error', () => setTimeout(update), { once: true });
        render();
        onPlayState();
    };

    const toggle = () => {
        // Right after a swipe the next slide is still sliding in (~0.3 s) and the viewer still
        // calls the previous one current. A tap then is meant for the video coming in: it arrives
        // paused instead of starting by itself.
        if (pswp.potentialIndex !== pswp.currIndex) {
            const incoming = pswp.getItemData(pswp.potentialIndex) as MediaSlide;
            if (incoming.type === 'video') {
                incoming.startPaused = !incoming.startPaused;
                setIcon(big, incoming.startPaused ? PLAY : PAUSE);
                return;
            }
        }
        if (!video) return;
        if (video.paused || video.ended) void video.play().catch(() => {});
        else video.pause();
    };
    onPress(play, toggle);
    onPress(big, toggle);
    onPress(sound, () => {
        if (!video) return;
        muted = !video.muted;
        video.muted = muted;
    });
    seek.addEventListener('pointerdown', () => { seeking = true; clearTimeout(hideTimer); });
    seek.addEventListener('input', () => {
        if (!video?.duration) return;
        const time = (Number(seek.value) / 1000) * video.duration;
        now.textContent = clock(time);
        seek.style.setProperty('--progress', `${Number(seek.value) / 10}%`);
        video.currentTime = time;
    });
    seek.addEventListener('change', () => { seeking = false; render(); scheduleHide(); });

    // Desktop: clicking the video plays or pauses it (photos keep their zoom-on-click).
    pswp.on('imageClickAction', e => {
        if (!currentVideo(pswp)) return;
        e.preventDefault();
        toggle();
    });
    pswp.on('keydown', e => {
        const key = e.originalEvent.key;
        if ((key === ' ' || key === 'k') && currentVideo(pswp)) {
            e.preventDefault();
            e.originalEvent.preventDefault();
            toggle();
            wake();
        }
    });

    // ---- Following the current slide ----
    const update = () => {
        const slide = current(pswp);
        title.textContent = slide?.name ?? '';
        caption.textContent = slide?.caption ?? '';
        caption.hidden = !slide?.caption;
        bind(currentVideo(pswp));
    };
    pswp.on('change', () => {
        // A pause meant for a slide we didn't stay on is forgotten.
        const items = pswp.options.dataSource;
        if (Array.isArray(items)) {
            items.forEach((item, i) => { if (i !== pswp.currIndex) delete (item as MediaSlide).startPaused; });
        }
        update();
    });
    // A video element appears when its slide loads, or is swapped for the "can't play" panel.
    pswp.on('contentAppend', () => setTimeout(update));
    pswp.on('loadComplete', () => setTimeout(update));
    pswp.on('close', () => {
        clearTimeout(hideTimer);
        setUiVisible(true);
        bind(null);
    });
    update();
}

/** Top-bar icons are drawn like the viewer's other buttons (outlined, with a shadow). */
const topIcon = (path: string) =>
    `<svg class="pswp__icn" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="var(--pswp-icon-color)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="fill:none;padding:2px;filter:drop-shadow(0 0 1.5px rgb(0 0 0 / 0.7))">${path}</svg>`;
const EXPAND_TOP = topIcon('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>');
const SHRINK_TOP = topIcon('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>');

/** Full screen for the whole viewer, whatever file is shown. */
function setUpFullScreen(button: HTMLElement, pswp: PhotoSwipe) {
    const root = pswp.element!;
    const supported = document.fullscreenEnabled && !!root.requestFullscreen;
    const isFull = () => document.fullscreenElement === root;

    const render = () => {
        // iPhone Safari: only a video can go full screen (in the system player).
        button.style.display = supported || currentVideo(pswp) ? '' : 'none';
        const icon = isFull() ? SHRINK_TOP : EXPAND_TOP;
        if (button.dataset.icon !== icon) { button.dataset.icon = icon; button.innerHTML = icon; }
        const label = isFull() ? t.exitFullScreen : t.fullScreen;
        button.title = label;
        button.setAttribute('aria-label', label);
    };
    const toggle = async () => {
        if (isFull()) {
            await document.exitFullscreen().catch(() => {});
            return;
        }
        const video = currentVideo(pswp);
        if (!supported) {
            (video as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.();
            return;
        }
        await root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
        // Phones: a landscape video turns the screen too, as the built-in player does
        // (Android allows locking the orientation only in full screen; elsewhere it just fails).
        if (isFull() && video && video.videoWidth > video.videoHeight) {
            const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
            await orientation.lock?.('landscape').catch(() => {});
        }
    };
    const onChange = () => {
        render();
        if (!isFull()) (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
    };

    button.addEventListener('click', () => void toggle());
    document.addEventListener('fullscreenchange', onChange);
    pswp.on('keydown', e => {
        const key = e.originalEvent.key.toLowerCase();
        if ((key === 'f' || key === 'а') && !e.originalEvent.metaKey && !e.originalEvent.ctrlKey) {
            e.preventDefault();
            void toggle();
        }
    });
    pswp.on('change', render);
    pswp.on('contentAppend', () => setTimeout(render));
    pswp.on('close', () => { if (isFull()) void document.exitFullscreen().catch(() => {}); });
    pswp.on('destroy', () => document.removeEventListener('fullscreenchange', onChange));
    render();
}

/**
 * Runs `action` when the button is pressed: finger or mouse down and up on it without moving away,
 * or a keyboard click. Chrome on Android doesn't turn a tap into a click for a moment after a
 * swipe (seen on a real phone: down and up on the button, no click), so the pointer events
 * themselves are used; the click that may still follow is then ignored.
 */
function onPress(button: HTMLElement, action: () => void) {
    let down: { id: number; x: number; y: number } | null = null;
    let pressedAt = -Infinity;
    button.addEventListener('pointerdown', e => {
        if (e.button > 0) return;
        down = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    button.addEventListener('pointercancel', () => { down = null; });
    button.addEventListener('pointerup', e => {
        if (!down || e.pointerId !== down.id) return;
        const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
        down = null;
        if (moved > 12) return;
        pressedAt = performance.now();
        action();
    });
    button.addEventListener('click', e => {
        // Keyboard (Enter, Space) clicks have detail 0 and always count. A pointer click right
        // after a handled press is its echo; one without a press before it is a fallback.
        if (e.detail !== 0 && performance.now() - pressedAt < 700) return;
        action();
    });
}
