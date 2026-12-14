// First: its Back handler must run before the router's.
import './backstack';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { LoaderCircle } from 'lucide-react';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, Outlet, RouterProvider, ScrollRestoration, useLocation } from 'react-router';
import { UNAUTHORIZED_EVENT } from './api';
import { LoginPage, SetupPage } from './components/AuthPages';
import { AppShell } from './components/AppShell';
import { FolderPage } from './components/FolderPage';
import { TrashPage } from './components/TrashPage';
import { SettingsPage } from './components/SettingsPage';
import { ToastProvider } from './components/ui';
import { lang, t } from './i18n';
import { useSession } from './session';
import './index.css';

document.documentElement.lang = lang;

const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true } },
});

function Root() {
    return (
        <>
            {/* Returning to a folder restores where you were in it. */}
            <ScrollRestoration getKey={location => location.pathname} />
            <Outlet />
        </>
    );
}

/** Links from the previous version used /home/<path>. */
function LegacyRedirect() {
    const { pathname } = useLocation();
    return <Navigate to={pathname.replace(/^\/home/, '/browse')} replace />;
}

const router = createBrowserRouter([
    {
        element: <Root />,
        children: [
            {
                // One frame (sidebar + page) for every section.
                element: <AppShell />,
                children: [
                    { path: '/browse/*', element: <FolderPage /> },
                    { path: '/settings', element: <SettingsPage /> },
                    { path: '/trash', element: <TrashPage /> },
                ],
            },
            { path: '/home/*', element: <LegacyRedirect /> },
            { path: '*', element: <Navigate to="/browse/" replace /> },
        ],
    },
]);

/** Setup page until there is an admin, sign-in page until signed in, then the app. */
function Gate() {
    const queryClient = useQueryClient();
    const session = useSession();

    useEffect(() => {
        const onUnauthorized = () => queryClient.invalidateQueries({ queryKey: ['session'] });
        window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
        return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    }, [queryClient]);

    if (session.isPending) {
        return <div className="grid min-h-dvh place-items-center text-slate-400"><LoaderCircle className="size-6 animate-spin" /></div>;
    }
    if (session.isError) {
        return (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-slate-500">
                <p>{t.loadError}</p>
                <button type="button" className="text-blue-600" onClick={() => session.refetch()}>{t.retry}</button>
            </div>
        );
    }
    if (session.data.setupRequired) return <SetupPage codeMode={session.data.setupCode ?? 'off'} />;
    if (!session.data.user) return <LoginPage />;
    return <RouterProvider router={router} />;
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <QueryClientProvider client={queryClient}>
            <ToastProvider>
                <Gate />
            </ToastProvider>
        </QueryClientProvider>
    </StrictMode>,
);
