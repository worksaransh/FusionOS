import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import type { PagedResult } from '../../../shared/api/types';
import type { Library, RunResult, SyncItem, TestResult } from './libraryModel';

export const libraryKey = (companyId: string | null | undefined) => ['connector-library', companyId] as const;

export function useLibrary(companyId: string | null | undefined) {
  return useQuery({
    queryKey: libraryKey(companyId),
    queryFn: () => apiClient.get<Library>(`/integration-hub/library?companyId=${companyId}`),
    enabled: Boolean(companyId),
    // Keep health cards fresh while the scheduler runs in the background.
    refetchInterval: 60_000,
  });
}

export function useRefreshLibrary(companyId: string | null | undefined) {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: libraryKey(companyId) }),
    qc.invalidateQueries({ queryKey: ['connector-items'] }),
  ]);
}

export function useSyncItems(connectionId: string, companyId: string | null | undefined, status: string) {
  return useQuery({
    queryKey: ['connector-items', connectionId, status],
    queryFn: () =>
      apiClient.get<PagedResult<SyncItem>>(
        `/integration-hub/library/connections/${connectionId}/items?companyId=${companyId}&page=1&pageSize=200${status ? `&status=${status}` : ''}`,
      ),
    enabled: Boolean(companyId),
  });
}

const base = '/integration-hub/library';

export const libraryApi = {
  install: (companyId: string, connectorCode: string, label: string) =>
    apiClient.post<{ connectionId: string }>(`${base}/connections`, { companyId, connectorCode, label }),
  saveSettings: (companyId: string, connectionId: string, values: Record<string, string>) =>
    apiClient.put(`${base}/connections/${connectionId}/settings`, { companyId, values }),
  test: (companyId: string, connectionId: string) => apiClient.post<TestResult>(`${base}/connections/${connectionId}/test`, { companyId }),
  configureStream: (companyId: string, connectionId: string, stream: string, enabled: boolean, intervalMinutes: number, resetCursor = false) =>
    apiClient.put(`${base}/connections/${connectionId}/streams/${stream}`, { companyId, enabled, intervalMinutes, resetCursor }),
  run: (companyId: string, connectionId: string, stream: string) =>
    apiClient.post<RunResult>(`${base}/connections/${connectionId}/streams/${stream}/run`, { companyId }),
  retry: (companyId: string, itemId: string) => apiClient.post<{ status: string }>(`${base}/items/${itemId}/retry`, { companyId }),
  disconnect: (companyId: string, connectionId: string) => apiClient.post(`/integration-hub/connections/${connectionId}/disconnect`, { companyId }),
};

export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Something went wrong');

/** Body for the settings PUT: blank secrets mean "keep", blank plain values mean "clear". */
export function settingsBody(fields: { name: string; isSecret: boolean }[], values: Record<string, string>, savedNames: string[] = []): Record<string, string> {
  const body: Record<string, string> = {};
  for (const f of fields) {
    const v = values[f.name];
    if (v === undefined) continue;
    if (v.trim() !== '') body[f.name] = v.trim();
    else if (!f.isSecret && savedNames.includes(f.name)) body[f.name] = '__clear__';
  }
  return body;
}

export function runSummary(r: RunResult): string {
  if (!r.ok) return `Sync stopped: ${r.error ?? 'unknown error'}`;
  if (r.read === 0 && r.retriedOk === 0) return 'Up to date — no new records since the last sync.';
  const parts = [`${r.processed} new record${r.processed === 1 ? '' : 's'} synced`];
  if (r.duplicates) parts.push(`${r.duplicates} already up to date`);
  if (r.retriedOk) parts.push(`${r.retriedOk} earlier failure${r.retriedOk === 1 ? '' : 's'} recovered`);
  if (r.failed + r.deadLettered) parts.push(`${r.failed + r.deadLettered} need review`);
  return parts.join(' · ');
}
