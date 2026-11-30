import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readSheet } from 'read-excel-file/browser';
import { UploadCloud } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { DataTable } from '../../../shared/ui/DataTable';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import type { PagedResult } from '../../../shared/api/types';
import { ORDER_FORMATS, detectColumns, normalizeChannelName, parseAmount, parseOrderDate } from '../channels/orderReports';

interface ProductLite { id: string; sku: string; name: string; isActive: boolean }
interface ListingLite { channel: string; channelSku: string; productId: string; status: string }
interface ChannelOrderDto { id: string; channel: string; channelOrderId: string; salesOrderId: string; channelOrderDate: string | null; buyerName: string | null; shipToState: string | null; channelStatus: string | null; orderTotal: number; createdAt: string }

type Status = 'ready' | 'duplicate' | 'error' | 'skipped';
interface PlanLine { sku: string; productId: string | null; productLabel: string; quantity: number; unitPrice: number }
interface PlanOrder { key: string; channel: string; orderId: string; orderDate: string | null; buyer: string; state: string; channelStatus: string; lines: PlanLine[]; status: Status; message: string; result?: string }

const cell = 'border-b border-border px-2 py-1.5 text-sm align-top';
const skuKey = (s: string) => s.toUpperCase().replace(/[\s\-_./]+/g, '');
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const badge: Record<Status, string> = {
  ready: 'bg-success/15 text-success',
  duplicate: 'bg-surface-muted text-text-muted',
  skipped: 'bg-surface-muted text-text-muted',
  error: 'bg-danger/15 text-danger',
};

async function fetchAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 100; page++) {
    const res = await apiClient.get<PagedResult<T>>(`${path}&page=${page}&pageSize=1000`);
    out.push(...res.data);
    if (out.length >= res.totalCount || !res.data.length) break;
  }
  return out;
}

function parseText(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const first = lines[0] ?? '';
  const delim = ['\t', ';', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((l) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) {
        if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"' && !cur) q = true;
      else if (c === delim) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim());
    return out;
  });
}

/**
 * Marketplace orders → FusionOS sales orders (Unicommerce-style). Reads each
 * channel's own order report, resolves every channel SKU through Channel SKU
 * mapping (or the master SKU), groups lines into orders, flags orders already
 * imported, then books them to the channel's B2C customer. Import is
 * idempotent on the server, so re-uploading the same report is safe.
 */
export function ChannelOrderImportPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [formatId, setFormatId] = useState('Amazon');
  const [confirmOrders, setConfirmOrders] = useState(true);
  const [skipCancelled, setSkipCancelled] = useState(true);
  const [plan, setPlan] = useState<PlanOrder[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [filter, setFilter] = useState<Status | 'all'>('all');

  const format = ORDER_FORMATS.find((f) => f.id === formatId)!;
  const ordersQuery = useQuery({
    queryKey: ['channel-orders', companyId],
    queryFn: () => fetchAll<ChannelOrderDto>(`/sales/channel-orders?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });
  const counts = useMemo(() => (plan ?? []).reduce((a, o) => ({ ...a, [o.status]: (a[o.status] ?? 0) + 1 }), {} as Record<Status, number>), [plan]);

  if (!companyId) return null;

  const onFile = async (file: File) => {
    setMessage(null);
    setBusy('Reading report…');
    try {
      const rows: unknown[][] = /\.xlsx$/i.test(file.name) ? ((await readSheet(file)) as unknown[][]) : parseText(await file.text());
      // Heading row = the one (of the first 10) that matches the most known columns.
      let h = 0;
      let best = -1;
      rows.slice(0, 10).forEach((r, i) => {
        const n = Object.keys(detectColumns(format, r)).length;
        if (n > best) { best = n; h = i; }
      });
      const col = detectColumns(format, rows[h] ?? []);
      // Quantity is optional: Unicommerce exports one row per unit, so a missing quantity column means 1 per row.
      const missing = (['orderId', 'sku'] as const).filter((k) => col[k] === undefined);
      if (missing.length) throw new Error(`Could not find the ${missing.join(', ')} column(s) for a ${format.name}. Check you chose the right report type.`);

      setBusy('Matching SKUs…');
      const [products, listings, existing] = await Promise.all([
        fetchAll<ProductLite>(`/inventory/products?companyId=${companyId}`),
        fetchAll<ListingLite>(`/inventory/channel-listings?companyId=${companyId}`),
        fetchAll<ChannelOrderDto>(`/sales/channel-orders?companyId=${companyId}`),
      ]);
      const productById = new Map(products.map((p) => [p.id, p]));
      const bySku = new Map(products.filter((p) => p.isActive).map((p) => [skuKey(p.sku), p]));
      const mapping = new Map(listings.filter((l) => l.status !== 'Inactive').map((l) => [`${l.channel}|${skuKey(l.channelSku)}`, l.productId]));
      const imported = new Set(existing.map((o) => `${o.channel}|${o.channelOrderId.toUpperCase()}`));
      const get = (r: unknown[], k: keyof typeof col) => (col[k] === undefined ? '' : r[col[k]!]);
      const text = (r: unknown[], k: keyof typeof col) => String(get(r, k) ?? '').trim();

      const orders = new Map<string, PlanOrder>();
      for (const r of rows.slice(h + 1)) {
        const orderId = text(r, 'orderId');
        const sku = text(r, 'sku');
        if (!orderId || !sku) continue;
        const channel = format.id === 'Unicommerce' ? normalizeChannelName(text(r, 'channel'), 'Unicommerce') : format.channel;
        const key = `${channel}|${orderId.toUpperCase()}`;
        let o = orders.get(key);
        if (!o) {
          o = { key, channel, orderId, orderDate: parseOrderDate(get(r, 'orderDate')), buyer: text(r, 'buyer'), state: text(r, 'state'), channelStatus: text(r, 'status'), lines: [], status: 'ready', message: '' };
          orders.set(key, o);
        }
        const qty = col.quantity === undefined ? 1 : parseAmount(get(r, 'quantity')) ?? 0;
        const rawPrice = parseAmount(get(r, 'price')) ?? 0;
        const unitPrice = format.priceIsLineTotal && qty > 0 ? Math.round((rawPrice / qty) * 10000) / 10000 : rawPrice;
        // Channel SKU mapping first, then the FusionOS master SKU itself (Unicommerce exports the master SKU).
        const productId = mapping.get(`${channel}|${skuKey(sku)}`) ?? bySku.get(skuKey(sku))?.id ?? null;
        const p = productId ? productById.get(productId) : undefined;
        // Unicommerce lists one row per unit: merge repeated SKUs of the same order.
        const same = o.lines.find((l) => l.sku === sku && l.unitPrice === unitPrice);
        if (same) same.quantity += qty;
        else o.lines.push({ sku, productId, productLabel: p ? `${p.sku} — ${p.name}` : '', quantity: qty, unitPrice });
      }

      const planned = [...orders.values()].map((o) => {
        if (imported.has(o.key)) return { ...o, status: 'duplicate' as Status, message: 'Already imported' };
        if (skipCancelled && /cancel/i.test(o.channelStatus)) return { ...o, status: 'skipped' as Status, message: `Channel status ${o.channelStatus}` };
        const unmapped = o.lines.filter((l) => !l.productId).map((l) => l.sku);
        if (unmapped.length) return { ...o, status: 'error' as Status, message: `SKU not mapped: ${unmapped.join(', ')}` };
        if (o.lines.some((l) => l.quantity <= 0)) return { ...o, status: 'error' as Status, message: 'Zero or negative quantity' };
        return o;
      });
      if (!planned.length) throw new Error('No order rows found.');
      setPlan(planned);
      setFileName(file.name);
      setFilter('all');
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof Error ? e.message : 'Could not read the report.' });
    } finally {
      setBusy(null);
    }
  };

  const runImport = async () => {
    if (!plan) return;
    const ready = plan.filter((o) => o.status === 'ready');
    const byChannel = new Map<string, PlanOrder[]>();
    ready.forEach((o) => byChannel.set(o.channel, [...(byChannel.get(o.channel) ?? []), o]));
    setBusy('Importing…');
    const outcome = new Map<string, string>();
    let created = 0;
    let duplicates = 0;
    try {
      for (const [channel, orders] of byChannel) {
        for (let i = 0; i < orders.length; i += 500) {
          const chunk = orders.slice(i, i + 500);
          const res = await apiClient.post<{ created: number; duplicates: number; orders: { channelOrderId: string; outcome: string; salesOrderId: string | null }[] }>(
            '/sales/channel-orders/import',
            {
              companyId,
              channel,
              confirm: confirmOrders,
              orders: chunk.map((o) => ({
                channelOrderId: o.orderId,
                orderDate: o.orderDate,
                buyerName: o.buyer || null,
                shipToState: o.state || null,
                channelStatus: o.channelStatus || null,
                lines: o.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice })),
              })),
            },
          );
          created += res.created;
          duplicates += res.duplicates;
          res.orders.forEach((r) => outcome.set(`${channel}|${r.channelOrderId.toUpperCase()}`, `${r.outcome}${r.salesOrderId ? ` → SO ${r.salesOrderId.slice(0, 8)}` : ''}`));
        }
      }
      setPlan((prev) => prev!.map((o) => (outcome.has(o.key) ? { ...o, result: outcome.get(o.key), status: outcome.get(o.key)!.startsWith('Duplicate') ? 'duplicate' : o.status } : o)));
      setMessage({ kind: 'ok', text: `${created} sales order(s) created${confirmOrders ? ' and confirmed' : ''}; ${duplicates} already imported.` });
      queryClient.invalidateQueries();
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : 'Import failed.' });
    } finally {
      setBusy(null);
    }
  };

  const shown = (plan ?? []).filter((o) => filter === 'all' || o.status === filter);

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            Order report
            <select value={formatId} onChange={(e) => { setFormatId(e.target.value); setPlan(null); }} className="rounded-md border border-border bg-surface px-2 py-2">
              {ORDER_FORMATS.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmOrders} onChange={(e) => setConfirmOrders(e.target.checked)} /> Confirm imported orders (ready to bill / dispatch)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={skipCancelled} onChange={(e) => setSkipCancelled(e.target.checked)} /> Skip cancelled orders
          </label>
        </div>
        <p className="mt-2 text-sm text-text-muted">{format.hint}{format.priceIsLineTotal ? ' Item price is the line total and is divided by quantity.' : ''}</p>
        <label className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-6 text-sm text-text-muted hover:border-primary">
          <UploadCloud size={26} className="text-primary" />
          <span>{busy ?? 'Choose the order report (.xlsx, .csv or .txt)'}</span>
          <input type="file" accept=".xlsx,.csv,.txt,.tsv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onFile(f); }} />
        </label>
        {message && <p className={`mt-3 text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</p>}
      </Card>

      {plan && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-text">Orders in {fileName}</h3>
            <ExportMenu
              label="Download report"
              onExport={(fmt) =>
                downloadTable(
                  exportFileBase('Channel-order-import'),
                  ['Channel', 'Order ID', 'Order date', 'Buyer', 'State', 'Channel status', 'Items', 'Total', 'Status', 'Message', 'Result'],
                  plan.map((o) => [o.channel, o.orderId, o.orderDate?.slice(0, 10) ?? '', o.buyer, o.state, o.channelStatus, o.lines.length, o.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0), o.status, o.message, o.result ?? '']),
                  fmt,
                )
              }
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {(['all', 'ready', 'duplicate', 'skipped', 'error'] as const).map((k) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full border px-3 py-1 ${filter === k ? 'border-primary text-primary' : 'border-border text-text-muted'}`}>
                {k === 'all' ? `All (${plan.length})` : `${k[0].toUpperCase()}${k.slice(1)} (${counts[k] ?? 0})`}
              </button>
            ))}
          </div>
          {(counts.error ?? 0) > 0 && (
            <p className="mt-2 text-sm text-text-muted">Orders with unmapped SKUs are not imported. Map them in Inventory → Channel SKU mapping, then upload the same report again.</p>
          )}
          <div className="mt-3 max-h-[460px] overflow-auto">
            <table className="w-full min-w-[860px] border-collapse text-left">
              <thead className="sticky top-0 bg-surface">
                <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                  <th className={cell}>Status</th><th className={cell}>Channel</th><th className={cell}>Order ID</th><th className={cell}>Date</th>
                  <th className={cell}>Buyer / state</th><th className={cell}>Items</th><th className={cell}>Total</th><th className={cell}>Notes</th>
                </tr>
              </thead>
              <tbody>
                {shown.slice(0, 500).map((o) => (
                  <tr key={o.key}>
                    <td className={cell}><span className={`rounded px-1.5 py-0.5 text-xs ${badge[o.status]}`}>{o.status}</span></td>
                    <td className={cell}>{o.channel}</td>
                    <td className={`${cell} font-mono text-xs`}>{o.orderId}</td>
                    <td className={cell}>{o.orderDate ? new Date(o.orderDate).toLocaleDateString() : '—'}</td>
                    <td className={cell}>{o.buyer || '—'}{o.state && <div className="text-xs text-text-muted">{o.state}</div>}</td>
                    <td className={`${cell} text-xs`}>
                      {o.lines.map((l) => (
                        <div key={`${l.sku}-${l.unitPrice}`} className={l.productId ? '' : 'text-danger'}>
                          {l.quantity} × {l.sku} @ {money(l.unitPrice)}{l.productLabel && <span className="text-text-muted"> ({l.productLabel})</span>}
                        </div>
                      ))}
                    </td>
                    <td className={cell}>{money(o.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0))}</td>
                    <td className={`${cell} text-xs text-text-muted`}>{o.message}{o.result && <div className="text-success">{o.result}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <Button type="button" onClick={() => void runImport()} disabled={Boolean(busy) || !(counts.ready ?? 0)}>
              Import {counts.ready ?? 0} order(s)
            </Button>
            <Button type="button" variant="secondary" onClick={() => setPlan(null)}>Clear</Button>
          </div>
        </Card>
      )}

      <Card>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">Imported marketplace orders</h3>
        <DataTable
          exportTitle="Marketplace-orders"
          rows={ordersQuery.data}
          isLoading={ordersQuery.isLoading}
          emptyMessage="No marketplace orders imported yet."
          rowKey={(o) => o.id}
          columns={[
            { header: 'Channel', accessorKey: 'channel', sortable: true, render: (o) => o.channel },
            { header: 'Channel order ID', accessorKey: 'channelOrderId', sortable: true, render: (o) => <span className="font-mono text-xs">{o.channelOrderId}</span> },
            { header: 'Order date', render: (o) => (o.channelOrderDate ? new Date(o.channelOrderDate).toLocaleString() : '—') },
            { header: 'Buyer', accessorKey: 'buyerName', render: (o) => o.buyerName ?? '' },
            { header: 'Ship-to state', accessorKey: 'shipToState', sortable: true, render: (o) => o.shipToState ?? '' },
            { header: 'Channel status', accessorKey: 'channelStatus', render: (o) => o.channelStatus ?? '' },
            { header: 'Total', accessorKey: 'orderTotal', sortable: true, render: (o) => money(o.orderTotal) },
            { header: 'Sales order', render: (o) => <span className="font-mono text-xs">{o.salesOrderId.slice(0, 8)}</span> },
          ]}
        />
      </Card>
    </div>
  );
}
