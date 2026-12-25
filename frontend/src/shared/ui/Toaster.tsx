import { useEffect } from 'react';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import clsx from 'clsx';
import { useToastStore, type ToastItem } from './toast';

const toneIcon = {
  success: <CheckCircle2 size={18} className="text-success" />,
  error: <AlertCircle size={18} className="text-danger" />,
  info: <Info size={18} className="text-primary" />,
  warning: <AlertTriangle size={18} className="text-warning" />,
};

function ToastCard({ t }: { t: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  useEffect(() => {
    if (!t.duration) return;
    const timer = window.setTimeout(() => dismiss(t.id), t.duration);
    return () => window.clearTimeout(timer);
  }, [t.id, t.duration, dismiss]);

  return (
    <div
      role={t.tone === 'error' ? 'alert' : 'status'}
      className="pointer-events-auto flex w-full animate-toast-in items-start gap-3 rounded-card border border-border bg-surface-elevated p-3.5 shadow-overlay sm:w-96"
    >
      <span className="mt-0.5 shrink-0" aria-hidden="true">{toneIcon[t.tone]}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text">{t.title}</p>
        {t.description && <p className="mt-0.5 text-sm text-text-muted">{t.description}</p>}
        {t.action && (
          <button
            type="button"
            onClick={() => {
              t.action!.onClick();
              dismiss(t.id);
            }}
            className="mt-2 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary-hover"
          >
            {t.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={() => dismiss(t.id)}
        className="-m-1 rounded-md p-1.5 text-text-muted hover:bg-surface-muted hover:text-text"
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** Renders queued toasts. Bottom-centre above the tab bar on phones, bottom-right on desktop. */
export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  return (
    <div
      aria-live="polite"
      className={clsx(
        'pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-3',
        'bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-6 md:right-6 md:left-auto md:items-end',
      )}
    >
      {toasts.map((t) => (
        <ToastCard key={t.id} t={t} />
      ))}
    </div>
  );
}
