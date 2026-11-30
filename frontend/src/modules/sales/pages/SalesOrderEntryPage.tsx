import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import { Plus, Trash2 } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useCustomerOptions, useProductOptions } from '../../../shared/api/entityOptions';
import type { PagedResult } from '../../../shared/api/types';

interface Line {
  productId: string;
  quantity: string;
  unitPrice: string;
  discount: string;
}
interface OrderDto {
  id: string;
  customerId: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  lines: { id: string; productId: string; quantity: number; unitPrice: number; discountPercentage: number; lineTotal: number }[];
}
interface Named {
  id: string;
  code?: string;
  sku?: string;
  name: string;
}

const emptyLine = (): Line => ({ productId: '', quantity: '1', unitPrice: '0', discount: '0' });
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const input = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';
const cell = 'border-b border-border px-2 py-1.5 text-sm';

/**
 * VA01 / VA05 — Create sales order and list of sales orders (SAP-style).
 * "Save" creates a Draft order; "Save & confirm" creates and confirms it in
 * one step, which makes it available to VF01 billing and dispatch.
 */
export function SalesOrderEntryPage() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [customerId, setCustomerId] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const customerOptions = useCustomerOptions(companyId);
  const productOptions = useProductOptions(companyId);

  const ordersQuery = useQuery({
    queryKey: ['va05-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<OrderDto>>(`/sales/sales-orders?companyId=${companyId}&page=1&pageSize=50`),
    enabled: Boolean(companyId),
  });
  const customersQuery = useQuery({
    queryKey: ['va05-customers', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/sales/customers?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const productsQuery = useQuery({
    queryKey: ['va05-products', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/inventory/products?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const customerName = useMemo(() => new Map((customersQuery.data?.data ?? []).map((c) => [c.id, `${c.code} — ${c.name}`])), [customersQuery.data]);
  const productName = useMemo(() => new Map((productsQuery.data?.data ?? []).map((p) => [p.id, `${p.sku} — ${p.name}`])), [productsQuery.data]);

  const net = (l: Line) => Number(l.quantity) * Number(l.unitPrice) * (1 - Number(l.discount) / 100);
  const total = lines.reduce((s, l) => s + (Number.isFinite(net(l)) ? net(l) : 0), 0);
  const valid = Boolean(customerId) && lines.length > 0 && lines.every((l) => l.productId && Number(l.quantity) > 0 && Number(l.unitPrice) >= 0 && Number(l.discount) >= 0 && Number(l.discount) <= 100);

  const setLine = (i: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: async (confirm: boolean) => {
      const order = await apiClient.post<OrderDto>('/sales/sales-orders', {
        companyId,
        customerId,
        lines: lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice),
          discountPercentage: Number(l.discount),
        })),
      });
      if (confirm) await apiClient.post(`/sales/sales-orders/${order.id}/confirm?companyId=${companyId}`, {});
      return { order, confirm };
    },
    onSuccess: ({ order, confirm }) => {
      setMessage({ kind: 'ok', text: `Sales order ${order.id.slice(0, 8)} ${confirm ? 'saved and confirmed' : 'saved as draft'}.` });
      setCustomerId('');
      setLines([emptyLine()]);
      queryClient.invalidateQueries({ queryKey: ['va05-orders', companyId] });
      queryClient.invalidateQueries({ queryKey: ['vf01-orders', companyId] });
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not save the order.' }),
  });

  const confirmDraft = useMutation({
    mutationFn: (id: string) => apiClient.post(`/sales/sales-orders/${id}/confirm?companyId=${companyId}`, {}),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['va05-orders', companyId] });
      queryClient.invalidateQueries({ queryKey: ['vf01-orders', companyId] });
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not confirm the order.' }),
  });

  if (!companyId) return null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-text">Sales Orders (VA01 / VA05)</h1>
        <p className="text-sm text-text-muted">Create a sales order, confirm it, then bill it from Billing (VF01).</p>
      </div>

      <Card>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">Create Sales Order</h2>
        <label className="mb-4 flex max-w-xl flex-col gap-1 text-sm">
          Sold-to party
          <EntityCombobox
            value={customerId}
            onChange={setCustomerId}
            options={customerOptions.options}
            isLoading={customerOptions.isLoading}
            onSearchChange={customerOptions.onSearchChange}
            placeholder="Search customers…"
          />
        </label>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Item</th>
                <th className={cell}>Material</th>
                <th className={cell}>Quantity</th>
                <th className={cell}>Net price</th>
                <th className={cell}>Disc %</th>
                <th className={cell}>Net value</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td className={cell}>{(i + 1) * 10}</td>
                  <td className={`${cell} min-w-[260px]`}>
                    <EntityCombobox
                      value={l.productId}
                      onChange={(id) => setLine(i, { productId: id })}
                      options={productOptions.options}
                      isLoading={productOptions.isLoading}
                      onSearchChange={productOptions.onSearchChange}
                      placeholder="Search materials…"
                    />
                  </td>
                  <td className={cell}>
                    <input aria-label={`Quantity item ${(i + 1) * 10}`} type="number" min={0} value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} className={`${input} w-24`} />
                  </td>
                  <td className={cell}>
                    <input aria-label={`Price item ${(i + 1) * 10}`} type="number" min={0} value={l.unitPrice} onChange={(e) => setLine(i, { unitPrice: e.target.value })} className={`${input} w-28`} />
                  </td>
                  <td className={cell}>
                    <input aria-label={`Discount item ${(i + 1) * 10}`} type="number" min={0} max={100} value={l.discount} onChange={(e) => setLine(i, { discount: e.target.value })} className={`${input} w-20`} />
                  </td>
                  <td className={cell}>{money(Number.isFinite(net(l)) ? net(l) : 0)}</td>
                  <td className={cell}>
                    <button type="button" aria-label={`Remove item ${(i + 1) * 10}`} disabled={lines.length === 1} onClick={() => setLines((prev) => prev.filter((_, idx) => idx !== i))} className="text-text-muted hover:text-danger disabled:opacity-30">
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="secondary" onClick={() => setLines((p) => [...p, emptyLine()])}>
            <Plus size={14} /> Add item
          </Button>
          <div className="text-sm">
            Net value: <span className="text-base font-bold text-text">{money(total)}</span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" disabled={!valid || save.isPending} onClick={() => save.mutate(false)}>
            Save as draft
          </Button>
          <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate(true)}>
            {save.isPending ? 'Saving…' : 'Save & confirm'}
          </Button>
          {message && <span className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</span>}
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">List of Sales Orders</h2>
          <ExportMenu
            disabled={!(ordersQuery.data?.data ?? []).length}
            onExport={(format) =>
              downloadTable(
                exportFileBase('Sales-orders'),
                ['Order', 'Date', 'Sold-to', 'Item', 'Material', 'Quantity', 'Net price', 'Discount %', 'Net value', 'Order value', 'Status'],
                (ordersQuery.data?.data ?? []).flatMap((o) =>
                  o.lines.map((l, i) => [
                    o.id, new Date(o.orderDate).toISOString().slice(0, 10), customerName.get(o.customerId) ?? o.customerId,
                    (i + 1) * 10, productName.get(l.productId) ?? l.productId, l.quantity, l.unitPrice, l.discountPercentage, l.lineTotal, o.totalAmount, o.status,
                  ]),
                ),
                format,
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Order</th>
                <th className={cell}>Date</th>
                <th className={cell}>Sold-to</th>
                <th className={cell}>Items</th>
                <th className={cell}>Net value</th>
                <th className={cell}>Status</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {(ordersQuery.data?.data ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-2 py-6 text-center text-sm text-text-muted">
                    {ordersQuery.isLoading ? 'Loading…' : 'No sales orders yet.'}
                  </td>
                </tr>
              )}
              {(ordersQuery.data?.data ?? []).map((o) => (
                <Fragment key={o.id}>
                  <tr>
                    <td className={`${cell} font-mono`}>{o.id.slice(0, 8)}</td>
                    <td className={cell}>{new Date(o.orderDate).toLocaleDateString()}</td>
                    <td className={cell}>{customerName.get(o.customerId) ?? o.customerId.slice(0, 8)}</td>
                    <td className={cell}>{o.lines.length}</td>
                    <td className={cell}>{money(o.totalAmount)}</td>
                    <td className={cell}>{o.status}</td>
                    <td className={`${cell} space-x-2 whitespace-nowrap`}>
                      <button type="button" className="text-primary hover:underline" onClick={() => setExpanded(expanded === o.id ? null : o.id)}>
                        {expanded === o.id ? 'Hide' : 'Display'}
                      </button>
                      {o.status === 'Draft' && (
                        <button type="button" className="text-primary hover:underline" disabled={confirmDraft.isPending} onClick={() => confirmDraft.mutate(o.id)}>
                          Confirm
                        </button>
                      )}
                    </td>
                  </tr>
                  {expanded === o.id && (
                    <tr>
                      <td colSpan={7} className="bg-surface-muted/50 px-4 py-2 text-sm">
                        {o.lines.map((l, i) => (
                          <div key={l.id}>
                            {(i + 1) * 10} · {productName.get(l.productId) ?? l.productId.slice(0, 8)} · {l.quantity} × {money(l.unitPrice)}
                            {l.discountPercentage > 0 ? ` − ${l.discountPercentage}%` : ''} = {money(l.lineTotal)}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
