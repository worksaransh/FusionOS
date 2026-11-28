import { useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { findTcode, searchTcodes } from '../tcodes';

/** SAP-style command field: type a tcode (MIGO, VA01, ME23N…) and press Enter. */
export function TcodeBar({ onNavigate }: { onNavigate?: () => void }) {
  const navigate = useNavigate();
  const listId = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const suggestions = searchTcodes(value);

  const go = (input: string) => {
    const hit = findTcode(input);
    if (!hit) {
      setError(`Transaction ${input.trim().toUpperCase()} does not exist`);
      return;
    }
    setError(null);
    setValue('');
    navigate(hit.path);
    onNavigate?.();
  };

  return (
    <div className="relative hidden lg:block">
      <input
        aria-label="Transaction code"
        aria-controls={listId}
        placeholder="Tcode (e.g. MIGO)"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && value.trim()) go(value);
          if (e.key === 'Escape') setValue('');
        }}
        className="w-40 rounded-lg border border-border bg-surface-muted/50 px-3 py-1.5 font-mono text-xs uppercase text-text placeholder:normal-case focus:border-primary focus:outline-none"
      />
      {(suggestions.length > 0 || error) && (
        <ul id={listId} className="absolute left-0 top-full z-40 mt-1 w-80 overflow-hidden rounded-lg border border-border bg-surface text-xs shadow-lg">
          {error && <li className="px-3 py-2 text-danger">{error}</li>}
          {!error &&
            suggestions.map((s) => (
              <li key={s.code}>
                <button type="button" onClick={() => go(s.code)} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-surface-muted">
                  <span className="w-28 shrink-0 font-mono font-semibold text-primary">{s.code}</span>
                  <span className="truncate text-text-muted">{s.title}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}
