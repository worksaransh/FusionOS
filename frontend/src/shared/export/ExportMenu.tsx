import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../ui/Button';
import type { ExportFormat } from './exportTable';

/** "Export" button with CSV / Excel choices. */
export function ExportMenu({ onExport, disabled, label = 'Export' }: { onExport: (format: ExportFormat) => Promise<void> | void; disabled?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const run = async (format: ExportFormat) => {
    setOpen(false);
    setBusy(true);
    try {
      await onExport(format);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={ref} className="relative">
      <Button type="button" variant="secondary" className="flex items-center gap-1.5 text-xs" disabled={disabled || busy} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Download size={14} /> {busy ? 'Exporting…' : label}
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-44 overflow-hidden rounded-lg border border-border bg-surface text-sm shadow-xl">
          <button type="button" role="menuitem" className="block w-full px-3 py-2 text-left hover:bg-surface-muted" onClick={() => run('xlsx')}>
            Excel (.xlsx)
          </button>
          <button type="button" role="menuitem" className="block w-full px-3 py-2 text-left hover:bg-surface-muted" onClick={() => run('csv')}>
            CSV (.csv)
          </button>
        </div>
      )}
    </div>
  );
}
