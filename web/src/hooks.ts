import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

export function useMediaQuery(query: string): boolean {
    const subscribe = useCallback((onChange: () => void) => {
        const mql = window.matchMedia(query);
        mql.addEventListener('change', onChange);
        return () => mql.removeEventListener('change', onChange);
    }, [query]);
    return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** Matches Tailwind's `lg` breakpoint: from here the sidebar is a column, below it a drawer. */
export const useIsDesktop = () => useMediaQuery('(min-width: 64rem)');

export function useStoredBoolean(key: string, initial: boolean) {
    const [value, setValue] = useState(() => {
        const stored = localStorage.getItem(key);
        return stored === null ? initial : stored === 'true';
    });
    useEffect(() => localStorage.setItem(key, String(value)), [key, value]);
    return [value, setValue] as const;
}

export type View = 'grid' | 'list';

/** Tiles or a list; remembered in this browser. */
export function useStoredView() {
    const [view, setView] = useState<View>(() => (localStorage.getItem('view') === 'list' ? 'list' : 'grid'));
    useEffect(() => localStorage.setItem('view', view), [view]);
    return [view, setView] as const;
}
