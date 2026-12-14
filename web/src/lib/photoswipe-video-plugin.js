// Based on photoswipe-video-plugin by Dmytro Semenov, ISC license:
// https://github.com/dimsemenov/photoswipe-video-plugin
// Changed for this app: own controls, zoom and pan, no casting.

// No native controls: the viewer has its own player bar (viewerbar.ts), outside the picture, so
// the video can be zoomed and panned like a photo without the controls scaling with it.
// No browser casting either: Chrome on Android otherwise draws its own Cast button over the video,
// and that layer takes taps meant for our Pause button (a TV couldn't sign in to fetch it anyway).
const defaultOptions = {
    videoAttributes: { playsinline: '', preload: 'auto', disableremoteplayback: '', 'x-webkit-airplay': 'deny' },
    autoplay: true,
};

/**
 * Check if slide has video content
 *
 * @param {Slide|Content} content Slide or Content object
 * @returns Boolean
 */
function isVideoContent(content) {
    return (content && content.data && content.data.type === 'video');
}

class VideoContentSetup {
    constructor(lightbox, options) {
        this.options = options;

        this.initLightboxEvents(lightbox);
        lightbox.on('init', () => {
            this.initPswpEvents(lightbox.pswp);
        });
    }

    initLightboxEvents(lightbox) {
        lightbox.on('contentLoad', this.onContentLoad.bind(this));
        lightbox.on('contentDestroy', this.onContentDestroy.bind(this));
        lightbox.on('contentActivate', this.onContentActivate.bind(this));
        lightbox.on('contentDeactivate', this.onContentDeactivate.bind(this));
        lightbox.on('contentAppend', this.onContentAppend.bind(this));
        lightbox.on('contentResize', this.onContentResize.bind(this));

        lightbox.addFilter('isKeepingPlaceholder', this.isKeepingPlaceholder.bind(this));
        lightbox.addFilter('isContentZoomable', this.isContentZoomable.bind(this));
        lightbox.addFilter('useContentPlaceholder', this.useContentPlaceholder.bind(this));

        lightbox.addFilter('domItemData', (itemData, element, linkEl) => {
            if (itemData.type === 'video' && linkEl) {
                if (linkEl.dataset.pswpVideoSources) {
                    itemData.videoSources = JSON.parse(pswpVideoSources);
                } else if (linkEl.dataset.pswpVideoSrc) {
                    itemData.videoSrc = linkEl.dataset.pswpVideoSrc;
                } else {
                    itemData.videoSrc = linkEl.href;
                }
            }
            return itemData;
        });
    }

    initPswpEvents(pswp) {
        // do not append video on nearby slides
        pswp.on('appendHeavy', (e) => {
            if (isVideoContent(e.slide) && !e.slide.isActive) {
                e.preventDefault();
            }
        });

        pswp.on('close', () => {
            if (isVideoContent(pswp.currSlide.content)) {
                // Switch from zoom to fade closing transition,
                // as zoom transition is choppy for videos
                if (!pswp.options.showHideAnimationType
                    || pswp.options.showHideAnimationType === 'zoom') {
                    pswp.options.showHideAnimationType = 'fade';
                }

                // pause video when closing
                this.pauseVideo(pswp.currSlide.content);
            }
        });
    }

    onContentDestroy({ content }) {
        if (isVideoContent(content)) {
            if (content._videoPosterImg) {
                content._videoPosterImg.onload =  content._videoPosterImg.onerror = null;
                content._videoPosterImg = null;
            }
        }
    }

    onContentResize(e) {
        if (isVideoContent(e.content)) {
            e.preventDefault();

            const width = e.width;
            const height = e.height;
            const content = e.content;

            if (content.element) {
                content.element.style.width = width + 'px';
                content.element.style.height = height + 'px';
            }

            if (content.slide && content.slide.placeholder) {
                // override placeholder size, so it more accurately matches the video
                const placeholderElStyle = content.slide.placeholder.element.style;
                placeholderElStyle.transform = 'none';
                placeholderElStyle.width = width + 'px';
                placeholderElStyle.height = height + 'px';
            }
        }
    }


    isKeepingPlaceholder(isZoomable, content) {
        if (isVideoContent(content)) {
            return false;
        }
        return isZoomable;
    }

    isContentZoomable(isZoomable, content) {
        if (isVideoContent(content)) {
            // A playable video zooms like a photo; the "can't play" panel doesn't.
            return !content._unsupported;
        }
        return isZoomable;
    }

    onContentActivate({ content }) {
        // Paused while it was still sliding in (viewerbar.ts): it arrives paused.
        if (isVideoContent(content) && content.data.startPaused) {
            delete content.data.startPaused;
            return;
        }
        if (isVideoContent(content) && this.options.autoplay) {
            this.playVideo(content);
        }
    }

    onContentDeactivate({ content }) {
        if (isVideoContent(content)) {
            this.pauseVideo(content);
        }
    }

    onContentAppend(e) {
        if (isVideoContent(e.content)) {
            e.preventDefault();
            e.content.isAttached = true;
            e.content.appendImage();
            // The video may have learnt its size before it had a slide (the clicked one loads early).
            this.fitSlideToVideo(e.content);
        }
    }

    /**
     * Until its metadata arrives a video slide has its thumbnail's size. Once both the real size and
     * the slide are known, recompute that slide's zoom levels and size, as for photos (a general
     * updateSize() keeps the old fit and leaves a Full HD video the size of its thumbnail).
     */
    fitSlideToVideo(content) {
        const video = content.element;
        const slide = content.slide;
        if (!slide || !(video instanceof HTMLVideoElement) || !video.videoWidth || !video.videoHeight) return;
        if (slide.width === video.videoWidth && slide.height === video.videoHeight && slide.zoomLevels.elementSize?.x === video.videoWidth) return;
        content.width = content.data.width = slide.width = video.videoWidth;
        content.height = content.data.height = slide.height = video.videoHeight;
        slide.resize();
    }

    onContentLoad(e) {
        const content = e.content; // todo: videocontent

        if (!isVideoContent(e.content)) {
            return;
        }

        // stop default content load
        e.preventDefault();

        if (content.element) {
            return;
        }

        content.state = 'loading';
        content.type = 'video'; // TODO: move this to pswp core?

        content.element = document.createElement('video');
        // As a photo for PhotoSwipe's clicks (the viewer bar turns a click into play/pause), drag and zoom.
        content.element.className = 'pswp__img pswp__video';

        if (this.options.videoAttributes) {
            for(let key in this.options.videoAttributes) {
                content.element.setAttribute(key, this.options.videoAttributes[key] || '');
            }
        }

        content.element.setAttribute('poster', content.data.msrc);

        this.preloadVideoPoster(content, content.data.msrc);

        content.element.style.position = 'absolute';
        content.element.style.left = 0;
        content.element.style.top = 0;
        content.element.style.maxWidth = 'none';

        if (content.data.videoSources) {
            content.data.videoSources.forEach((source) => {
                let sourceEl = document.createElement('source');
                sourceEl.src = source.src;
                sourceEl.type = source.type;
                content.element.appendChild(sourceEl);
            });
        } else if (content.data.videoSrc) {
            // Force video preload
            // https://muffinman.io/blog/hack-for-ios-safari-to-display-html-video-thumbnail/
            // this.element.src = this.data.videoSrc + '#t=0.001';
            content.element.src = content.data.videoSrc;
            // The browser can't play this format (e.g. MKV in Safari, HEVC in some browsers).
            content.element.addEventListener('error', () => this.showUnsupported(content));
            content.element.addEventListener('loadedmetadata', () => {
                // Some browsers play only the sound of a codec they can't decode: no picture at all.
                if (!content.element.videoWidth) {
                    this.showUnsupported(content);
                    return;
                }
                if (content.element.videoWidth && content.element.videoHeight) {
                    content.width = content.data.width = content.element.videoWidth;
                    content.height = content.data.height = content.element.videoHeight;
                    this.fitSlideToVideo(content);
                }
            });
        }
    }

    preloadVideoPoster(content, src) {
        if (!content._videoPosterImg && src) {
            content._videoPosterImg = new Image();
            content._videoPosterImg.src = src;
            if (content._videoPosterImg.complete) {
                content.onLoaded();
            } else {
                content._videoPosterImg.onload =  content._videoPosterImg.onerror = () => {
                    content.onLoaded();
                };
            }
        }
    }


    /**
     * Replaces a video the browser can't play with its poster, a short message and a download
     * link, instead of the browser's broken player.
     */
    showUnsupported(content) {
        const video = content.element;
        if (!video || content._unsupported) return;
        content._unsupported = true;
        video.pause?.();
        video.removeAttribute('src');
        video.load?.();

        const box = document.createElement('div');
        box.className = 'pswp__video-unsupported';
        box.style.cssText = video.style.cssText;
        if (content.data.msrc) box.style.backgroundImage = `url("${content.data.msrc}")`;
        const panel = document.createElement('div');
        panel.className = 'pswp__video-unsupported-panel';
        const text = document.createElement('p');
        text.textContent = this.options.unsupportedText;
        panel.append(text);
        if (content.data.downloadUrl) {
            const link = document.createElement('a');
            link.href = content.data.downloadUrl;
            link.setAttribute('download', '');
            link.textContent = this.options.downloadLabel;
            panel.append(link);
        }
        box.append(panel);
        video.replaceWith(box);
        content.element = box;
    }

    playVideo(content) {
        if (content.element && content.element.play) {
            // play() rejects when the format is unsupported; the error event handles that.
            content.element.play()?.catch(() => {});
        }
    }

    pauseVideo(content) {
        if (content.element && content.element.pause) {
            content.element.pause();
        }
    }

    useContentPlaceholder(usePlaceholder, content) {
        if (isVideoContent(content)) {
            return true;
        }
        return usePlaceholder;
    }

}

class PhotoSwipeVideoPlugin {
    constructor(lightbox, options) {
        new VideoContentSetup(lightbox, {
            ...defaultOptions,
            ...options
        });
    }
}

export { PhotoSwipeVideoPlugin as default };