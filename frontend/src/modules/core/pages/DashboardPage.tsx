import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ShoppingBag, ShoppingCart, AlertTriangle, DollarSign, CreditCard, Plus, ArrowRight, Bell, PackageX, Clock, CheckCircle2, ChevronRight, CalendarRange, X, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../../shared/api/client';
import { Card } from '../../../shared/ui/Card';
import { DataTable } from '../../../shared/ui/DataTable';
import { StatsCard } from '../../../shared/ui/StatsCard';
import { Button } from '../../../shared/ui/Button';
import { StatusBadge } from '../../../shared/ui/StatusBadge';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { formatCurrencyAmount, formatCurrencyCompact } from '../../../shared/currency/currencyStore';
import { Skeleton } from '../../../shared/ui/Skeleton';
import { InstallAppCard } from '../../../shared/pwa/InstallAppCard';
import { useEntityNames } from '../../../shared/api/useEntityNames';
import { useBrandStore } from '../../../shared/brand/brandStore';
import { useAuthStore } from '../../../shared/auth/authStore';
import { Tag } from 'lucide-react';
import type { PagedResult } from '../../../shared/api/types';

interface ArAgingLineDto {
  customerId: string;
  invoiceId: string;
  balance: number;
  chargeDate: string;
  daysOutstanding: number;
  bucket: string;
}
interface ArAgingReportDto {
  lines: ArAgingLineDto[];
  bucket0To30Total: number;
  bucket31To60Total: number;
  bucket61To90Total: number;
  bucket90PlusTotal: number;
  grandTotal: number;
}

interface ApAgingLineDto {
  supplierId: string;
  balance: number;
  oldestChargeDate: string;
  daysOutstanding: number;
  bucket: string;
}
interface ApAgingReportDto {
  lines: ApAgingLineDto[];
  bucket0To30Total: number;
  bucket31To60Total: number;
  bucket61To90Total: number;
  bucket90PlusTotal: number;
  grandTotal: number;
}

interface StockValuationLineDto {
  productId: string;
  sku: string;
  name: string;
  onHandQuantity: number;
  lastUnitCost: number | null;
  extendedValue: number;
}
interface StockValuationReportDto {
  lines: StockValuationLineDto[];
  grandTotalValue: number;
}

interface PoStatusSummaryLineDto {
  status: string;
  count: number;
}
interface PoStatusSummaryReportDto {
  lines: PoStatusSummaryLineDto[];
  totalCount: number;
}

interface SupplierScorecardLineDto {
  supplierId: string;
  orderCount: number;
  totalOrderValue: number;
  averageOrderValue: number;
  fullyReceivedCount: number;
  fullyReceivedRate: number;
}

interface SalesOrderSummaryDto {
  id: string;
}

const LOW_STOCK_THRESHOLD = 10;

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function firstName(fullName: string | undefined, email: string | undefined): string {
  const fromName = fullName?.trim().split(/\s+/)[0];
  if (fromName) return fromName;
  const local = (email ?? '').split('@')[0].split(/[._-]/)[0];
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : '';
}

type AttentionTone = 'danger' | 'warning' | 'info';
interface AttentionItem {
  key: string;
  tone: AttentionTone;
  icon: React.ReactNode;
  title: string;
  detail: string;
  to: string;
}

const attentionToneClasses: Record<AttentionTone, string> = {
  danger: 'bg-danger/10 text-danger',
  warning: 'bg-warning/15 text-warning',
  info: 'bg-primary/10 text-primary',
};

interface Bucket { label: string; value: number; tone: string }

/** Stacked bar + legend for ageing buckets. Zero buckets stay neutral instead of alarming red. */
function AgingBuckets({ buckets, loading }: { buckets: Bucket[]; loading: boolean }) {
  const total = buckets.reduce((a, b) => a + b.value, 0);
  if (loading) return <Skeleton className="h-16 w-full" />;
  return (
    <div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-surface-muted" role="img" aria-label="Share of balance by age">
        {total > 0 &&
          buckets.map((b) =>
            b.value > 0 ? <div key={b.label} className={`${b.tone} h-full transition-[width] duration-700`} style={{ width: `${(b.value / total) * 100}%` }} /> : null,
          )}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {buckets.map((b) => (
          <div key={b.label} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-xs text-text-muted">
              <span className={`h-2 w-2 shrink-0 rounded-full ${b.value > 0 ? b.tone : 'bg-border'}`} aria-hidden="true" />
              {b.label}
            </dt>
            <dd className={`tabular mt-0.5 truncate text-sm font-semibold ${b.value > 0 ? 'text-text' : 'text-text-muted'}`} title={formatCurrencyAmount(b.value)}>
              {formatCurrencyCompact(b.value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SectionHeader({ title, stamp, action }: { title: string; stamp?: Date; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="flex items-baseline gap-2 text-base font-semibold text-text">
        {title}
        {stamp !== undefined && <AsOfStamp date={stamp} />}
      </h2>
      {action}
    </div>
  );
}

/** Formats a client-side "as of" freshness timestamp captured at query-success time (Phase 2.3). */
function formatAsOf(date: Date | undefined): string {
  if (!date) return '…';
  return `as of ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** Small inline freshness stamp shown next to a widget header. */
function AsOfStamp({ date }: { date: Date | undefined }) {
  return <span className="text-xs font-normal text-text-muted">{formatAsOf(date)}</span>;
}

export function DashboardPage() {
  const { companyId } = useActiveCompany();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const navigate = useNavigate();
  const can = useAuthStore((s) => s.hasPermission);
  const session = useAuthStore((s) => s.session);
  // Each widget loads and shows only for roles that may see its data (the API
  // enforces the same codes; this keeps other roles from seeing empty or 0 figures).
  const canSalesOrders = can('sales.sales-order.read');
  const canPurchaseOrders = can('procurement.purchase-order.read');
  const canStock = can('inventory.stock.read');
  const canProducts = can('inventory.product.read');
  const canReceivables = can('finance.receivable.read');
  const canPayables = can('finance.payable.read');
  const canScorecard = can('procurement.supplier-scorecard.read');

  // Date-range filter (Phase 2.3) shared by the AR/AP aging widgets. Empty string = no filter (all-time), matching the backend's optional fromDate/toDate.
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Client-side "as of" freshness timestamps, captured whenever each widget's query last succeeded.
  const [arAgingFetchedAt, setArAgingFetchedAt] = useState<Date>();
  const [apAgingFetchedAt, setApAgingFetchedAt] = useState<Date>();
  const [stockValuationFetchedAt, setStockValuationFetchedAt] = useState<Date>();
  const [showDateFilter, setShowDateFilter] = useState(false);

  // Unread notifications apply to every signed-in user (same query the header badge uses).
  const unreadQuery = useQuery({
    queryKey: ['unread-notification-count', companyId],
    queryFn: () => apiClient.get<PagedResult<unknown>>(`/core/notifications?companyId=${companyId}&unreadOnly=true&page=1&pageSize=1`),
    enabled: Boolean(companyId),
  });

  const salesOrdersQuery = useQuery({
    queryKey: ['dashboard-sales-orders-count', companyId],
    queryFn: () => apiClient.get<PagedResult<SalesOrderSummaryDto>>(`/sales/sales-orders?companyId=${companyId}&page=1&pageSize=1`),
    enabled: Boolean(companyId) && canSalesOrders,
  });

  const poStatusQuery = useQuery({
    queryKey: ['dashboard-po-status', companyId],
    queryFn: () => apiClient.get<PoStatusSummaryReportDto>(`/procurement/reports/po-status-summary?companyId=${companyId}`),
    enabled: Boolean(companyId) && canPurchaseOrders,
  });

  const stockValuationQuery = useQuery({
    queryKey: ['dashboard-stock-valuation', companyId],
    queryFn: () =>
      apiClient.get<StockValuationReportDto>(`/inventory/reports/stock-valuation?companyId=${companyId}`).then((data) => {
        setStockValuationFetchedAt(new Date());
        return data;
      }),
    enabled: Boolean(companyId) && canStock,
  });

  const arAgingQuery = useQuery({
    queryKey: ['dashboard-ar-aging', companyId, fromDate, toDate],
    queryFn: () =>
      apiClient
        .get<ArAgingReportDto>(
          `/finance/reports/ar-aging?companyId=${companyId}${fromDate ? `&fromDate=${fromDate}` : ''}${toDate ? `&toDate=${toDate}` : ''}`,
        )
        .then((data) => {
          setArAgingFetchedAt(new Date());
          return data;
        }),
    enabled: Boolean(companyId) && canReceivables,
  });

  const supplierScorecardQuery = useQuery({
    queryKey: ['dashboard-supplier-scorecard', companyId],
    queryFn: () => apiClient.get<SupplierScorecardLineDto[]>(`/procurement/reports/supplier-scorecard?companyId=${companyId}`),
    enabled: Boolean(companyId) && canScorecard,
  });

  // Products with no stock record at all never appear in the valuation report,
  // so count them separately instead of reporting "all levels healthy".
  const productCountQuery = useQuery({
    queryKey: ['dashboard-product-count', companyId],
    queryFn: () => apiClient.get<PagedResult<unknown>>(`/inventory/products?companyId=${companyId}&page=1&pageSize=1`),
    enabled: Boolean(companyId) && canStock && canProducts,
  });

  const apAgingQuery = useQuery({
    queryKey: ['dashboard-ap-aging', companyId, fromDate, toDate],
    queryFn: () =>
      apiClient
        .get<ApAgingReportDto>(
          `/finance/reports/ap-aging?companyId=${companyId}${fromDate ? `&fromDate=${fromDate}` : ''}${toDate ? `&toDate=${toDate}` : ''}`,
        )
        .then((data) => {
          setApAgingFetchedAt(new Date());
          return data;
        }),
    enabled: Boolean(companyId) && canPayables,
  });

  // Customer and supplier names for the ageing and scorecard tables (only if the role may read them).
  const customerName = useEntityNames('/sales/customers', arAgingQuery.data?.lines.map((l) => l.customerId) ?? [], companyId, can('sales.customer.read'));
  const supplierName = useEntityNames(
    '/procurement/suppliers',
    [...(apAgingQuery.data?.lines.map((l) => l.supplierId) ?? []), ...(supplierScorecardQuery.data?.map((l) => l.supplierId) ?? [])],
    companyId,
    can('procurement.supplier.read'),
  );

  if (!companyId) {
    return <p className="text-sm text-text-muted">Set an active company to see your home page.</p>;
  }

  const pendingApprovals = poStatusQuery.data?.lines.find((l) => l.status === 'PendingApproval')?.count ?? 0;
  const valuationLines = stockValuationQuery.data?.lines ?? [];
  const lowStockLines = valuationLines.filter((l) => l.onHandQuantity < LOW_STOCK_THRESHOLD);
  const neverStockedCount = productCountQuery.data
    ? Math.max(0, productCountQuery.data.totalCount - valuationLines.length)
    : 0;
  const lowOrNoStock = lowStockLines.length + neverStockedCount;
  const showAging = canReceivables || canPayables;
  const hasAnyWidget = canSalesOrders || canPurchaseOrders || canStock || showAging || canScorecard;
  const unread = unreadQuery.data?.totalCount ?? 0;

  // "Needs your attention": built only from data this role is already allowed to load.
  const attention: AttentionItem[] = [];
  if (canPurchaseOrders && pendingApprovals > 0)
    attention.push({ key: 'po', tone: 'warning', icon: <ShoppingBag size={18} />, title: `${pendingApprovals} purchase order${pendingApprovals === 1 ? '' : 's'} waiting for approval`, detail: 'Review and approve or send back', to: '/core/approvals' });
  if (canReceivables && (arAgingQuery.data?.bucket90PlusTotal ?? 0) > 0)
    attention.push({ key: 'ar90', tone: 'danger', icon: <Clock size={18} />, title: `${formatCurrencyCompact(arAgingQuery.data!.bucket90PlusTotal)} owed for over 90 days`, detail: 'Follow up with these customers', to: '/finance' });
  if (canReceivables && (arAgingQuery.data?.bucket61To90Total ?? 0) > 0)
    attention.push({ key: 'ar60', tone: 'warning', icon: <Clock size={18} />, title: `${formatCurrencyCompact(arAgingQuery.data!.bucket61To90Total)} owed for 61–90 days`, detail: 'Send payment reminders', to: '/finance' });
  if (canPayables && (apAgingQuery.data?.bucket90PlusTotal ?? 0) > 0)
    attention.push({ key: 'ap90', tone: 'danger', icon: <CreditCard size={18} />, title: `${formatCurrencyCompact(apAgingQuery.data!.bucket90PlusTotal)} unpaid to suppliers for over 90 days`, detail: 'Plan supplier payments', to: '/finance' });
  if (canStock && lowStockLines.length > 0)
    attention.push({ key: 'low', tone: 'warning', icon: <AlertTriangle size={18} />, title: `${lowStockLines.length} item${lowStockLines.length === 1 ? '' : 's'} below ${LOW_STOCK_THRESHOLD} units`, detail: 'Reorder before you run out', to: '/inventory' });
  if (canStock && neverStockedCount > 0)
    attention.push({ key: 'nostock', tone: 'info', icon: <PackageX size={18} />, title: `${neverStockedCount} product${neverStockedCount === 1 ? ' has' : 's have'} no stock entered`, detail: 'Enter opening stock in Goods movement', to: '/inventory' });
  if (unread > 0)
    attention.push({ key: 'notif', tone: 'info', icon: <Bell size={18} />, title: `${unread} unread notification${unread === 1 ? '' : 's'}`, detail: 'Catch up on recent activity', to: '/core/notifications' });
  const attentionLoading = (canPurchaseOrders && poStatusQuery.isLoading) || (canStock && stockValuationQuery.isLoading) || (canReceivables && arAgingQuery.isLoading);

  const quickActions = [
    can('sales.sales-order.create') && { label: 'Sales order', icon: <ShoppingCart size={18} />, to: '/sales', tone: 'bg-primary/10 text-primary' },
    can('procurement.purchase-order.create') && { label: 'Purchase order', icon: <ShoppingBag size={18} />, to: '/procurement', tone: 'bg-purple/10 text-purple' },
    can('inventory.product.create') && { label: 'New product', icon: <Plus size={18} />, to: '/inventory', tone: 'bg-success/10 text-success' },
    canReceivables && { label: 'Receivables', icon: <DollarSign size={18} />, to: '/finance', tone: 'bg-warning/15 text-warning' },
  ].filter(Boolean) as Array<{ label: string; icon: React.ReactNode; to: string; tone: string }>;

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const name = firstName(session?.fullName, session?.email);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Greeting */}
      <section className="relative overflow-hidden rounded-sheet border border-border bg-surface p-5 shadow-card sm:p-6">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-gradient-to-br from-primary/25 to-accent/20 blur-3xl" />
        <div className="relative flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-sm text-text-muted">{today}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-text sm:text-3xl">
              {greeting()}{name ? `, ${name}` : ''} <span aria-hidden="true">👋</span>
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-text-muted">
              {session?.roleName && (
                <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">{session.roleName}</span>
              )}
              <span>
                {attentionLoading
                  ? 'Checking what needs your attention…'
                  : attention.length > 0
                    ? `${attention.length} thing${attention.length === 1 ? '' : 's'} need${attention.length === 1 ? 's' : ''} your attention today.`
                    : 'You are all caught up.'}
              </span>
            </p>
          </div>

          {quickActions.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
              {quickActions.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  onClick={() => navigate(a.to)}
                  className="press flex min-h-12 items-center gap-2.5 rounded-control border border-border bg-surface px-3 py-2 text-left text-sm font-medium text-text shadow-card transition-colors hover:border-primary/40 hover:bg-surface-muted"
                >
                  <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${a.tone}`} aria-hidden="true">{a.icon}</span>
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Sub-Brand Scope Indicator */}
      {activeBrandId !== 'ALL' && (
        <div className="flex items-center gap-2 rounded-control border border-purple/20 bg-purple/10 p-3 text-xs font-semibold text-purple">
          <Tag className="h-4 w-4 shrink-0" />
          <span>Showing brand <strong>{activeBrandId}</strong> only.</span>
        </div>
      )}

      {/* KPI Cards Grid */}
      {hasAnyWidget && (
        <section aria-label="Key figures" className="grid grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3 sm:gap-4">
          {canSalesOrders && <StatsCard
            title="Open sales orders"
            value={String(salesOrdersQuery.data?.totalCount ?? 0)}
            loading={salesOrdersQuery.isLoading}
            icon={<ShoppingCart size={18} />}
            onClick={() => navigate('/sales')}
          />}
          {canPurchaseOrders && <StatsCard
            title="POs to approve"
            value={String(pendingApprovals)}
            loading={poStatusQuery.isLoading}
            tone={pendingApprovals > 0 ? 'warning' : 'purple'}
            icon={<ShoppingBag size={18} />}
            onClick={() => navigate('/core/approvals')}
          />}
          {canStock && <StatsCard
            title="Low or no stock"
            value={String(lowOrNoStock)}
            loading={stockValuationQuery.isLoading}
            tone={lowOrNoStock > 0 ? 'danger' : 'success'}
            description={`${lowStockLines.length} low · ${neverStockedCount} not entered`}
            icon={<AlertTriangle size={18} />}
            onClick={() => navigate('/inventory')}
          />}
          {canReceivables && <StatsCard
            title="To collect (AR)"
            value={formatCurrencyCompact(arAgingQuery.data?.grandTotal ?? 0)}
            loading={arAgingQuery.isLoading}
            tone="success"
            description={`${arAgingQuery.data?.lines.length ?? 0} open invoices`}
            icon={<DollarSign size={18} />}
            onClick={() => navigate('/finance')}
          />}
          {canPayables && <StatsCard
            title="To pay (AP)"
            value={formatCurrencyCompact(apAgingQuery.data?.grandTotal ?? 0)}
            loading={apAgingQuery.isLoading}
            tone="info"
            description={`${apAgingQuery.data?.lines.length ?? 0} open payables`}
            icon={<CreditCard size={18} />}
            onClick={() => navigate('/finance')}
          />}
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Needs your attention */}
        <section aria-labelledby="attention-heading" className="lg:col-span-2">
          <SectionHeader title="Needs your attention" />
          <Card flush className="overflow-hidden">
            <h2 id="attention-heading" className="sr-only">Needs your attention</h2>
            {attentionLoading ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : attention.length === 0 ? (
              <div className="flex items-center gap-4 p-5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-success/10 text-success" aria-hidden="true">
                  <CheckCircle2 size={22} />
                </span>
                <div>
                  <p className="font-semibold text-text">All caught up</p>
                  <p className="text-sm text-text-muted">
                    {hasAnyWidget ? 'Nothing is overdue or running low right now.' : 'Use the menu to open the screens you work with.'}
                  </p>
                </div>
              </div>
            ) : (
              <ul className="divide-y divide-border-subtle">
                {attention.map((item, i) => (
                  <li key={item.key} className="animate-rise-in" style={{ animationDelay: `${i * 40}ms` }}>
                    <button
                      type="button"
                      onClick={() => navigate(item.to)}
                      className="group flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-muted"
                    >
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${attentionToneClasses[item.tone]}`} aria-hidden="true">
                        {item.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-text">{item.title}</span>
                        <span className="block text-xs text-text-muted">{item.detail}</span>
                      </span>
                      <ChevronRight size={18} className="shrink-0 text-text-muted transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </section>

        {/* Side column: install + PO status */}
        <aside className="space-y-6">
          <InstallAppCard />
          {canPurchaseOrders && (
            <section>
              <SectionHeader title="Purchase orders by status" />
              <Card>
                {poStatusQuery.isLoading ? (
                  <Skeleton rows={4} className="h-6 w-full" />
                ) : !poStatusQuery.data?.lines.length ? (
                  <p className="text-sm text-text-muted">No purchase orders yet.</p>
                ) : (
                  <ul className="space-y-3">
                    {poStatusQuery.data.lines.map((l) => (
                      <li key={l.status}>
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <StatusBadge status={l.status} />
                          <span className="tabular font-semibold text-text">{l.count}</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                          <div className="h-full rounded-full bg-primary/70 transition-[width] duration-700" style={{ width: `${(l.count / Math.max(1, poStatusQuery.data!.totalCount)) * 100}%` }} />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </section>
          )}
        </aside>
      </div>

      {/* Ageing */}
      {showAging && (
        <section aria-label="Receivables and payables ageing" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text">Money in and out</h2>
            <div className="flex flex-wrap items-center gap-2">
              {(fromDate || toDate) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
                  {fromDate || '…'} → {toDate || 'today'}
                  <button
                    type="button"
                    aria-label="Clear date range"
                    className="-mr-1 rounded-full p-0.5 hover:bg-primary/20"
                    onClick={() => {
                      setFromDate('');
                      setToDate('');
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              )}
              <Button type="button" variant="secondary" size="sm" aria-expanded={showDateFilter} onClick={() => setShowDateFilter((v) => !v)}>
                <CalendarRange size={14} /> Date range
              </Button>
            </div>
          </div>

          {showDateFilter && (
            <Card className="flex animate-rise-in flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="dashboard-from-date" className="text-xs font-medium text-text-muted">From date</label>
                <input
                  id="dashboard-from-date"
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9 rounded-control border border-border bg-surface px-2 text-sm text-text"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="dashboard-to-date" className="text-xs font-medium text-text-muted">To date</label>
                <input
                  id="dashboard-to-date"
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9 rounded-control border border-border bg-surface px-2 text-sm text-text"
                />
              </div>
              <p className="text-xs text-text-muted">Applies to receivables and payables ageing. Leave blank for all time.</p>
            </Card>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {canReceivables && (
              <div>
                <SectionHeader
                  title="Receivables ageing"
                  stamp={arAgingFetchedAt}
                  action={
                    <Button type="button" variant="ghost" size="sm" onClick={() => navigate('/finance')}>
                      View receivables <ArrowRight size={14} />
                    </Button>
                  }
                />
                <Card className="mb-4">
                  <p className="text-xs text-text-muted">Total to collect</p>
                  <div className="tabular mb-3 text-2xl font-bold text-text" title={formatCurrencyAmount(arAgingQuery.data?.grandTotal ?? 0)}>
                    {arAgingQuery.isLoading ? <Skeleton className="h-8 w-32" /> : formatCurrencyAmount(arAgingQuery.data?.grandTotal ?? 0)}
                  </div>
                  <AgingBuckets
                    loading={arAgingQuery.isLoading}
                    buckets={[
                      { label: '0–30 days', value: arAgingQuery.data?.bucket0To30Total ?? 0, tone: 'bg-success' },
                      { label: '31–60 days', value: arAgingQuery.data?.bucket31To60Total ?? 0, tone: 'bg-warning' },
                      { label: '61–90 days', value: arAgingQuery.data?.bucket61To90Total ?? 0, tone: 'bg-orange-500' },
                      { label: '90+ days', value: arAgingQuery.data?.bucket90PlusTotal ?? 0, tone: 'bg-danger' },
                    ]}
                  />
                </Card>
                <DataTable
                  columns={[
                    { header: 'Customer', accessorKey: 'customerId', render: (l: ArAgingLineDto) => <span className="font-medium">{customerName(l.customerId)}</span> },
                    { header: 'Invoice', accessorKey: 'invoiceId', render: (l: ArAgingLineDto) => <span className="font-mono text-xs text-text-muted" title={l.invoiceId}>{l.invoiceId.slice(0, 8)}…</span> },
                    { header: 'Days', accessorKey: 'daysOutstanding', render: (l: ArAgingLineDto) => String(l.daysOutstanding) },
                    { header: 'Bucket', render: (l: ArAgingLineDto) => <StatusBadge status={l.bucket} /> },
                    { header: 'Balance', accessorKey: 'balance', render: (l: ArAgingLineDto) => formatCurrencyAmount(l.balance) },
                  ]}
                  rows={arAgingQuery.data?.lines}
                  isLoading={arAgingQuery.isLoading}
                  emptyMessage="No outstanding invoice balances."
                  rowKey={(l) => l.invoiceId}
                  pageSizeDefault={5}
                />
              </div>
            )}

            {canPayables && (
              <div>
                <SectionHeader title="Payables ageing" stamp={apAgingFetchedAt} />
                <Card className="mb-4">
                  <p className="text-xs text-text-muted">Total to pay</p>
                  <div className="tabular mb-3 text-2xl font-bold text-text" title={formatCurrencyAmount(apAgingQuery.data?.grandTotal ?? 0)}>
                    {apAgingQuery.isLoading ? <Skeleton className="h-8 w-32" /> : formatCurrencyAmount(apAgingQuery.data?.grandTotal ?? 0)}
                  </div>
                  <AgingBuckets
                    loading={apAgingQuery.isLoading}
                    buckets={[
                      { label: '0–30 days', value: apAgingQuery.data?.bucket0To30Total ?? 0, tone: 'bg-info' },
                      { label: '31–60 days', value: apAgingQuery.data?.bucket31To60Total ?? 0, tone: 'bg-warning' },
                      { label: '61–90 days', value: apAgingQuery.data?.bucket61To90Total ?? 0, tone: 'bg-orange-500' },
                      { label: '90+ days', value: apAgingQuery.data?.bucket90PlusTotal ?? 0, tone: 'bg-danger' },
                    ]}
                  />
                </Card>
                <DataTable
                  columns={[
                    { header: 'Supplier', accessorKey: 'supplierId', render: (l: ApAgingLineDto) => <span className="font-medium">{supplierName(l.supplierId)}</span> },
                    { header: 'Days', accessorKey: 'daysOutstanding', render: (l: ApAgingLineDto) => String(l.daysOutstanding) },
                    { header: 'Bucket', render: (l: ApAgingLineDto) => <StatusBadge status={l.bucket} /> },
                    { header: 'Balance', accessorKey: 'balance', render: (l: ApAgingLineDto) => formatCurrencyAmount(l.balance) },
                  ]}
                  rows={apAgingQuery.data?.lines}
                  isLoading={apAgingQuery.isLoading}
                  emptyMessage="No outstanding supplier balances."
                  rowKey={(l) => l.supplierId}
                  pageSizeDefault={5}
                />
              </div>
            )}
          </div>
        </section>
      )}

      {(canStock || canScorecard) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {canStock && (
            <section>
              <SectionHeader
                title="Low stock"
                stamp={stockValuationFetchedAt}
                action={
                  <Button type="button" variant="ghost" size="sm" onClick={() => navigate('/inventory')}>
                    View products <ArrowRight size={14} />
                  </Button>
                }
              />
              <DataTable
                columns={[
                  { header: 'SKU', accessorKey: 'sku', render: (l: StockValuationLineDto) => <span className="font-mono font-medium">{l.sku}</span> },
                  { header: 'Name', accessorKey: 'name', render: (l: StockValuationLineDto) => l.name },
                  { header: 'On Hand', accessorKey: 'onHandQuantity', render: (l: StockValuationLineDto) => <span className="font-bold text-danger">{l.onHandQuantity.toLocaleString()}</span> },
                  { header: 'Ext. Value', accessorKey: 'extendedValue', render: (l: StockValuationLineDto) => formatCurrencyAmount(l.extendedValue) },
                ]}
                rows={lowStockLines}
                isLoading={stockValuationQuery.isLoading}
                emptyMessage={neverStockedCount > 0 ? `No item is below ${LOW_STOCK_THRESHOLD} units, but ${neverStockedCount} products have no stock entered yet.` : 'All product stock levels are healthy.'}
                rowKey={(l) => l.productId}
                pageSizeDefault={5}
              />
            </section>
          )}

          {canScorecard && (
            <section>
              <SectionHeader title="Supplier performance" />
              <DataTable
                columns={[
                  { header: 'Supplier', accessorKey: 'supplierId', render: (l: SupplierScorecardLineDto) => <span className="font-medium">{supplierName(l.supplierId)}</span> },
                  { header: 'Orders', accessorKey: 'orderCount', render: (l: SupplierScorecardLineDto) => String(l.orderCount) },
                  { header: 'Total Value', accessorKey: 'totalOrderValue', render: (l: SupplierScorecardLineDto) => formatCurrencyAmount(l.totalOrderValue) },
                  { header: 'Received %', accessorKey: 'fullyReceivedRate', render: (l: SupplierScorecardLineDto) => <span className="font-medium text-success">{l.fullyReceivedRate.toFixed(1)}%</span> },
                ]}
                rows={supplierScorecardQuery.data}
                isLoading={supplierScorecardQuery.isLoading}
                emptyMessage="No supplier metrics available."
                rowKey={(l) => l.supplierId}
                pageSizeDefault={5}
              />
            </section>
          )}
        </div>
      )}

      {!hasAnyWidget && (
        <p className="flex items-center gap-2 text-sm text-text-muted">
          <Sparkles size={14} aria-hidden="true" /> Tip: press Ctrl K (⌘K on Mac) to jump to any screen.
        </p>
      )}
    </div>
  );
}
