import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Permission, Role } from '@roomsir-cc/shared';
import { api } from './api';

export interface SessionAdmin { id: string; email: string; fullName: string; role: Role; permissions: Permission[]; mfaEnabled: boolean; mfaVerified: boolean }
export interface Session { admin: SessionAdmin | null; environment: 'development' | 'staging' | 'production'; stripeMode: 'live' | 'test' | null; sessionIdleMinutes: number }

const Ctx = createContext<{ session: Session | undefined; loading: boolean; refresh: () => Promise<unknown>; can: (p: Permission) => boolean }>(null!);

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['session'], queryFn: () => api<Session>('/auth/session'), staleTime: 60_000, refetchInterval: 5 * 60_000 });
  useEffect(() => {
    const h = () => void qc.invalidateQueries({ queryKey: ['session'] });
    window.addEventListener('cc:unauthorized', h);
    return () => window.removeEventListener('cc:unauthorized', h);
  }, [qc]);
  const can = (p: Permission) => !!q.data?.admin?.mfaVerified && !!q.data.admin.permissions.includes(p);
  return <Ctx.Provider value={{ session: q.data, loading: q.isLoading, refresh: () => q.refetch(), can }}>{children}</Ctx.Provider>;
}
export const useSession = () => useContext(Ctx);
