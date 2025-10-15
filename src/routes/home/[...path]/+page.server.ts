import type { PageServerLoad } from './$types';
import { resolve } from 'path';
import { readdir } from 'fs/promises';
import Config from '$lib/config';

export const load: PageServerLoad = async function({ params, cookies }) {
    return {
        path: params.path,
        nav: params.path == '' ? [] : params.path.split('/'),
        entries: await getEntries(params.path),
        sort: cookies.get('sort') ?? 'asc'
    };
}

async function getEntries(path: string) {
    path = resolve(Config.path.files, path);

    if (path.startsWith(Config.path.files)) {
        return (await readdir(path, { withFileTypes: true }))
            .map(dirent => ({
                name: dirent.name,
                dir: dirent.isDirectory(),
            } as Entry));
    }

    return [];
}

export type Entry = {
    name: string,
    dir: boolean
};
