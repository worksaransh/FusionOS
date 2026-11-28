import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** Tab state stored in the `?tab=` query param so sidebar sub-items can deep-link to a tab. */
export function useTabParam(defaultTab: string): [string, (tab: string) => void] {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? defaultTab;
  const setTab = useCallback(
    (next: string) => {
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          p.set('tab', next);
          return p;
        },
        { replace: true },
      );
    },
    [setParams],
  );
  return [tab, setTab];
}
