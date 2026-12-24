/**
 * Connector library — types and pure view-model helpers (no React), so the
 * UX rules (health, ordering, wording) are unit-tested in one place.
 */

export interface ConfigField { name: string; label: string; isSecret: boolean; required: boolean; help: string | null; placeholder: string | null }
export interface StreamDef { code: string; label: string; defaultIntervalMinutes: number; description: string; outbound?: boolean }
export interface ConnectorManifest {
  code: string; name: string; category: string; vendor: string; description: string; auth: string; access: string;
  maturity: 'Planned' | 'Beta' | 'GA'; wave: number; capabilities: string[]; config: ConfigField[]; streams: StreamDef[];
  webhookTopics: string[]; requestsPerSecond: number; docsUrl: string | null;
}
export interface SettingStatus { name: string; isSet: boolean; isSecret: boolean; value: string | null }
export interface StreamState {
  stream: string; enabled: boolean; intervalMinutes: number; cursor: string | null; lastRunAt: string | null; nextRunAt: string | null;
  lastStatus: string; consecutiveFailures: number; lastError: string | null; lastRecordCount: number;
}
export interface LibraryConnection {
  id: string; label: string; connectorCode: string; status: string; connectedAt: string;
  settings: SettingStatus[]; streams: StreamState[]; itemCounts: Record<string, number>; webhookUrl: string;
}
export interface Library { connectors: ConnectorManifest[]; connections: LibraryConnection[] }
export interface SyncItem { id: string; stream: string; externalId: string; status: string; attempts: number; error: string | null; summary: string | null; lastAttemptAt: string }
export interface RunResult { stream: string; ok: boolean; read: number; processed: number; duplicates: number; failed: number; deadLettered: number; retriedOk: number; error: string | null }
export interface TestResult { succeeded: boolean; message: string }

/** What Indian manufacturers and D2C sellers connect first — shown as the "Popular" shelf. */
export const POPULAR_CODES = ['shopify', 'amazon-sp-api', 'flipkart', 'shiprocket', 'razorpay', 'gsp-einvoice', 'tally', 'whatsapp-cloud'];

export const isRunnable = (m: ConnectorManifest) => m.maturity !== 'Planned';

const CAPABILITY_LABELS: Record<string, string> = {
  OrdersIn: 'Orders', OrderStatusOut: 'Order status', StockOut: 'Stock', CatalogOut: 'Catalogue', PricesOut: 'Prices',
  Fulfilment: 'Shipping', SettlementsIn: 'Settlements', PaymentsIn: 'Payments', BankFeed: 'Bank feed', EInvoice: 'E-invoice',
  EWayBill: 'E-way bill', GstReturns: 'GST returns', GstinLookup: 'GSTIN lookup', VouchersOut: 'Accounting', MasterData: 'Master data',
  LeadsIn: 'Leads', Messaging: 'Messages', Files: 'Files', Webhooks: 'Real-time',
};

/** Benefit-led tags ("Orders", "Stock") instead of technical capability names; TestConnection is implied. */
export function capabilityTags(m: ConnectorManifest, max = 4): string[] {
  return m.capabilities.filter((c) => c !== 'TestConnection').map((c) => CAPABILITY_LABELS[c] ?? c).slice(0, max);
}

export function filterCatalogue(connectors: ConnectorManifest[], category: string, search: string, availableOnly = false): ConnectorManifest[] {
  const q = search.trim().toLowerCase();
  return connectors
    .filter((c) => category === 'All' || c.category === category)
    .filter((c) => !availableOnly || isRunnable(c))
    .filter((c) => !q || `${c.name} ${c.vendor} ${c.description} ${c.code} ${c.category} ${capabilityTags(c, 99).join(' ')}`.toLowerCase().includes(q))
    .sort((a, b) => Number(!isRunnable(a)) - Number(!isRunnable(b)) || a.wave - b.wave || a.name.localeCompare(b.name));
}

export function popular(connectors: ConnectorManifest[]): ConnectorManifest[] {
  return POPULAR_CODES.map((code) => connectors.find((c) => c.code === code)).filter((c): c is ConnectorManifest => Boolean(c));
}

export function categoryCounts(connectors: ConnectorManifest[]): { name: string; count: number }[] {
  const map = new Map<string, number>();
  for (const c of connectors) map.set(c.category, (map.get(c.category) ?? 0) + 1);
  return [{ name: 'All', count: connectors.length }, ...[...map.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }))];
}

export type HealthTone = 'success' | 'warning' | 'danger' | 'muted';
export interface Health {
  tone: HealthTone;
  label: string;
  /** One plain-language sentence: what is going on. */
  detail: string;
  /** The single next best action, if any. */
  action?: { label: string; tab: 'overview' | 'settings' | 'activity' };
}

/**
 * Plain-language health with one next action. Order matters: a broken
 * credential blocks everything, so it outranks failed records, which outrank
 * a merely idle connection.
 */
export function connectionHealth(c: LibraryConnection, m: ConnectorManifest | undefined): Health {
  const missing = (m?.config ?? []).filter((f) => f.required && !c.settings.find((s) => s.name === f.name)?.isSet);
  if (missing.length > 0) {
    return { tone: 'warning', label: 'Setup incomplete', detail: `Add ${missing.map((f) => f.label.toLowerCase()).join(', ')} to start syncing.`, action: { label: 'Finish setup', tab: 'settings' } };
  }
  if (c.status === 'Error') {
    return { tone: 'danger', label: 'Reconnect needed', detail: 'The provider rejected the saved credentials.', action: { label: 'Update credentials', tab: 'settings' } };
  }
  const failing = c.streams.find((s) => s.consecutiveFailures > 0 && s.lastStatus === 'Failed');
  if (failing) {
    return { tone: 'danger', label: 'Sync failing', detail: failing.lastError ?? 'The last sync did not complete.', action: { label: 'See details', tab: 'overview' } };
  }
  const attention = (c.itemCounts.DeadLetter ?? 0) + (c.itemCounts.Failed ?? 0);
  if (attention > 0) {
    return { tone: 'warning', label: 'Needs review', detail: `${attention} record${attention === 1 ? '' : 's'} could not be processed.`, action: { label: `Review ${attention}`, tab: 'activity' } };
  }
  const synced = c.streams.some((s) => s.lastRunAt);
  const auto = c.streams.some((s) => s.enabled);
  if (!synced) return { tone: 'muted', label: 'Ready', detail: 'Connected — run your first sync.', action: { label: 'Run first sync', tab: 'overview' } };
  if (!auto) return { tone: 'muted', label: 'Manual sync', detail: 'Auto-sync is off; data updates only when you run it.', action: { label: 'Turn on auto-sync', tab: 'overview' } };
  return { tone: 'success', label: 'Healthy', detail: 'Syncing automatically.' };
}

export function lastSync(c: LibraryConnection): string | null {
  return c.streams.map((s) => s.lastRunAt).filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
}

export function totalSynced(c: LibraryConnection): number {
  return (c.itemCounts.Succeeded ?? 0) + (c.itemCounts.Duplicate ?? 0);
}

/** "just now", "5 min ago", "in 3 h", "2 days ago" — humans read relative time faster than timestamps. */
export function relativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return 'never';
  const diff = new Date(iso).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const future = diff > 0;
  const fmt = (n: number, unit: string) => (future ? `in ${n} ${unit}` : `${n} ${unit} ago`);
  if (abs < 45_000) return future ? 'in a moment' : 'just now';
  if (abs < 3_600_000) return fmt(Math.round(abs / 60_000), 'min');
  if (abs < 86_400_000) return fmt(Math.round(abs / 3_600_000), 'h');
  const days = Math.round(abs / 86_400_000);
  return fmt(days, days === 1 ? 'day' : 'days');
}

export function intervalLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${minutes / 60} h`;
  return `${minutes / 1440} day`;
}

/** Required fields filled? Secrets already saved count as filled. */
export function missingRequired(fields: ConfigField[], values: Record<string, string>, saved: SettingStatus[] = []): ConfigField[] {
  return fields.filter((f) => f.required && !(values[f.name]?.trim()) && !saved.find((s) => s.name === f.name)?.isSet);
}

/** Two-letter monogram and a stable hue per connector, so cards are recognisable without brand logos. */
export function monogram(name: string): string {
  const words = name.replace(/\(.*?\)/g, '').trim().split(/[\s-]+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? '?').slice(0, 2)).toUpperCase();
}

export function hue(code: string): number {
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/** Workaround while a connector is still planned — keeps the user moving instead of hitting a dead end. */
export function plannedAlternative(m: ConnectorManifest): { label: string; to: string } | null {
  switch (m.category) {
    case 'Marketplace':
    case 'Ecommerce':
      return { label: 'Import order reports instead', to: '/sales/channel-orders' };
    case 'Accounting':
    case 'Erp':
      return { label: 'Migrate data from files', to: '/integration_hub/migration' };
    case 'Compliance':
      return { label: 'Prepare GSTR-1 files', to: '/finance/gstr1' };
    default:
      return null;
  }
}

const CATEGORY_LABELS: Record<string, string> = { Crm: 'CRM', Erp: 'ERP', Hr: 'HR & payroll', Ecommerce: 'E-commerce', Email: 'Email', Device: 'Devices' };
export const categoryLabel = (c: string) => CATEGORY_LABELS[c] ?? c;
