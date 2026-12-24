import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Boxes, Clock, Plus, Search, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import clsx from 'clsx';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { errorText, useLibrary } from '../library/api';
import { ConnectWizard } from '../library/ConnectWizard';
import { ConnectionDetail, type DetailTab } from '../library/ConnectionDetail';
import { ConnectorLogo, Notice, TonePill } from '../library/LibraryUi';
import {
  capabilityTags, categoryCounts, categoryLabel, connectionHealth, filterCatalogue, isRunnable, lastSync, plannedAlternative, popular,
  relativeTime, totalSynced, type ConnectorManifest, type LibraryConnection,
} from '../library/libraryModel';

export { filterCatalogue } from '../library/libraryModel';

/**
 * Connector library — "App store" for FusionOS integrations.
 *
 * UX principles applied:
 *  - Status first: connected apps sit on top as health cards in plain words with
 *    one next action each, so problems are seen and fixed in one click.
 *  - Low-risk start: first-time users can try the Sandbox with sample data before
 *    trusting real credentials.
 *  - Choice made easy: a short "Popular for Indian businesses" shelf before the full
 *    catalogue, search across names and benefits, category chips with counts.
 *  - Honest roadmap: planned connectors say when they are coming and offer the
 *    workaround that exists today (file import), never a dead end.
 *  - Trust: encryption and "disconnect any time" are stated where credentials are asked.
 */
export function ConnectorLibraryPanel() {
  const { companyId } = useActiveCompany();
  const library = useLibrary(companyId);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [wizard, setWizard] = useState<ConnectorManifest | null>(null);
  const [detail, setDetail] = useState<{ id: string; tab: DetailTab } | null>(null);

  const connectors = useMemo(() => library.data?.connectors ?? [], [library.data]);
  const connections = useMemo(() => library.data?.connections ?? [], [library.data]);
  const byCode = useMemo(() => new Map(connectors.map((c) => [c.code, c])), [connectors]);
  const visible = useMemo(() => filterCatalogue(connectors, category, search, availableOnly), [connectors, category, search, availableOnly]);
  const shelf = useMemo(() => popular(connectors), [connectors]);
  const chips = useMemo(() => categoryCounts(connectors), [connectors]);
  const needsAttention = connections.filter((c) => ['warning', 'danger'].includes(connectionHealth(c, byCode.get(c.connectorCode)).tone));
  const detailConnection = detail ? connections.find((c) => c.id === detail.id) : undefined;
  const detailManifest = detailConnection ? byCode.get(detailConnection.connectorCode) : undefined;
  const browsing = search.trim() !== '' || category !== 'All' || availableOnly;
  const sandbox = byCode.get('fusionos-sandbox');

  if (library.isError) {
    return <Notice tone="danger">Could not load the connector library: {errorText(library.error)}</Notice>;
  }
  if (library.isLoading || !companyId) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        <Skeleton className="h-28 w-full" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-40 w-full" />)}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {connections.length === 0 ? (
        <Card className="overflow-hidden p-0">
          <div className="grid gap-6 p-6 md:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-3">
              <span className="inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                <Sparkles size={12} /> Connector library
              </span>
              <h2 className="text-xl font-semibold">Connect the apps you already use</h2>
              <p className="text-sm text-text-muted">
                Orders, stock, payments and GST flow into FusionOS automatically — no more copy-pasting between portals and spreadsheets.
              </p>
              <ul className="flex flex-col gap-1.5 text-sm">
                <li className="flex items-center gap-2"><Zap size={14} className="text-primary" /> Set up in about 2 minutes, no code</li>
                <li className="flex items-center gap-2"><ShieldCheck size={14} className="text-primary" /> Credentials encrypted, disconnect any time</li>
                <li className="flex items-center gap-2"><Clock size={14} className="text-primary" /> Syncs on a schedule you choose, retries failures for you</li>
              </ul>
              <div className="mt-1 flex flex-wrap gap-2">
                {sandbox && (
                  <Button type="button" onClick={() => setWizard(sandbox)}>
                    Try it with sample data <ArrowRight size={14} className="ml-1" />
                  </Button>
                )}
                <Button type="button" variant="secondary" onClick={() => document.getElementById('connector-catalogue')?.scrollIntoView({ behavior: 'smooth' })}>
                  Browse {connectors.length} apps
                </Button>
              </div>
            </div>
            <div className="hidden grid-cols-4 content-center gap-3 md:grid" aria-hidden="true">
              {shelf.slice(0, 8).map((m) => <ConnectorLogo key={m.code} code={m.code} name={m.name} size={52} />)}
            </div>
          </div>
        </Card>
      ) : (
        <section aria-labelledby="your-integrations" className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <h2 id="your-integrations" className="mr-auto text-base font-semibold">
              Your integrations <span className="font-normal text-text-muted">· {connections.length}</span>
            </h2>
          </div>
          {needsAttention.length > 0 && (
            <Notice tone="warning">
              {needsAttention.length === 1
                ? `${needsAttention[0].label} needs your attention.`
                : `${needsAttention.length} integrations need your attention.`}
            </Notice>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {connections.map((c) => (
              <ConnectionCard key={c.id} connection={c} manifest={byCode.get(c.connectorCode)} onOpen={(tab) => setDetail({ id: c.id, tab })} />
            ))}
          </div>
        </section>
      )}

      <section id="connector-catalogue" aria-labelledby="catalogue-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="catalogue-heading" className="mr-auto text-base font-semibold">
            {connections.length ? 'Add another app' : 'All apps'}
            <span className="font-normal text-text-muted"> · {connectors.filter(isRunnable).length} available now, {connectors.filter((c) => !isRunnable(c)).length} coming soon</span>
          </h2>
          <label className="flex items-center gap-2 text-sm text-text-muted">
            <input type="checkbox" checked={availableOnly} onChange={(e) => setAvailableOnly(e.target.checked)} />
            Available now only
          </label>
          <div className="relative w-full sm:w-auto">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search apps"
              className="w-full rounded-md sm:w-64 border border-border bg-surface py-1.5 pl-8 pr-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
              placeholder="Search apps, e.g. Amazon, GST, courier"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by category">
          {chips.map((c) => (
            <button
              key={c.name}
              type="button"
              aria-pressed={c.name === category}
              onClick={() => setCategory(c.name)}
              className={clsx(
                'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                c.name === category ? 'bg-primary text-primary-foreground' : 'bg-surface-muted text-text hover:bg-border/40',
              )}
            >
              {categoryLabel(c.name)} <span className="opacity-70">{c.count}</span>
            </button>
          ))}
        </div>

        {!browsing && shelf.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Popular with Indian sellers & manufacturers</h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {shelf.map((m) => (
                <CatalogueCard key={m.code} manifest={m} compact connectedCount={connections.filter((c) => c.connectorCode === m.code).length} onConnect={() => setWizard(m)} />
              ))}
            </div>
            <h3 className="mt-3 text-xs font-semibold uppercase tracking-wide text-text-muted">All apps</h3>
          </div>
        )}

        {visible.length === 0 ? (
          <Card className="flex flex-col items-center gap-2 p-8 text-center">
            <Boxes size={28} className="text-text-muted" />
            <div className="font-medium">No apps match “{search}”</div>
            <p className="text-sm text-text-muted">Try a broader word like “marketplace”, “courier” or “GST”, or clear the filters.</p>
            <Button type="button" variant="secondary" onClick={() => { setSearch(''); setCategory('All'); setAvailableOnly(false); }}>Clear filters</Button>
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {visible.map((m) => (
              <CatalogueCard key={m.code} manifest={m} connectedCount={connections.filter((c) => c.connectorCode === m.code).length} onConnect={() => setWizard(m)} />
            ))}
          </div>
        )}
      </section>

      {wizard && (
        <ConnectWizard
          manifest={wizard}
          companyId={companyId}
          onClose={() => setWizard(null)}
          onOpenConnection={(id, tab) => {
            setWizard(null);
            setDetail({ id, tab: tab ?? 'overview' });
          }}
        />
      )}
      {detail && detailConnection && detailManifest && (
        <ConnectionDetail
          key={`${detail.id}-${detail.tab}`}
          connection={detailConnection}
          manifest={detailManifest}
          companyId={companyId}
          initialTab={detail.tab}
          onClose={() => setDetail(null)}
        />
      )}
    </div>
  );
}

function ConnectionCard({ connection, manifest, onOpen }: { connection: LibraryConnection; manifest?: ConnectorManifest; onOpen: (tab: DetailTab) => void }) {
  const health = connectionHealth(connection, manifest);
  const synced = totalSynced(connection);
  return (
    <Card
      className={clsx(
        'flex flex-col gap-3 p-4 transition-shadow hover:shadow-md',
        health.tone === 'danger' && 'border-danger/50',
        health.tone === 'warning' && 'border-warning/50',
      )}
    >
      <button type="button" className="flex items-start gap-3 text-left" onClick={() => onOpen('overview')} aria-label={`Open ${connection.label}`}>
        <ConnectorLogo code={connection.connectorCode} name={manifest?.name ?? connection.label} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{connection.label}</div>
          {manifest && manifest.name !== connection.label && <div className="truncate text-xs text-text-muted">{manifest.name}</div>}
        </div>
        <TonePill tone={health.tone}>{health.label}</TonePill>
      </button>
      <p className="flex items-start gap-1.5 text-sm text-text-muted">
        {(health.tone === 'danger' || health.tone === 'warning') && <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" />}
        {health.detail}
      </p>
      <div className="mt-auto flex items-center gap-2 text-xs text-text-muted">
        <span className="mr-auto">
          Last sync {relativeTime(lastSync(connection))}{synced ? ` · ${synced.toLocaleString('en-IN')} records` : ''}
        </span>
        {health.action ? (
          <Button type="button" variant={health.tone === 'muted' ? 'secondary' : 'primary'} className="px-2.5 py-1 text-xs" onClick={() => onOpen(health.action!.tab)}>
            {health.action.label}
          </Button>
        ) : (
          <Button type="button" variant="secondary" className="px-2.5 py-1 text-xs" onClick={() => onOpen('overview')}>Manage</Button>
        )}
      </div>
    </Card>
  );
}

function CatalogueCard({ manifest, connectedCount, onConnect, compact }: { manifest: ConnectorManifest; connectedCount: number; onConnect: () => void; compact?: boolean }) {
  const runnable = isRunnable(manifest);
  const alt = runnable ? null : plannedAlternative(manifest);
  const tags = capabilityTags(manifest, compact ? 3 : 4);
  return (
    <div
      className={clsx('flex flex-col gap-2 rounded-xl border bg-surface p-4 transition-shadow', runnable ? 'border-border hover:shadow-md' : 'border-dashed border-border')}
      data-testid={`connector-${manifest.code}`}
    >
      <div className="flex items-start gap-3">
        <ConnectorLogo code={manifest.code} name={manifest.name} size={compact ? 36 : 40} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold" title={manifest.name}>{manifest.name}</div>
          <div className="text-xs text-text-muted">{categoryLabel(manifest.category)}</div>
        </div>
        {runnable ? (
          <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] font-medium text-success">{manifest.maturity === 'Beta' ? 'Available · Beta' : 'Available'}</span>
        ) : (
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[11px] font-medium text-text-muted">Coming soon</span>
        )}
      </div>
      {!compact && <p className="line-clamp-2 text-xs text-text-muted">{manifest.description}</p>}
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.map((t) => <span key={t} className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-text-muted">{t}</span>)}
        </div>
      )}
      <div className="mt-auto flex items-center gap-2 pt-1">
        {runnable ? (
          <>
            <Button type="button" className="px-3 py-1.5 text-xs" onClick={onConnect}>
              {connectedCount > 0 ? <><Plus size={13} className="mr-1" /> Add another</> : 'Connect'}
            </Button>
            {connectedCount > 0 && <span className="text-xs text-success">● {connectedCount} connected</span>}
          </>
        ) : (
          <>
            <span className="text-xs text-text-muted">Planned for wave {manifest.wave}</span>
            {alt && (
              <Link to={alt.to} className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline">
                {alt.label} <ArrowRight size={12} />
              </Link>
            )}
          </>
        )}
      </div>
    </div>
  );
}
