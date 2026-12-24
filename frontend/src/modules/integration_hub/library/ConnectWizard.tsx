import { useState } from 'react';
import { ArrowLeft, Check, ExternalLink, Loader2, PartyPopper, X } from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../../../shared/ui/Button';
import { Modal } from '../../../shared/ui/Modal';
import { errorText, libraryApi, runSummary, settingsBody, useRefreshLibrary } from './api';
import { ConfigForm, ConnectorLogo, CopyField, Notice, Switch, TrustNote } from './LibraryUi';
import { capabilityTags, intervalLabel, missingRequired, type ConnectorManifest, type RunResult } from './libraryModel';

type Step = 'details' | 'verify' | 'sync' | 'done';
const STEPS: { id: Step; label: string }[] = [
  { id: 'details', label: 'Connect' },
  { id: 'verify', label: 'Verify' },
  { id: 'sync', label: 'Choose data' },
  { id: 'done', label: 'Done' },
];
const INTERVALS = [5, 15, 30, 60, 180, 720, 1440];

type CheckState = 'idle' | 'running' | 'ok' | 'failed';

/**
 * Four-step connect flow:
 *  1 Connect   — only the fields that are required up front; optional ones folded away.
 *  2 Verify    — creates the connection, stores credentials encrypted and tests them,
 *                showing each step so the wait feels purposeful.
 *  3 Choose    — what to sync and how often, pre-set to recommended defaults.
 *  4 Done      — the first sync's result (instant proof it works) and what to do next.
 * The connection is only created once the user commits on step 1, so browsing
 * the wizard never leaves half-made connections behind.
 */
export function ConnectWizard({
  manifest, companyId, onClose, onOpenConnection,
}: {
  manifest: ConnectorManifest;
  companyId: string;
  onClose: () => void;
  onOpenConnection: (connectionId: string, tab?: 'overview' | 'activity' | 'settings') => void;
}) {
  const refresh = useRefreshLibrary(companyId);
  const [step, setStep] = useState<Step>('details');
  const [label, setLabel] = useState(manifest.name.replace(/\s*\(.*\)$/, ''));
  const [values, setValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [checks, setChecks] = useState<{ create: CheckState; save: CheckState; test: CheckState }>({ create: 'idle', save: 'idle', test: 'idle' });
  const [failure, setFailure] = useState<string | null>(null);
  const [streams, setStreams] = useState(() =>
    // Outbound streams (stock push) overwrite data on the channel, so they start off.
    Object.fromEntries(manifest.streams.map((s) => [s.code, { enabled: !s.outbound, interval: s.defaultIntervalMinutes }])),
  );
  const [runFirst, setRunFirst] = useState(true);
  const [busy, setBusy] = useState(false);
  const [firstRun, setFirstRun] = useState<RunResult[]>([]);

  async function connectAndVerify() {
    const missing = missingRequired(manifest.config, values);
    if (missing.length || !label.trim()) {
      setErrors(missing.map((f) => f.name));
      return;
    }
    setErrors([]);
    setFailure(null);
    setStep('verify');
    let id = connectionId;
    try {
      if (!id) {
        setChecks({ create: 'running', save: 'idle', test: 'idle' });
        id = (await libraryApi.install(companyId, manifest.code, label.trim())).connectionId;
        setConnectionId(id);
      }
      setChecks({ create: 'ok', save: 'running', test: 'idle' });
      await libraryApi.saveSettings(companyId, id, settingsBody(manifest.config, values));
      // Secrets leave the browser's memory as soon as they are stored; plain values
      // (shop domain etc.) stay so "Fix details" never makes the user retype them.
      setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !manifest.config.find((f) => f.name === k)?.isSecret)));
      setChecks({ create: 'ok', save: 'ok', test: 'running' });
      const result = await libraryApi.test(companyId, id);
      if (!result.succeeded) {
        setChecks({ create: 'ok', save: 'ok', test: 'failed' });
        setFailure(result.message);
        return;
      }
      setChecks({ create: 'ok', save: 'ok', test: 'ok' });
      setTimeout(() => setStep('sync'), 700); // let the user register the green ticks
    } catch (e) {
      setChecks((c) => ({ create: c.create === 'running' ? 'failed' : c.create, save: c.save === 'running' ? 'failed' : c.save, test: c.test === 'running' ? 'failed' : c.test }));
      setFailure(errorText(e));
    } finally {
      await refresh();
    }
  }

  async function startSyncing() {
    if (!connectionId) return;
    setBusy(true);
    try {
      for (const s of manifest.streams) {
        const cfg = streams[s.code];
        await libraryApi.configureStream(companyId, connectionId, s.code, cfg.enabled, cfg.interval);
      }
      const results: RunResult[] = [];
      if (runFirst) {
        // First run only for streams the user switched on (never push stock they did not ask for).
        for (const s of manifest.streams) if (streams[s.code].enabled || !s.outbound) results.push(await libraryApi.run(companyId, connectionId, s.code));
      }
      setFirstRun(results);
      setStep('done');
    } catch (e) {
      setFailure(errorText(e));
    } finally {
      setBusy(false);
      await refresh();
    }
  }

  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const webhookUrl = connectionId ? `${window.location.origin}/api/v1/integration-hub/webhooks/${manifest.code}/${connectionId}` : '';

  return (
    <Modal isOpen onClose={onClose} title={`Connect ${manifest.name}`} subtitle={manifest.description} size="lg">
      <div className="flex flex-col gap-5">
        <ol className="flex items-center gap-2" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s.id} className="flex flex-1 items-center gap-2" aria-current={s.id === step ? 'step' : undefined}>
              <span
                className={clsx(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                  i < stepIndex ? 'bg-success text-white' : i === stepIndex ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-text-muted',
                )}
              >
                {i < stepIndex ? <Check size={13} /> : i + 1}
              </span>
              <span className={clsx('text-xs', i === stepIndex ? 'font-semibold text-text' : 'text-text-muted')}>{s.label}</span>
              {i < STEPS.length - 1 && <span className="h-px flex-1 bg-border" aria-hidden="true" />}
            </li>
          ))}
        </ol>

        {step === 'details' && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void connectAndVerify();
            }}
          >
            <div className="flex items-center gap-3 rounded-lg bg-surface-muted p-3">
              <ConnectorLogo code={manifest.code} name={manifest.name} />
              <div className="text-sm">
                <div className="font-medium">What you get</div>
                <div className="text-text-muted">{capabilityTags(manifest, 6).join(' · ') || manifest.description}</div>
              </div>
              {manifest.docsUrl && (
                <a className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline" href={manifest.docsUrl} target="_blank" rel="noreferrer">
                  Where do I find these? <ExternalLink size={12} />
                </a>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="conn-label" className="text-sm font-medium">Connection name</label>
              <input
                id="conn-label"
                className="rounded-md border border-border bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
                value={label}
                maxLength={200}
                onChange={(e) => setLabel(e.target.value)}
              />
              <span className="text-xs text-text-muted">Helps you tell stores or accounts apart, e.g. “{manifest.vendor} – main store”.</span>
            </div>
            <ConfigForm fields={manifest.config} values={values} errors={errors} onChange={(n, v) => setValues((s) => ({ ...s, [n]: v }))} />
            {failure && <Notice tone="danger">{failure}</Notice>}
            <TrustNote />
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
              <Button type="submit">{connectionId ? 'Save & verify again' : 'Connect & verify'}</Button>
            </div>
          </form>
        )}

        {step === 'verify' && (
          <div className="flex flex-col gap-4">
            <ul className="flex flex-col gap-3" aria-live="polite">
              <CheckRow state={checks.create} label="Creating the connection" />
              <CheckRow state={checks.save} label="Encrypting and saving credentials" />
              <CheckRow state={checks.test} label={`Checking access with ${manifest.vendor}`} />
            </ul>
            {failure && (
              <>
                <Notice tone="danger">
                  <div className="font-medium">We couldn’t connect yet</div>
                  <div>{failure}</div>
                  <div className="mt-1 text-xs opacity-80">Double-check the values (no extra spaces) and that the key has the required permissions.</div>
                </Notice>
                <div className="flex justify-end gap-2 border-t border-border pt-4">
                  <Button type="button" variant="secondary" onClick={onClose}>Finish later</Button>
                  <Button type="button" onClick={() => setStep('details')}>
                    <ArrowLeft size={14} className="mr-1" /> Fix details
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {step === 'sync' && (
          <div className="flex flex-col gap-4">
            <Notice tone="success">Connected to {manifest.vendor}. Now choose what FusionOS should keep in sync.</Notice>
            {manifest.streams.map((s) => {
              const cfg = streams[s.code];
              return (
                <div key={s.code} className="flex items-center gap-3 rounded-lg border border-border p-3">
                  <Switch
                    checked={cfg.enabled}
                    label={`Auto-sync ${s.label}`}
                    onChange={(v) => setStreams((st) => ({ ...st, [s.code]: { ...cfg, enabled: v } }))}
                  />
                  <div className="mr-auto">
                    <div className="text-sm font-medium">{s.label}</div>
                    <div className="text-xs text-text-muted">{s.description}</div>
                    {s.outbound && (
                      <div className={cfg.enabled ? 'mt-1 text-xs font-medium text-warning' : 'mt-1 text-xs text-text-muted'}>
                        {cfg.enabled
                          ? `${manifest.vendor} stock will be replaced by FusionOS stock for every mapped SKU.`
                          : 'Off — turn on once your SKU mapping and FusionOS stock are correct.'}
                      </div>
                    )}
                  </div>
                  <label className="flex items-center gap-1 text-xs text-text-muted">
                    every
                    <select
                      aria-label={`${s.label} sync interval`}
                      disabled={!cfg.enabled}
                      className="rounded-md border border-border bg-surface px-1.5 py-1 text-sm text-text disabled:opacity-50"
                      value={cfg.interval}
                      onChange={(e) => setStreams((st) => ({ ...st, [s.code]: { ...cfg, interval: Number(e.target.value) } }))}
                    >
                      {INTERVALS.map((m) => (
                        <option key={m} value={m}>
                          {intervalLabel(m)}{m === s.defaultIntervalMinutes ? ' (recommended)' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              );
            })}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={runFirst} onChange={(e) => setRunFirst(e.target.checked)} />
              Run the first sync now, so I can check the data
            </label>
            {failure && <Notice tone="danger">{failure}</Notice>}
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" onClick={() => void startSyncing()} disabled={busy}>
                {busy ? <><Loader2 size={14} className="mr-1 animate-spin" /> Syncing…</> : 'Start syncing'}
              </Button>
            </div>
          </div>
        )}

        {step === 'done' && connectionId && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col items-center gap-2 py-2 text-center">
              <div className="rounded-full bg-success/15 p-3 text-success"><PartyPopper size={26} /></div>
              <div className="text-base font-semibold">{label} is connected</div>
              <div className="text-sm text-text-muted">
                {Object.values(streams).some((s) => s.enabled)
                  ? 'FusionOS will keep it in sync automatically. You can change this any time.'
                  : 'Auto-sync is off — run a sync whenever you need fresh data.'}
              </div>
            </div>
            {firstRun.map((r) => (
              <Notice key={r.stream} tone={!r.ok ? 'danger' : r.failed + r.deadLettered > 0 ? 'warning' : 'success'}>
                <span className="font-medium capitalize">{r.stream}:</span> {runSummary(r)}
              </Notice>
            ))}
            {manifest.webhookTopics.length > 0 && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
                <div className="text-sm font-medium">Optional: real-time updates</div>
                <div className="text-xs text-text-muted">
                  Add this URL as a webhook in {manifest.vendor} ({manifest.webhookTopics.join(', ')}) and save its signing secret in Settings. It must be reachable from the internet.
                </div>
                <CopyField value={webhookUrl} label="webhook URL" />
              </div>
            )}
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="secondary" onClick={() => onOpenConnection(connectionId, 'activity')}>View synced data</Button>
              <Button type="button" onClick={onClose}>Done</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function CheckRow({ state, label }: { state: CheckState; label: string }) {
  return (
    <li className={clsx('flex items-center gap-3 text-sm', state === 'idle' && 'text-text-muted')}>
      <span className="flex h-6 w-6 items-center justify-center">
        {state === 'running' && <Loader2 size={18} className="animate-spin text-primary" />}
        {state === 'ok' && <Check size={18} className="text-success" />}
        {state === 'failed' && <X size={18} className="text-danger" />}
        {state === 'idle' && <span className="h-2 w-2 rounded-full bg-border" />}
      </span>
      {label}
    </li>
  );
}
