import { create } from 'zustand';

/** The non-standard event Chromium fires when the app can be installed. */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PwaState {
  installEvent: BeforeInstallPromptEvent | null;
  updateReady: boolean;
  installed: boolean;
}

export const usePwaStore = create<PwaState>(() => ({ installEvent: null, updateReady: false, installed: false }));

export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true);

export const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

let waitingWorker: ServiceWorker | null = null;

/** Shows the browser's install dialog (Chrome/Edge/Android). Returns true if the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const ev = usePwaStore.getState().installEvent;
  if (!ev) return false;
  await ev.prompt();
  const { outcome } = await ev.userChoice;
  usePwaStore.setState({ installEvent: null, installed: outcome === 'accepted' });
  return outcome === 'accepted';
}

/** Activates the waiting service worker; the page reloads once it takes control. */
export function applyUpdate() {
  if (waitingWorker) waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  else window.location.reload();
}

function trackWaiting(worker: ServiceWorker | null) {
  if (!worker) return;
  waitingWorker = worker;
  usePwaStore.setState({ updateReady: true });
}

/**
 * Registers /sw.js in production builds only. In development a service worker
 * would serve stale modules, so any left over from an earlier build is removed.
 */
export function initPwa() {
  if (typeof window === 'undefined') return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    usePwaStore.setState({ installEvent: e as BeforeInstallPromptEvent });
  });
  window.addEventListener('appinstalled', () => usePwaStore.setState({ installEvent: null, installed: true }));

  if (!('serviceWorker' in navigator)) return;

  if (!import.meta.env.PROD) {
    navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister())).catch(() => {});
    return;
  }

  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) trackWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          worker?.addEventListener('statechange', () => {
            // A new worker installed while an old one controls the page = an update is ready.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) trackWaiting(worker);
          });
        });
        // Check for a new version every 30 minutes and when the app comes back to the foreground.
        window.setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch(() => {
        // Non-fatal: the app works without the service worker, it just is not installable/offline.
      });
  });
}
