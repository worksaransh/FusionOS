import { useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Eye, EyeOff, Info, Lock, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { hue, monogram, type ConfigField, type HealthTone, type SettingStatus } from './libraryModel';

export function ConnectorLogo({ code, name, size = 40 }: { code: string; name: string; size?: number }) {
  const h = hue(code);
  return (
    <div
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-lg font-bold"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: `hsl(${h} 70% 50% / 0.15)`,
        color: `hsl(${h} 65% 55%)`,
        border: `1px solid hsl(${h} 70% 50% / 0.3)`,
      }}
    >
      {monogram(name)}
    </div>
  );
}

const toneClasses: Record<HealthTone, string> = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/15 text-danger',
  muted: 'bg-surface-muted text-text-muted',
};

export function TonePill({ tone, children }: { tone: HealthTone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium', toneClasses[tone])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {children}
    </span>
  );
}

export function Notice({ tone, children, action }: { tone: HealthTone | 'info'; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === 'success' ? CheckCircle2 : tone === 'danger' ? XCircle : tone === 'warning' ? AlertTriangle : Info;
  const cls = tone === 'info' || tone === 'muted' ? 'border-border bg-surface-muted text-text' : clsx('border-transparent', toneClasses[tone]);
  return (
    <div role="status" className={clsx('flex items-start gap-2 rounded-lg border px-3 py-2 text-sm', cls)}>
      <Icon size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="mr-auto">{children}</div>
      {action}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        checked ? 'bg-primary' : 'bg-border',
      )}
    >
      <span className={clsx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  );
}

export function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-md border border-border bg-surface-muted px-2 py-1.5">
      <code className="min-w-0 flex-1 truncate text-xs" title={value}>{value}</code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-primary hover:bg-primary/10"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          } catch {
            /* clipboard blocked (plain http on LAN) — the text stays selectable */
          }
        }}
      >
        <Copy size={12} /> {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

export const TRUST_NOTE = 'Credentials are encrypted (AES-256) before they are stored and are never shown again. You can disconnect at any time.';

export function TrustNote() {
  return (
    <p className="flex items-start gap-1.5 text-xs text-text-muted">
      <Lock size={12} className="mt-0.5 shrink-0" aria-hidden="true" /> {TRUST_NOTE}
    </p>
  );
}

/**
 * Credential form. Required fields first; optional ones folded under
 * "Optional settings" so first-time users see only what they must fill.
 */
export function ConfigForm({
  fields, values, onChange, saved = [], errors = [],
}: {
  fields: ConfigField[];
  values: Record<string, string>;
  onChange: (name: string, value: string) => void;
  saved?: SettingStatus[];
  errors?: string[];
}) {
  const required = fields.filter((f) => f.required);
  const optional = fields.filter((f) => !f.required);
  const hasOptionalValues = optional.some((f) => values[f.name] || saved.find((s) => s.name === f.name)?.isSet);
  return (
    <div className="flex flex-col gap-3">
      {required.map((f) => (
        <FieldInput key={f.name} field={f} value={values[f.name] ?? ''} onChange={onChange} saved={saved} invalid={errors.includes(f.name)} />
      ))}
      {optional.length > 0 && (
        <details className="group rounded-lg border border-border px-3 py-2" open={hasOptionalValues || required.length === 0}>
          <summary className="cursor-pointer select-none text-sm font-medium text-text-muted group-open:mb-2">
            Optional settings <span className="font-normal">({optional.map((f) => f.label.toLowerCase()).join(', ')})</span>
          </summary>
          <div className="flex flex-col gap-3">
            {optional.map((f) => (
              <FieldInput key={f.name} field={f} value={values[f.name] ?? ''} onChange={onChange} saved={saved} invalid={false} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function FieldInput({ field, value, onChange, saved, invalid }: {
  field: ConfigField; value: string; onChange: (n: string, v: string) => void; saved: SettingStatus[]; invalid: boolean;
}) {
  const [reveal, setReveal] = useState(false);
  const isSaved = saved.find((s) => s.name === field.name)?.isSet ?? false;
  const id = `cfg-${field.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="flex items-center gap-2 text-sm font-medium">
        {field.label}
        {field.required && <span className="text-danger" aria-hidden="true">*</span>}
        {field.isSecret && isSaved && <span className="text-xs font-normal text-success">● saved securely</span>}
      </label>
      <div className="relative">
        <input
          id={id}
          name={field.name}
          type={field.isSecret && !reveal ? 'password' : 'text'}
          autoComplete={field.isSecret ? 'new-password' : 'off'}
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={field.help ? `${id}-help` : undefined}
          className={clsx(
            'w-full rounded-md border bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40',
            invalid ? 'border-danger' : 'border-border',
            field.isSecret && 'pr-9',
          )}
          placeholder={field.isSecret && isSaved ? 'Leave blank to keep the saved value' : field.placeholder ?? ''}
          value={value}
          onChange={(e) => onChange(field.name, e.target.value)}
        />
        {field.isSecret && (
          <button
            type="button"
            aria-label={reveal ? `Hide ${field.label}` : `Show ${field.label}`}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-text-muted hover:text-text"
            onClick={() => setReveal((r) => !r)}
          >
            {reveal ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        )}
      </div>
      {invalid ? (
        <span className="text-xs text-danger">{field.label} is required.</span>
      ) : (
        field.help && <span id={`${id}-help`} className="text-xs text-text-muted">{field.help}</span>
      )}
    </div>
  );
}
