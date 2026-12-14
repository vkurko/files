import { useBackToClose } from '../backstack';
import { lang, t } from '../i18n';
import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Phones: a sheet that slides up from the bottom. Wider screens: a centred dialog. */
export function Modal({ title, onClose, children, footer, tall = false }: {
    title: ReactNode;
    onClose: () => void;
    children: ReactNode;
    footer?: ReactNode;
    /** A fixed height whatever the content (e.g. browsing folders): full screen on phones. */
    tall?: boolean;
}) {
    const titleId = useId();
    const panel = useRef<HTMLDivElement>(null);
    useBackToClose(true, onClose);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            // A dialog over the viewer: the arrows must not page the viewer behind it.
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.stopPropagation();
            if (e.key === 'Escape') {
                // An open list inside the dialog closes first (it handles Escape itself).
                if (panel.current?.querySelector('[role="menu"]')) return;
                e.stopPropagation();
                onClose();
            }
        };
        const { overflow } = document.documentElement.style;
        document.documentElement.style.overflow = 'hidden';
        window.addEventListener('keydown', onKey, true);
        // Focus the first field, or the dialog itself.
        const first = panel.current?.querySelector<HTMLElement>('input, [data-autofocus]');
        (first ?? panel.current)?.focus();
        return () => {
            document.documentElement.style.overflow = overflow;
            window.removeEventListener('keydown', onKey, true);
        };
    }, [onClose]);

    return createPortal(
        <div className="fixed inset-0 z-[100010] flex items-end justify-center sm:items-center sm:p-4">
            <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden />
            <div
                ref={panel}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                className={`relative flex w-full flex-col bg-white pb-[env(safe-area-inset-bottom)] shadow-xl outline-none sm:rounded-2xl sm:pb-0 dark:bg-slate-800 ${tall
                    ? 'h-dvh pt-[env(safe-area-inset-top)] sm:h-[min(36rem,85dvh)] sm:max-w-lg sm:pt-0'
                    : 'max-h-[85dvh] rounded-t-2xl sm:max-w-md'}`}
            >
                <div className="flex shrink-0 items-center gap-2 py-2 pr-2 pl-5">
                    <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
                    <button type="button" onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700" aria-label="Close">
                        <X className="size-5" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
                {footer && <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-slate-900/10 px-5 py-3 sm:flex-row sm:justify-end dark:border-white/10">{footer}</div>}
            </div>
        </div>,
        document.body,
    );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger'; busy?: boolean };

export function Button({ variant = 'secondary', busy, className = '', children, disabled, ...props }: ButtonProps) {
    const styles = {
        primary: 'bg-blue-600 text-white hover:bg-blue-700 disabled:bg-blue-600/50',
        secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200 disabled:opacity-50 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600',
        danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-600/50',
    }[variant];
    return (
        <button
            type="button"
            disabled={disabled || busy}
            className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 font-medium transition-colors sm:min-h-9 sm:rounded-lg sm:text-sm ${styles} ${className}`}
            {...props}
        >
            {children}
        </button>
    );
}

type ToastAction = { label: string; onClick: () => void };
type Toast = { id: number; text: string; kind: 'ok' | 'error'; action?: ToastAction };
const ToastContext = createContext<(text: string, kind?: Toast['kind'], action?: ToastAction) => void>(() => {});

export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const nextId = useRef(0);

    const dismiss = useCallback((id: number) => setToasts(list => list.filter(t => t.id !== id)), []);
    const show = useCallback((text: string, kind: Toast['kind'] = 'ok', action?: ToastAction) => {
        const id = nextId.current++;
        setToasts(list => [...list.slice(-2), { id, text, kind, action }]);
        // Leave time to reach the action button (e.g. "Undo").
        setTimeout(() => dismiss(id), action ? 8000 : kind === 'error' ? 6000 : 3500);
    }, [dismiss]);

    return (
        <ToastContext.Provider value={show}>
            {children}
            {createPortal(
                <div className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex flex-col items-center gap-2 px-3" aria-live="polite">
                    {toasts.map(toast => (
                        <div key={toast.id} className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-slate-100 dark:text-slate-900">
                            {toast.kind === 'error'
                                ? <CircleAlert className="size-5 shrink-0 text-red-400 dark:text-red-600" />
                                : <CircleCheck className="size-5 shrink-0 text-green-400 dark:text-green-600" />}
                            <span className="min-w-0 flex-1">{toast.text}</span>
                            {toast.action && (
                                <button
                                    type="button"
                                    onClick={() => { dismiss(toast.id); toast.action!.onClick(); }}
                                    className="-my-1 shrink-0 rounded-lg px-2 py-1 font-semibold text-blue-300 hover:bg-white/10 dark:text-blue-700 dark:hover:bg-black/10"
                                >
                                    {toast.action.label}
                                </button>
                            )}
                        </div>
                    ))}
                </div>,
                document.body,
            )}
        </ToastContext.Provider>
    );
}

export function formatSize(bytes: number): string {
    const [b, ...units] = t.sizeUnits;
    if (bytes < 1024) return `${bytes} ${b}`;
    let value = bytes / 1024;
    let unit = 0;
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024;
        unit++;
    }
    return `${value.toLocaleString(lang, { maximumFractionDigits: value < 10 ? 1 : 0 })} ${units[unit]}`;
}

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string };

export function TextField({ label, error, hint, className = '', ...props }: FieldProps & { hint?: string }) {
    const id = useId();
    return (
        <div className={className}>
            <label htmlFor={id} className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">{label}</label>
            <input
                id={id}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30 sm:rounded-lg sm:py-2 dark:border-slate-600 dark:bg-slate-900"
                aria-invalid={error ? true : undefined}
                {...props}
            />
            {error && <p className="mt-1 text-sm text-red-600 dark:text-red-400">{error}</p>}
            {hint && !error && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{hint}</p>}
        </div>
    );
}

/** Label/value rows for details dialogs. */
export function InfoList({ rows }: { rows: Array<[string, ReactNode]> }) {
    return (
        <dl className="divide-y divide-slate-900/5 text-sm dark:divide-white/5">
            {rows.map(([label, value]) => (
                <div key={label} className="flex gap-3 py-2.5">
                    <dt className="w-36 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
                    <dd className="min-w-0 break-words">{value}</dd>
                </div>
            ))}
        </dl>
    );
}
