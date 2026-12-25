import { useEffect, useRef } from 'react';
import { usePwaStore, applyUpdate } from './pwa';
import { toast } from '../ui/toast';

/** App-wide PWA feedback: "update available" and offline/online toasts. Mounted once in App. */
export function PwaPrompts() {
  const updateReady = usePwaStore((s) => s.updateReady);
  const shown = useRef(false);

  useEffect(() => {
    if (!updateReady || shown.current) return;
    shown.current = true;
    toast.info('A new version of FusionOS is ready', {
      description: 'Reload to get the latest improvements.',
      action: { label: 'Reload now', onClick: applyUpdate },
      duration: 0,
    });
  }, [updateReady]);

  useEffect(() => {
    let offlineId: number | null = null;
    const onOffline = () => {
      offlineId = toast.warning('You are offline', { description: 'Live figures will refresh when you reconnect.', duration: 0 });
    };
    const onOnline = () => {
      if (offlineId !== null) toast.dismiss(offlineId);
      offlineId = null;
      toast.success('Back online');
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  return null;
}
