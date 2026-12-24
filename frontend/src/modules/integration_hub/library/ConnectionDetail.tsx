import { useState } from 'react';
import { Loader2, Play, RefreshCw, RotateCcw, Unplug } from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../../../shared/ui/Button';
import { DataTable } from '../../../shared/ui/DataTable';
import { Modal } from '../../../shared/ui/Modal';
import { Tabs } from '../../../shared/ui/Tabs';
import { errorText, libraryApi, runSummary, settingsBody, useRefreshLibrary, useSyncItems } from './api';
import { ConfigForm, ConnectorLogo, CopyField, Notice, Switch, TonePill, TrustNote } from './LibraryUi';
import {
  connectionHealth, intervalLabel, lastSync, relativeTime, totalSynced,
  type ConnectorManifest, type HealthTone, type LibraryConnection, type SyncItem,
} from './libraryModel';

export type DetailTab = 'overview' | 'activity' | 'settings';
const INTERVALS = [5, 15, 30, 60, 180, 720, 1440];

const STATUS_FILTERS: { id: string; label: string; key?: string }[] = [
  { id: '', label: 'All' },
  { id: 'DeadLetter', label: 'Needs review', key: 'DeadLetter' },
  { id: 'Failed', label: 'Retrying', key: 'Failed' },
  { id: 'Succeeded', label: 'Synced', key: 'Succeeded' },
];

const statusView: Record<string, { label: string; tone: HealthTone }> = {
  Succeeded: { label: 'Synced', tone: 'success' },
  Duplicate: { label: 'Unchanged', tone: 'muted' },
  Failed: { label: 'Retrying', tone: 'warning' },
  DeadLetter: { label: 'Needs review', tone: 'danger' },
};

export function ConnectionDetail({
  connection, manifest, companyId, initialTab = 'overview', onClose,
}: {
  connection: LibraryConnection;
  manifest: ConnectorManifest;
  companyId: string;
  initialTab?: DetailTab;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const [notice, setNotice] = useState<{ tone: HealthTone | 'info'; text: string } | null>(null);
  const health = connectionHealth(connection, manifest);
  const attention = (connection.itemCounts.DeadLetter ?? 0) + (connection.itemCounts.Failed ?? 0);

  return (
    <Modal isOpen onClose={onClose} title={connection.label} subtitle={`${manifest.name !== connection.label ? `${manifest.name} · ` : ''}connected ${relativeTime(connection.connectedAt)}`} size="xl">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <ConnectorLogo code={manifest.code} name={manifest.name} size={44} />
          <div className="mr-auto">
            <TonePill tone={health.tone}>{health.label}</TonePill>
            <div className="mt-1 text-sm text-text-muted">{health.detail}</div>
          </div>
          <Stat label="Records synced" value={totalSynced(connection).toLocaleString('en-IN')} />
          <Stat label="Need review" value={String(attention)} tone={attention ? 'danger' : undefined} />
          <Stat label="Last sync" value={relativeTime(lastSync(connection))} />
        </div>

        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}

        <Tabs
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'activity', label: 'Activity', count: attention || undefined },
            { id: 'settings', label: 'Settings' },
          ]}
          activeTab={tab}
          onChange={(id) => setTab(id as DetailTab)}
        />

        {tab === 'overview' && <OverviewTab connection={connection} manifest={manifest} companyId={companyId} onNotice={setNotice} />}
        {tab === 'activity' && <ActivityTab connection={connection} companyId={companyId} onNotice={setNotice} />}
        {tab === 'settings' && <SettingsTab connection={connection} manifest={manifest} companyId={companyId} onNotice={setNotice} onDisconnected={onClose} />}
      </div>
    </Modal>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'danger' }) {
  return (
    <div className="min-w-24 rounded-lg border border-border px-3 py-1.5 text-right">
      <div className={clsx('text-base font-semibold', tone === 'danger' && 'text-danger')}>{value}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

type NoticeFn = (n: { tone: HealthTone | 'info'; text: string } | null) => void;

function OverviewTab({ connection, manifest, companyId, onNotice }: { connection: LibraryConnection; manifest: ConnectorManifest; companyId: string; onNotice: NoticeFn }) {
  const refresh = useRefreshLibrary(companyId);
  const [running, setRunning] = useState<string | null>(null);

  async function run(stream: string) {
    setRunning(stream);
    onNotice(null);
    try {
      const r = await libraryApi.run(companyId, connection.id, stream);
      onNotice({ tone: !r.ok ? 'danger' : r.failed + r.deadLettered > 0 ? 'warning' : 'success', text: runSummary(r) });
    } catch (e) {
      onNotice({ tone: 'danger', text: errorText(e) });
    } finally {
      setRunning(null);
      await refresh();
    }
  }

  async function configure(stream: string, enabled: boolean, interval: number, resetCursor = false) {
    try {
      await libraryApi.configureStream(companyId, connection.id, stream, enabled, interval, resetCursor);
      if (resetCursor) onNotice({ tone: 'info', text: 'Sync position reset — the next sync re-reads from the beginning. Already-synced records are skipped.' });
      await refresh();
    } catch (e) {
      onNotice({ tone: 'danger', text: errorText(e) });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {manifest.streams.map((def) => {
        const s = connection.streams.find((x) => x.stream === def.code);
        const enabled = s?.enabled ?? false;
        const interval = s?.intervalMinutes ?? def.defaultIntervalMinutes;
        return (
          <div key={def.code} className="flex flex-col gap-3 rounded-lg border border-border p-3">
            <div className="flex flex-wrap items-center gap-3">
              <Switch checked={enabled} label={`Auto-sync ${def.label}`} onChange={(v) => void configure(def.code, v, interval)} />
              <div className="mr-auto">
                <div className="text-sm font-medium">{def.label}</div>
                <div className="text-xs text-text-muted">
                  {enabled ? `Auto-sync every ${intervalLabel(interval)} · next ${relativeTime(s?.nextRunAt ?? null)}` : 'Auto-sync off'}
                  {' · '}last {relativeTime(s?.lastRunAt ?? null)}
                  {s?.lastRunAt ? ` (${s.lastRecordCount} record${s.lastRecordCount === 1 ? '' : 's'})` : ''}
                </div>
              </div>
              <select
                aria-label={`${def.label} sync interval`}
                className="rounded-md border border-border bg-surface px-1.5 py-1 text-sm"
                value={interval}
                onChange={(e) => void configure(def.code, enabled, Number(e.target.value))}
              >
                {INTERVALS.map((m) => <option key={m} value={m}>Every {intervalLabel(m)}</option>)}
              </select>
              <Button type="button" onClick={() => void run(def.code)} disabled={running !== null}>
                {running === def.code ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Play size={14} className="mr-1" />}
                {running === def.code ? 'Syncing…' : 'Sync now'}
              </Button>
            </div>
            {s?.lastError && <Notice tone="danger">{s.lastError}</Notice>}
            <div className="flex justify-end">
              <button
                type="button"
                className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text"
                onClick={() => void configure(def.code, enabled, interval, true)}
              >
                <RotateCcw size={12} /> Re-sync from the beginning
              </button>
            </div>
          </div>
        );
      })}
      {manifest.webhookTopics.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-border p-3">
          <div className="text-sm font-medium">Real-time updates (webhooks)</div>
          <div className="text-xs text-text-muted">
            In {manifest.vendor}, add a webhook for {manifest.webhookTopics.join(', ')} pointing to this URL, then save its signing secret under Settings. The URL must be reachable from the internet.
          </div>
          <CopyField value={`${window.location.origin}${connection.webhookUrl}`} label="webhook URL" />
        </div>
      )}
    </div>
  );
}

function ActivityTab({ connection, companyId, onNotice }: { connection: LibraryConnection; companyId: string; onNotice: NoticeFn }) {
  const refresh = useRefreshLibrary(companyId);
  const [filter, setFilter] = useState(() => ((connection.itemCounts.DeadLetter ?? 0) > 0 ? 'DeadLetter' : ''));
  const items = useSyncItems(connection.id, companyId, filter);
  const [retrying, setRetrying] = useState<string | 'all' | null>(null);

  async function retry(rows: SyncItem[]) {
    setRetrying(rows.length === 1 ? rows[0].id : 'all');
    let ok = 0;
    for (const r of rows) {
      try {
        if ((await libraryApi.retry(companyId, r.id)).status === 'Succeeded') ok++;
      } catch {
        /* counted as not recovered */
      }
    }
    setRetrying(null);
    onNotice({
      tone: ok === rows.length ? 'success' : ok > 0 ? 'warning' : 'danger',
      text: ok === rows.length ? `${ok} record${ok === 1 ? '' : 's'} recovered.` : `${ok} of ${rows.length} recovered — the rest still fail; check the error shown on each.`,
    });
    await refresh();
  }

  const reviewRows = (items.data?.data ?? []).filter((r) => r.status === 'DeadLetter' || r.status === 'Failed');

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((f) => {
          const count = f.key ? connection.itemCounts[f.key] ?? 0 : undefined;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={clsx(
                'rounded-full px-3 py-1 text-xs font-medium',
                filter === f.id ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-text hover:bg-border/40',
              )}
            >
              {f.label}{count !== undefined ? ` · ${count}` : ''}
            </button>
          );
        })}
        {reviewRows.length > 1 && (
          <Button type="button" variant="secondary" className="ml-auto" disabled={retrying !== null} onClick={() => void retry(reviewRows)}>
            <RefreshCw size={14} className={clsx('mr-1', retrying === 'all' && 'animate-spin')} /> Retry all {reviewRows.length}
          </Button>
        )}
      </div>
      {filter === 'DeadLetter' && reviewRows.length > 0 && (
        <Notice tone="info">
          These records failed 3 times and are paused. Fix the cause (shown in each row), then retry — nothing is lost.
        </Notice>
      )}
      <DataTable<SyncItem>
        columns={[
          {
            header: 'Record',
            render: (r) => (
              <div className="min-w-40">
                <div className="font-medium">{r.externalId}</div>
                {r.summary && r.summary !== r.externalId && <div className="text-xs text-text-muted">{r.summary.replace(`${r.externalId} · `, '')}</div>}
              </div>
            ),
          },
          {
            header: 'Status',
            render: (r) => {
              const v = statusView[r.status] ?? { label: r.status, tone: 'muted' as const };
              return <TonePill tone={v.tone}>{v.label}</TonePill>;
            },
          },
          { header: 'Problem', render: (r) => (r.error ? <span className="block max-w-64 text-xs text-danger">{r.error}</span> : '') },
          { header: 'When', render: (r) => <span title={new Date(r.lastAttemptAt).toLocaleString()}>{relativeTime(r.lastAttemptAt)}</span> },
          {
            header: '',
            render: (r) =>
              r.status === 'Failed' || r.status === 'DeadLetter' ? (
                <Button type="button" variant="secondary" disabled={retrying !== null} onClick={() => void retry([r])}>
                  {retrying === r.id ? <Loader2 size={14} className="animate-spin" /> : 'Retry'}
                </Button>
              ) : null,
          },
        ]}
        rows={items.data?.data}
        isLoading={items.isLoading}
        isError={items.isError}
        emptyMessage={filter ? 'Nothing here — all good.' : 'No records yet. Run a sync from the Overview tab.'}
        rowKey={(r) => r.id}
        enableSearch
        enableExport
        enablePagination
        exportTitle={`${connection.label} sync activity`}
      />
    </div>
  );
}

function SettingsTab({ connection, manifest, companyId, onNotice, onDisconnected }: {
  connection: LibraryConnection; manifest: ConnectorManifest; companyId: string; onNotice: NoticeFn; onDisconnected: () => void;
}) {
  const refresh = useRefreshLibrary(companyId);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(connection.settings.filter((s) => !s.isSecret && s.value).map((s) => [s.name, s.value as string])),
  );
  const [busy, setBusy] = useState<'save' | 'test' | 'disconnect' | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function saveAndTest() {
    setBusy('save');
    onNotice(null);
    try {
      const saved = connection.settings.filter((s) => s.isSet).map((s) => s.name);
      await libraryApi.saveSettings(companyId, connection.id, settingsBody(manifest.config, values, saved));
      setValues((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !manifest.config.find((f) => f.name === k)?.isSecret)));
      setBusy('test');
      const r = await libraryApi.test(companyId, connection.id);
      onNotice({ tone: r.succeeded ? 'success' : 'danger', text: r.succeeded ? `Saved and verified — ${r.message}` : `Saved, but the check failed: ${r.message}` });
    } catch (e) {
      onNotice({ tone: 'danger', text: errorText(e) });
    } finally {
      setBusy(null);
      await refresh();
    }
  }

  async function disconnect() {
    setBusy('disconnect');
    try {
      await libraryApi.disconnect(companyId, connection.id);
      await refresh();
      onDisconnected();
    } catch (e) {
      onNotice({ tone: 'danger', text: errorText(e) });
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void saveAndTest();
        }}
      >
        <ConfigForm fields={manifest.config} values={values} saved={connection.settings} onChange={(n, v) => setValues((s) => ({ ...s, [n]: v }))} />
        <TrustNote />
        <div className="flex justify-end">
          <Button type="submit" disabled={busy !== null}>
            {busy === 'save' ? 'Saving…' : busy === 'test' ? 'Verifying…' : 'Save & verify'}
          </Button>
        </div>
      </form>

      <div className="rounded-lg border border-danger/40 p-3">
        <div className="text-sm font-medium">Disconnect</div>
        <p className="text-xs text-text-muted">
          Stops all syncing and webhooks for this connection. Records already synced into FusionOS stay.
        </p>
        {confirming ? (
          <div className="mt-2 flex items-center gap-2">
            <span className="mr-auto text-sm">Disconnect “{connection.label}”?</span>
            <Button type="button" variant="secondary" onClick={() => setConfirming(false)}>Keep it</Button>
            <Button type="button" variant="danger" disabled={busy !== null} onClick={() => void disconnect()}>
              {busy === 'disconnect' ? 'Disconnecting…' : 'Yes, disconnect'}
            </Button>
          </div>
        ) : (
          <Button type="button" variant="secondary" className="mt-2 text-danger" onClick={() => setConfirming(true)}>
            <Unplug size={14} className="mr-1" /> Disconnect…
          </Button>
        )}
      </div>
    </div>
  );
}
