import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { SetupCodeMode } from '../../../shared/types';
import { ApiError, login, setup } from '../api';
import { t } from '../i18n';
import { Logo } from './Logo';
import { Button, TextField } from './ui';

const MIN_PASSWORD = 8;

function Card({ title, subtitle, children }: { title?: string; subtitle?: string; children: ReactNode }) {
    useEffect(() => { document.title = title ?? 'vkurko/files'; }, [title]);
    return (
        <div className="flex min-h-dvh items-start justify-center bg-slate-50 px-4 pt-[12vh] sm:items-center sm:pt-0 dark:bg-slate-950">
            <div className="w-full max-w-sm">
                <div className="mb-6 flex flex-col items-center gap-3 text-center">
                    <Logo className="h-12 sm:h-14" />
                    {title && <h1 className="mt-2 text-xl font-semibold">{title}</h1>}
                    {subtitle && <p className="text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
                </div>
                <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-900/5 dark:bg-slate-900 dark:ring-white/10">
                    {children}
                </div>
            </div>
        </div>
    );
}

export function LoginPage() {
    const queryClient = useQueryClient();
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        try {
            await login(username, password);
            // Drop everything cached for the previous session and load it again.
            await queryClient.resetQueries();
        } catch (err) {
            setError(err instanceof ApiError && err.status === 429 ? t.tooManyAttempts : err instanceof ApiError && err.status === 401 ? t.wrongCredentials : t.error);
            setBusy(false);
        }
    };

    return (
        <Card>
            <form onSubmit={submit} className="flex flex-col gap-4">
                <TextField label={t.username} value={username} onChange={e => setUsername(e.target.value)}
                    autoComplete="username" autoCapitalize="off" spellCheck={false} required autoFocus />
                <TextField label={t.password} type="password" value={password} onChange={e => setPassword(e.target.value)}
                    autoComplete="current-password" required />
                {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
                <Button type="submit" variant="primary" busy={busy} disabled={!username || !password}>{t.signIn}</Button>
            </form>
        </Card>
    );
}

export function SetupPage({ codeMode }: { codeMode: SetupCodeMode }) {
    const queryClient = useQueryClient();
    const [code, setCode] = useState('');
    const [username, setUsername] = useState('admin');
    const [password, setPassword] = useState('');
    const [repeat, setRepeat] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const tooShort = password.length > 0 && password.length < MIN_PASSWORD;
    const differs = repeat.length > 0 && repeat !== password;

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (tooShort || differs || !password) return;
        setBusy(true);
        setError('');
        try {
            await setup(username, password, code);
            // Drop everything cached for the previous session and load it again.
            await queryClient.resetQueries();
        } catch (err) {
            setError(err instanceof ApiError && err.status === 429 ? t.tooManyAttempts
                : err instanceof ApiError && err.message === 'Wrong setup code' ? t.wrongSetupCode
                : err instanceof ApiError ? err.message : t.error);
            setBusy(false);
        }
    };

    return (
        <Card title={t.setupTitle}>
            <form onSubmit={submit} className="flex flex-col gap-4">
                {codeMode !== 'off' && (
                    <TextField label={t.setupCode} value={code} onChange={e => setCode(e.target.value)}
                        hint={codeMode === 'auto' ? t.setupCodeAutoHint : t.setupCodeCustomHint}
                        autoComplete="off" autoCapitalize="off" spellCheck={false} required autoFocus />
                )}
                <TextField label={t.username} value={username} onChange={e => setUsername(e.target.value)}
                    autoComplete="username" autoCapitalize="off" spellCheck={false} required />
                <TextField label={t.password} type="password" value={password} onChange={e => setPassword(e.target.value)}
                    autoComplete="new-password" required autoFocus={codeMode === 'off'} error={tooShort ? t.passwordTooShort(MIN_PASSWORD) : undefined} />
                <TextField label={t.repeatPassword} type="password" value={repeat} onChange={e => setRepeat(e.target.value)}
                    autoComplete="new-password" required error={differs ? t.passwordsDiffer : undefined} />
                {error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
                <Button type="submit" variant="primary" busy={busy} disabled={(codeMode !== 'off' && !code) || !username || !password || tooShort || repeat !== password}>
                    {t.createAdmin}
                </Button>
            </form>
        </Card>
    );
}
