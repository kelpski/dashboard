import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, put } from './api';

/** Per-admin preferences stored server-side (layout, presets), so they follow the person across devices. */
export function usePrefs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['prefs'], queryFn: () => api<{ preferences: Record<string, any> }>('/auth/preferences').then((r) => r.preferences), staleTime: Infinity });
  const m = useMutation({
    mutationFn: (patch: Record<string, unknown>) => put('/auth/preferences', patch),
    onMutate: (patch) => qc.setQueryData(['prefs'], (old: any) => ({ ...(old ?? {}), ...patch })),
  });
  return { prefs: q.data, loaded: q.isFetched, save: m.mutate };
}
