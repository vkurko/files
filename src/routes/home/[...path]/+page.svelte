<script lang="ts">
    import { onMount } from 'svelte';
    import PhotoSwipeLightbox from 'photoswipe/lightbox';
    import PhotoSwipeVideoPlugin from '$lib/photoswipe-video-plugin.esm.js';
    import '../../../app.css';
    import 'photoswipe/style.css';
    import icons from '$lib/assets/bootstrap-icons.svg';
    import type { Entry } from './+page.server';

    export let data;

    let entries = new Array<Entry>();
    let selected = new Set<Entry>();
    let lastToggled: Entry;

    const collator = new Intl.Collator(undefined, {numeric: true, sensitivity: 'base'});
    $: entries = data.entries.sort((a, b) => Number(b.dir) - Number(a.dir) || collator.compare(a.name, b.name));

    onMount(() => {
        let lightbox = new PhotoSwipeLightbox({
            gallery: '#gallery',
            children: 'a[target]',
            showHideAnimationType: 'fade',
            pswpModule: () => import('photoswipe')
        });
        lightbox.init();

        lightbox.addFilter('itemData', (data) => {
            if (!data.width) {
                let tmb = data.element.getElementsByTagName('img')[0];
                data.width = tmb.naturalWidth;
                data.height = tmb.naturalHeight;
            }
            return data;
        });

        lightbox.on('contentLoadImage', (e) => {
            e.preventDefault();
            let {content} = e;
            const imageElement = /** @type HTMLImageElement */ (content.element);

            content.updateSrcsetSizes();

            if (content.data.srcset) {
                imageElement.srcset = content.data.srcset;
            }

            imageElement.src = content.data.src ?? '';
            imageElement.alt = content.data.alt ?? '';

            content.state = 'loading';

            if (imageElement.complete) {
                content.onLoaded();
            } else {
                imageElement.onload = () => {
                    content.width = content.data.width = content.element.naturalWidth;
                    content.height = content.data.height = content.element.naturalHeight;
                    if (content.hasSlide) {
                        content.slide.width = content.width;
                        content.slide.height = content.height;
                    }
                    console.log(content)
                    lightbox.pswp.updateSize(true);
                    content.onLoaded();
                };

                imageElement.onerror = () => {
                    content.onError();
                };
            }

        });

        new PhotoSwipeVideoPlugin(lightbox, {});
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
</script>

<header class="sticky top-0 z-10 px-4 py-3 font-semibold text-sm bg-slate-50/90 backdrop-blur-sm ring-1 ring-slate-900/10 overflow-x-auto">
    <nav class="">
        <ul class="inline-flex items-center">
            <li class="inline-flex items-center">
                <a href="/home">
                    <svg class="bi" width="16" height="16" fill="currentColor">
                        <use xlink:href="{icons}#house-door-fill"/>
                    </svg>
                </a>
            </li>
            {#each data.path as dir, i}
                <li class="inline-flex items-center whitespace-nowrap">
                    <svg class="bi mx-1" width="16" height="16" fill="currentColor">
                        <use xlink:href="{icons}#chevron-right"/>
                    </svg>
                    <a href="/home/{data.path.slice(0, i + 1).join('/')}">
                        {dir}
                    </a>
                </li>
            {/each}
        </ul>
    </nav>
</header>

<main class="grid grid-cols-[repeat(auto-fill,_minmax(160px,_auto))] gap-2 p-2" id="gallery">
    {#each entries as entry}
        {#if entry.dir}
            <a
                href="/home/{entry.path}"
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
            {@const isImage = entry.mime?.startsWith('image/')}
            {@const isVideo = entry.mime?.startsWith('video/')}
            {#if isImage || isVideo}
                <a
                    href="/img?path={encodeURIComponent(entry.path)}{isImage ? '&convert=view' : ''}"
                    data-pswp-width={entry.width}
                    data-pswp-height={entry.height}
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
                >
                    <img
                        src="/img?path={encodeURIComponent(entry.path)}&convert=thumb_{entry.width > entry.height ? 'h' : 'v'}"
                        alt={entry.name}
                        loading="lazy"
                        class="w-full aspect-square object-center object-cover rounded"
                    />
                    <div class="text-sm max-w-full truncate">{entry.name}</div>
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
                    href="/download?path={encodeURIComponent(entry.path)}"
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
