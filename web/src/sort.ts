import { useEffect, useState } from 'react';
import type { Entry } from '../../shared/types';
import { lang } from './i18n';

export type SortKey = 'name' | 'date' | 'size';
export type Sort = { key: SortKey; desc: boolean };

const STORAGE_KEY = 'files.sort';
const DEFAULT_SORT: Sort = { key: 'name', desc: false };

function load(): Sort {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '');
        if (['name', 'date', 'size'].includes(value?.key) && typeof value?.desc === 'boolean') return value;
    } catch { /* default */ }
    return DEFAULT_SORT;
}

export function useSort() {
    const [sort, setSort] = useState(load);
    useEffect(() => localStorage.setItem(STORAGE_KEY, JSON.stringify(sort)), [sort]);
    return [sort, setSort] as const;
}

const collator = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' });

/** Folders always come first; ties fall back to name order. */
export function sortEntries(entries: Entry[], { key, desc }: Sort): Entry[] {
    const dir = desc ? -1 : 1;
    return entries.toSorted((a, b) => {
        const folders = Number(b.kind === 'dir') - Number(a.kind === 'dir');
        if (folders) return folders;
        let cmp = 0;
        if (key === 'date') cmp = a.mtime - b.mtime;
        else if (key === 'size') cmp = a.size - b.size;
        return dir * (cmp || collator.compare(a.name, b.name));
    });
}
