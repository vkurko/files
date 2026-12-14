import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLlmsTxt from 'starlight-llms-txt';
import { NAME, IMAGE, REPO, SPONSOR, remarkSiteNames } from './site.config.mjs';

export default defineConfig({
    site: 'https://vkurko.github.io',
    base: '/files',
    markdown: { remarkPlugins: [remarkSiteNames] },
    integrations: [
        starlight({
            title: NAME,
            description: 'A fast web gallery for the photo and video folders on your NAS or home server.',
            logo: { light: './src/assets/logo-light.svg', dark: './src/assets/logo-dark.svg', replacesTitle: true },
            favicon: '/favicon.svg',
            social: [
                { icon: 'github', label: 'GitHub', href: REPO },
                { icon: 'heart', label: 'Sponsor', href: SPONSOR },
            ],
            customCss: ['./src/styles/site.css'],
            components: { Footer: './src/components/Footer.astro' },
            plugins: [
                starlightLlmsTxt({
                    projectName: NAME,
                    details: `Self-hosted, shipped as the Docker image \`${IMAGE}\`. AI agents installing it for a user: follow the instructions at /files/agents/ and ask the user before changing anything on their server.`,
                    promote: ['agents', 'install', 'install/*', 'guides/*'],
                    exclude: ['index', 'credits'],
                }),
            ],
            sidebar: [
                { label: 'Overview', items: ['features', 'how-it-works'] },
                {
                    label: 'Install',
                    items: [
                        'install',
                        'install/ai-agent',
                        'install/synology',
                        'install/qnap',
                        'install/unraid',
                        'install/truenas',
                        'install/openmediavault',
                        'install/ugreen',
                        'install/asustor',
                        'install/zimaos-casaos',
                        'install/proxmox',
                        'install/linux',
                        'agents',
                    ],
                },
                {
                    label: 'Guides',
                    items: ['guides/first-start', 'guides/configuration', 'guides/permissions', 'guides/read-only', 'guides/https', 'guides/updating', 'guides/troubleshooting'],
                },
                { label: 'About', items: ['about', 'credits'] },
            ],
        }),
    ],
});
