import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useIsDesktop, useStoredBoolean } from '../hooks';
import { Sidebar } from './Sidebar';

type Shell = {
    /** Phones: opens the folder drawer. Desktop: shows or hides the sidebar column. */
    toggleSidebar: () => void;
};

const ShellContext = createContext<Shell>({ toggleSidebar: () => {} });

export const useShell = () => useContext(ShellContext);

/** Folder path from the URL: `/browse/a%20b/c` → `a b/c`; null outside the folder view. */
export function useFolderPath(): string | null {
    const { pathname } = useLocation();
    if (!/^\/browse(\/|$)/.test(pathname)) return null;
    return pathname
        .replace(/^\/browse\/?/, '')
        .split('/')
        .filter(Boolean)
        .map(segment => {
            try {
                return decodeURIComponent(segment);
            } catch {
                return segment;
            }
        })
        .join('/');
}

/**
 * The frame every section lives in: the sidebar (folder tree, trash, settings) and the page.
 * Switching between folders, the trash and settings only changes the page.
 */
export function AppShell() {
    const { pathname } = useLocation();
    const folder = useFolderPath();
    const isDesktop = useIsDesktop();
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [columnOpen, setColumnOpen] = useStoredBoolean('files.sidebar', true);

    const closeDrawer = useCallback(() => setDrawerOpen(false), []);
    useEffect(closeDrawer, [pathname, closeDrawer]);

    const toggleSidebar = useCallback(
        () => (isDesktop ? setColumnOpen(o => !o) : setDrawerOpen(o => !o)),
        [isDesktop, setColumnOpen],
    );

    return (
        <ShellContext.Provider value={{ toggleSidebar }}>
            <div className="flex min-h-dvh">
                <Sidebar
                    current={folder}
                    mode={isDesktop ? 'column' : 'drawer'}
                    open={isDesktop ? columnOpen : drawerOpen}
                    onClose={closeDrawer}
                />
                <div className="flex min-w-0 flex-1 flex-col">
                    <Outlet />
                </div>
            </div>
        </ShellContext.Provider>
    );
}
