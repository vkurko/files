<script lang="ts">
    import {onMount} from 'svelte';
    import {navigating} from '$app/stores';
    import {browser} from '$app/environment'
    import mime from 'mime/lite';
    import PhotoSwipeLightbox from 'photoswipe/lightbox';
    import Cookies from 'js-cookie';
    import PhotoSwipeVideoPlugin from '$lib/photoswipe-video-plugin.esm.js';
    import '../../../app.css';
    import 'photoswipe/style.css';
    import icons from '$lib/assets/bootstrap-icons.svg';
    import type {Entry} from './+page.server';

    export let data;

    let entries = new Array<Entry>();
    let selected = new Set<Entry>();
    let lastToggled: Entry;
    let sort = data.sort;

    const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});
    $: entries = data.entries.sort((a, b) => Number(b.dir) - Number(a.dir) || (sort == 'asc' ? collator.compare(a.name, b.name) : collator.compare(b.name, a.name)));

    onMount(() => {
        let lightbox = new PhotoSwipeLightbox({
            gallery: '#gallery',
            children: 'a[target]',
            showHideAnimationType: 'fade',
            pswpModule: () => import('photoswipe'),
            preloaderDelay: 0
        });
        lightbox.init();

        lightbox.addFilter('itemData', data => {
            if (!data.width) {
                // Set initial dimensions from thumbnail image
                const thumb = data.element.getElementsByTagName('img')[0];
                data.width = thumb.naturalWidth;
                data.height = thumb.naturalHeight;
            }
            return data;
        });

        lightbox.on('contentLoadImage', e => {
            e.preventDefault();

            const {content} = e;

            const imageElement = /** @type HTMLImageElement */ (content.element);

            content.updateSrcsetSizes();

            if (content.data.srcset) {
                imageElement.srcset = content.data.srcset;
            }

            imageElement.src = content.data.src ?? '';
            imageElement.alt = content.data.alt ?? '';

            content.state = 'loading';

            function onLoaded() {
                content.width = content.data.width = content.element.naturalWidth;
                content.height = content.data.height = content.element.naturalHeight;
                if (content.hasSlide) {
                    content.slide.width = content.width;
                    content.slide.height = content.height;
                    // lightbox.pswp.updateSize(true);
                    content.slide.resize(true);
                }
                content.onLoaded();
            }

            if (imageElement.complete) {
                onLoaded();
            } else {
                imageElement.onload = onLoaded;

                imageElement.onerror = () => {
                    content.onError();
                };
            }
        });

        new PhotoSwipeVideoPlugin(lightbox, {});

        // Extend cookie lifetime
        saveSort();
    });

    function toggle(entry: Entry, jsEvent: MouseEvent) {
        const fn = selected.has(entry) ? 'delete' : 'add';
        selected[fn](entry);
        if (jsEvent.shiftKey && lastToggled) {
            let i = data.entries.indexOf(lastToggled);
            let j = data.entries.indexOf(entry);
            if (i < j) {
                for (; i < j; ++ i) {
                    selected[fn](data.entries[i]);
                }
            } else {
                for (; i > j; -- i) {
                    selected[fn](data.entries[i]);
                }
            }
        }
        lastToggled = entry;
        selected = selected;
    }

    function rootPath(filename: string) {
        return data.path !== '' ? data.path + '/' + filename : filename;
    }

    function pathURIComponent(filename: string) {
        return encodeURIComponent(rootPath(filename));
    }

    function toggleSort() {
        sort = sort == 'asc' ? 'desc' : 'asc';
        saveSort()
    }

    function saveSort() {
        Cookies.set('sort', sort, {expires: 365});
    }
</script>

{#if $navigating}
    <div class="fixed px-3 py-3 top-0 left-0 bottom-0 right-0 bg-white opacity-75 z-50">

    </div>
{/if}

<header class="
    sticky top-0 z-10
    flex items-center justify-between
    px-3 py-2 font-semibold text-sm
    bg-slate-50/90 backdrop-blur-sm
    ring-1 ring-slate-900/10
    overflow-x-auto
">
    <nav>
        <ul class="inline-flex items-center">
            <li class="inline-flex items-center">
                <a href="/home" class="p-1 rounded hover:bg-gray-100">
                    {#if $navigating}
                        <div class="animate-spin w-4 h-4 border-2 border-current border-t-transparent rounded-full" role="status" aria-label="loading">
                            <span class="sr-only">Loading...</span>
                        </div>
                    {:else}
                        <svg class="bi" width="20" height="20" fill="currentColor" viewBox="0 0 20 16">
                            <use xlink:href="{icons}#house-door-fill"/>
                        </svg>
                    {/if}
                </a>
            </li>
            {#each data.nav as dir, i}
                <li class="inline-flex items-center whitespace-nowrap">
                    <svg class="bi" width="16" height="16" fill="currentColor">
                        <use xlink:href="{icons}#chevron-right"/>
                    </svg>
                    <a href="/home/{data.nav.slice(0, i + 1).join('/')}" class="p-1 rounded hover:bg-gray-100">
                        {dir}
                    </a>
                </li>
            {/each}
        </ul>
    </nav>
    <section>
        <button class="p-1 rounded hover:bg-gray-100" on:click={toggleSort}>
            <svg class="bi" width="20" height="20" fill="currentColor" viewBox="0 0 20 16">
                <use xlink:href="{icons}#sort-down{sort == 'asc' ? '' : '-alt'}"/>
            </svg>
        </button>
    </section>
</header>

<main class="grid grid-cols-[repeat(auto-fill,_minmax(160px,_auto))] gap-2 p-2" id="gallery">
    {#each entries as entry}
        {#if entry.dir}
            <a
                href={'/home/' + rootPath(entry.name)}
                class="
                    rounded
                    hover:bg-gray-100
                    max-w-[14rem]
                "
            >
                <div class="aspect-square grid place-items-center place-content-center">
                    <svg class="bi text-yellow-400" width="128" height="128" fill="currentColor">
                        <use xlink:href="{icons}#folder-fill"/>
                    </svg>
                    <div class="text-sm max-w-full truncate">{entry.name}</div>
                </div>
            </a>
        {:else}
            {@const mimetype = mime.getType(entry.name) ?? ''}
            {@const isImage = mimetype.startsWith('image/')}
            {@const isVideo = mimetype.startsWith('video/')}
            {@const idx = entry.name.lastIndexOf('.')}
            {@const name = entry.name.substring(0, idx)}
            {@const ext = entry.name.substring(idx + 1).toUpperCase()}
            {#if isImage || isVideo}
                <a
                    href="/media?path={pathURIComponent(entry.name)}{isImage ? '&convert=view' : ''}"
                    data-pswp-type={isVideo ? 'video' : null}
                    data-cropped="true"
                    target="_blank"
                    rel="noreferrer"
                    class="
                        group
                        grid grid-rows-[auto_max-content] place-items-center
                        rounded-lg
                        {selected.has(entry) ? 'bg-blue-100' : 'hover:bg-gray-50'} transition-colors
                        relative
                        max-w-[14rem]
                    "
                    title={entry.name}
                >
                    <img
                        src="/media?path={pathURIComponent(entry.name)}&convert=thumb"
                        alt={entry.name}
                        loading="lazy"
                        class="w-full aspect-square object-center object-cover rounded"
                    />
                    <h4 class="text-sm max-w-full truncate">{name}</h4>
                    <p class="absolute bottom-6 start-1 p-1 rounded bg-white opacity-90 text-[10px]/[normal] font-medium">{ext}</p>
                    <!-- Select checkbox -->
<!--                    <div class="-->
<!--                            absolute top-0 bottom-0 left-0 right-0-->
<!--                            bg-gradient-to-b from-black/25 to-25%-->
<!--                            group-hover:opacity-100 transition-opacity-->
<!--                            rounded-->
<!--                        "-->
<!--                         class:opacity-0={!selected.has(entry)}-->
<!--                    >-->
<!--                        <svg-->
<!--                            role="checkbox" aria-checked="false"-->
<!--                            class="bi m-2 {selected.has(entry) ? 'text-blue-500' : 'text-gray-50 hover:text-white'} transition-colors"-->
<!--                            width="32" height="32" fill="currentColor"-->
<!--                            on:click|stopPropagation|preventDefault={jsEvent => toggle(entry, jsEvent)}-->
<!--                        >-->
<!--                            <use xlink:href="{icons}#check-circle-fill"/>-->
<!--                        </svg>-->
<!--                    </div>-->
                </a>
            {:else}
                <a
                    href="/download?path={pathURIComponent(entry.name)}"
                    class="
                        rounded
                        hover:bg-gray-100
                        max-w-[14rem]
                    "
                >
                    <div class="aspect-square grid place-items-center place-content-center">
                        <svg class="bi text-slate-600" width="128" height="128" fill="currentColor" viewBox="0 0 100 70">
                            <use xlink:href="{icons}#file-earmark-arrow-down"/>
                        </svg>
                        <div class="text-sm max-w-full truncate">{entry.name}</div>
                    </div>
                </a>
            {/if}
        {/if}
    {/each}
</main>
