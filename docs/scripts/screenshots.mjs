// Takes the site's screenshots from a running app.
//   1. python3 scripts/demo-library.py /tmp/demo/library
//   2. run the app with FILES_ROOT=/tmp/demo/library and a fresh DATA_ROOT
//   3. node scripts/screenshots.mjs [http://127.0.0.1:3124]
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.argv[2] ?? 'http://127.0.0.1:3124';
const OUT = new URL('../src/assets/screenshots/', import.meta.url).pathname;
const USER = { username: 'demo', password: 'demo-password-1' };

const DESKTOP = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 };
const PHONE = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };

const browser = await chromium.launch();
await mkdir(OUT, { recursive: true });

async function session(device, colorScheme, storage = {}) {
    const ctx = await browser.newContext({ ...device, colorScheme, locale: 'en-US' });
    await ctx.addInitScript(s => {
        if (!sessionStorage.getItem('seeded')) {
            for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
            sessionStorage.setItem('seeded', '1');
        }
    }, storage);
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.evaluate(async user => {
        const s = await (await fetch('/api/session')).json();
        const url = s.setupRequired ? '/api/setup' : '/api/login';
        const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(user) });
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
    }, USER);
    return page;
}

const browse = path => `${BASE}/browse/${path.split('/').map(encodeURIComponent).join('/')}`;

async function open(page, path) {
    await page.goto(browse(path));
    await settle(page);
}

// Waits until every visible thumbnail has loaded.
async function settle(page) {
    await page.waitForLoadState('networkidle');
    await page.waitForFunction(() => [...document.images].filter(i => i.getBoundingClientRect().top < innerHeight).every(i => i.complete && i.naturalWidth > 0), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(400);
}

async function shot(page, name) {
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `${OUT}${name}.jpg`, type: 'jpeg', quality: 88 });
    console.log(name);
}

async function openViewer(page, name) {
    await page.getByRole('link', { name }).first().click();
    await page.locator('.pswp--open').waitFor();
    await page.waitForTimeout(1200);
    await page.waitForLoadState('networkidle');
}

for (const scheme of ['light', 'dark']) {
    const page = await session(DESKTOP, scheme);
    await open(page, 'Travel/2025 Coast trip');
    await shot(page, `desktop-grid-${scheme}`);
    if (scheme === 'dark') {
        await openViewer(page, 'IMG_20250714_101426');
        await shot(page, 'desktop-viewer');
    }
    await page.context().close();
}

{
    const page = await session(DESKTOP, 'light', { view: 'list' });
    await open(page, 'Travel/City weekends');
    await shot(page, 'desktop-list');
    await page.context().close();
}

{
    const page = await session(DESKTOP, 'light');
    await open(page, 'Travel/2026 Mountains');
    for (const n of ['IMG_20260802_101426.jpg', 'IMG_20260802_105139.jpg', 'IMG_20260802_112852.jpg']) await page.getByRole('checkbox', { name: n }).click();
    await page.getByRole('button', { name: /move/i }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Travel' }).click();
    await page.waitForTimeout(800);
    await shot(page, 'desktop-move');
    await page.context().close();
}

{
    const page = await session(DESKTOP, 'light');
    await open(page, 'Documents');
    await openViewer(page, 'Packing list');
    await shot(page, 'desktop-document');
    await page.context().close();
}

for (const scheme of ['light', 'dark']) {
    const page = await session(PHONE, scheme);
    await open(page, 'Travel/2026 Mountains');
    await shot(page, `phone-grid-${scheme}`);
    if (scheme === 'light') {
        await openViewer(page, 'VID_20260802_174102');
        await page.locator('.pswp__video').first().evaluate(v => { v.pause(); v.currentTime = 3; });
        await page.waitForTimeout(800);
        await shot(page, 'phone-video');
    }
    await page.context().close();
}

await browser.close();
