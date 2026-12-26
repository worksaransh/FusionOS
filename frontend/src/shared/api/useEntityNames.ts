import { useQueries } from '@tanstack/react-query';
import { apiClient } from './client';

interface Named {
  id: string;
  code?: string;
  name?: string;
}

/** Most distinct ids looked up per table, so a long list can't fan out into hundreds of requests. */
const MAX_LOOKUPS = 50;

/**
 * Resolves ids to display names with one cached GET per distinct id
 * (e.g. `/sales/customers/{id}`). Only runs when `enabled` — pass the role's
 * read permission so a role never requests records it can't see. Unknown or
 * still-loading ids fall back to a short id.
 */
export function useEntityNames(basePath: string, ids: Array<string | null | undefined>, companyId: string, enabled: boolean) {
  const unique = [...new Set(ids.filter((x): x is string => Boolean(x)))].slice(0, MAX_LOOKUPS);
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: ['entity-name', basePath, companyId, id],
      queryFn: () => apiClient.get<Named>(`${basePath}/${id}?companyId=${companyId}`),
      enabled: enabled && Boolean(companyId),
      staleTime: 5 * 60 * 1000,
      retry: false,
    })),
  });
  const names = new Map<string, string>();
  results.forEach((r, i) => {
    if (r.data?.name) names.set(unique[i], r.data.name);
  });
  return (id: string | null | undefined): string => (id ? names.get(id) ?? `${id.slice(0, 8)}…` : '—');
}
