import { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePwaStore, promptInstall, isIOS, isStandalone } from './pwa';
import { Button } from '../ui/Button';
import { toast } from '../ui/toast';

const DISMISS_KEY = 'fusionos.install-card-dismissed';

/**
 * "Install the app" card. Chrome/Edge/Android get the native install dialog
 * (beforeinstallprompt); iPhone/iPad get Add to Home Screen steps, since Safari
 * has no install API. Hidden once installed, when running standalone, or dismissed.
 */
export function InstallAppCard() {
  const installEvent = usePwaStore((s) => s.installEvent);
  const installed = usePwaStore((s) => s.installed);
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === '1');
  const ios = isIOS();

  if (dismissed || installed || isStandalone() || (!installEvent && !ios)) return null;

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <section
      aria-label="Install FusionOS"
      className="relative animate-rise-in overflow-hidden rounded-card border border-primary/30 bg-gradient-to-br from-primary/10 via-surface to-accent/10 p-4 shadow-card"
    >
      <button
        type="button"
        aria-label="Hide install suggestion"
        onClick={dismiss}
        className="absolute right-2 top-2 rounded-md p-1.5 text-text-muted hover:bg-surface-muted hover:text-text"
      >
        <X size={16} />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-card" aria-hidden="true">
          <Smartphone size={20} />
        </span>
        <div className="min-w-0">
          <p className="font-semibold text-text">Install FusionOS</p>
          <p className="mt-0.5 text-sm text-text-muted">Open it from your home screen like an app, full screen and faster to start.</p>
        </div>
      </div>

      {installEvent ? (
        <Button
          type="button"
          className="mt-4 w-full"
          onClick={async () => {
            if (await promptInstall()) toast.success('FusionOS installed', { description: 'Find it on your home screen or app list.' });
          }}
        >
          <Download size={16} /> Install app
        </Button>
      ) : (
        <ol className="mt-4 space-y-2 text-sm text-text-secondary">
          <li className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs font-bold text-primary shadow-card">1</span>
            Tap <Share size={15} className="text-primary" aria-label="Share" /> in Safari
          </li>
          <li className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface text-xs font-bold text-primary shadow-card">2</span>
            Choose <strong className="inline-flex items-center gap-1">Add to Home Screen <PlusSquare size={15} aria-hidden="true" /></strong>
          </li>
        </ol>
      )}
    </section>
  );
}
