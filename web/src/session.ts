import { useQuery } from '@tanstack/react-query';
import { fetchInfo, fetchSession } from './api';

export const useSession = () => useQuery({ queryKey: ['session'], queryFn: fetchSession, staleTime: Infinity, retry: 1 });

/** The signed-in user. Only used below the sign-in gate, where it is always present. */
export function useUser() {
    return useSession().data!.user!;
}

export const useInfo = () => useQuery({ queryKey: ['info'], queryFn: fetchInfo, staleTime: 60_000 });
