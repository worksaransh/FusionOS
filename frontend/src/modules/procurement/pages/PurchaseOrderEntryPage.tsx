import { Fragment, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import { Plus, Trash2 } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useProductOptions, useSupplierOptions } from '../../../shared/api/entityOptions';
import type { PagedResult } from '../../../shared/api/types';

interface Line {
  productId: string;
  quantity: string;
  unitPrice: string;
}
interface PoDto {
  id: string;
  supplierId: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  lines: { id: string; productId: string; quantity: number; unitPrice: number; lineTotal: number; receivedQuantity: number }[];
}
interface Named {
  id: string;
  code?: string;
  sku?: string;
  name: string;
}

const emptyLine = (): Line => ({ productId: '', quantity: '1', unitPrice: '0' });
const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const input = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';
const cell = 'border-b border-border px-2 py-1.5 text-sm';

/**
 * ME21N / ME23N / ME2N — Create purchase order and purchase-order list.
 * Separation of duties: the backend refuses to let the creator approve their
 * own order, so "Save & submit for approval" sends it to the approval
 * workflow; a different user then approves it (Approve in the list, or the
 * Approvals page), which makes it receivable in MIGO.
 */
export function PurchaseOrderEntryPage() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [supplierId, setSupplierId] = useState('');
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const supplierOptions = useSupplierOptions(companyId);
  const productOptions = useProductOptions(companyId);

  const posQuery = useQuery({
    queryKey: ['me2n-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<PoDto>>(`/procurement/purchase-orders?companyId=${companyId}&page=1&pageSize=50`),
    enabled: Boolean(companyId),
  });
  const suppliersQuery = useQuery({
    queryKey: ['me2n-suppliers', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/procurement/suppliers?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const productsQuery = useQuery({
    queryKey: ['me2n-products', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/inventory/products?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const supplierName = useMemo(() => new Map((suppliersQuery.data?.data ?? []).map((s) => [s.id, `${s.code} — ${s.name}`])), [suppliersQuery.data]);
  const productName = useMemo(() => new Map((productsQuery.data?.data ?? []).map((p) => [p.id, `${p.sku} — ${p.name}`])), [productsQuery.data]);

  const net = (l: Line) => Number(l.quantity) * Number(l.unitPrice);
  const total = lines.reduce((s, l) => s + (Number.isFinite(net(l)) ? net(l) : 0), 0);
  const valid = Boolean(supplierId) && lines.every((l) => l.productId && Number(l.quantity) > 0 && Number(l.unitPrice) >= 0);
  const setLine = (i: number, patch: Partial<Line>) => setLines((prev) => prev.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['me2n-orders', companyId] });
    queryClient.invalidateQueries({ queryKey: ['migo-purchase-orders', companyId] });
  };
  const fail = (fallback: string) => (err: unknown) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : fallback });

  const save = useMutation({
    mutationFn: async (submit: boolean) => {
      const po = await apiClient.post<PoDto>('/procurement/purchase-orders', {
        companyId,
        supplierId,
        lines: lines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) })),
      });
      if (submit) await apiClient.post(`/procurement/purchase-orders/${po.id}/submit-for-approval?companyId=${companyId}`, {});
      return { po, submit };
    },
    onSuccess: ({ po, submit }) => {
      setMessage({ kind: 'ok', text: `Purchase order ${po.id.slice(0, 8)} ${submit ? 'saved and submitted for approval' : 'saved as draft'}.` });
      setSupplierId('');
      setLines([emptyLine()]);
      refresh();
    },
    onError: fail('Could not save the purchase order.'),
  });

  const action = useMutation({
    mutationFn: ({ id, verb }: { id: string; verb: 'approve' | 'submit-for-approval' | 'cancel' }) =>
      apiClient.post(`/procurement/purchase-orders/${id}/${verb}?companyId=${companyId}`, {}),
    onSuccess: refresh,
    onError: fail('Action failed.'),
  });

  if (!companyId) return null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-text">Purchase Orders (ME21N / ME2N)</h1>
        <p className="text-sm text-text-muted">Create a purchase order, have a second user approve it, then receive the goods in MIGO.</p>
      </div>

      <Card>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">Create Purchase Order</h2>
        <label className="mb-4 flex max-w-xl flex-col gap-1 text-sm">
          Vendor
          <EntityCombobox
            value={supplierId}
            onChange={setSupplierId}
            options={supplierOptions.options}
            isLoading={supplierOptions.isLoading}
            onSearchChange={supplierOptions.onSearchChange}
            placeholder="Search vendors…"
          />
        </label>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Item</th>
                <th className={cell}>Material</th>
                <th className={cell}>PO quantity</th>
                <th className={cell}>Net price</th>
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
                  <td className={cell}>{money(Number.isFinite(net(l)) ? net(l) : 0)}</td>
                  <td className={cell}>
                    <button type="button" aria-label={`Remove item ${(i + 1) * 10}`} disabled={lines.length === 1} onClick={() => setLines((p) => p.filter((_, idx) => idx !== i))} className="text-text-muted hover:text-danger disabled:opacity-30">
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
            {save.isPending ? 'Saving…' : 'Save & submit for approval'}
          </Button>
          {message && <span className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</span>}
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Purchase Orders by PO Number</h2>
          <ExportMenu
            disabled={!(posQuery.data?.data ?? []).length}
            onExport={(format) =>
              downloadTable(
                exportFileBase('Purchase-orders'),
                ['PO', 'Date', 'Vendor', 'Item', 'Material', 'PO quantity', 'Net price', 'Net value', 'Received', 'Still to deliver', 'PO value', 'Status'],
                (posQuery.data?.data ?? []).flatMap((o) =>
                  o.lines.map((l, i) => [
                    o.id, new Date(o.orderDate).toISOString().slice(0, 10), supplierName.get(o.supplierId) ?? o.supplierId,
                    (i + 1) * 10, productName.get(l.productId) ?? l.productId, l.quantity, l.unitPrice, l.lineTotal, l.receivedQuantity,
                    Math.max(l.quantity - l.receivedQuantity, 0), o.totalAmount, o.status,
                  ]),
                ),
                format,
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>PO</th>
                <th className={cell}>Date</th>
                <th className={cell}>Vendor</th>
                <th className={cell}>Items</th>
                <th className={cell}>Net value</th>
                <th className={cell}>Status</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {(posQuery.data?.data ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="px-2 py-6 text-center text-sm text-text-muted">
                    {posQuery.isLoading ? 'Loading…' : 'No purchase orders yet.'}
                  </td>
                </tr>
              )}
              {(posQuery.data?.data ?? []).map((o) => (
                <Fragment key={o.id}>
                  <tr>
                    <td className={`${cell} font-mono`}>{o.id.slice(0, 8)}</td>
                    <td className={cell}>{new Date(o.orderDate).toLocaleDateString()}</td>
                    <td className={cell}>{supplierName.get(o.supplierId) ?? o.supplierId.slice(0, 8)}</td>
                    <td className={cell}>{o.lines.length}</td>
                    <td className={cell}>{money(o.totalAmount)}</td>
                    <td className={cell}>{o.status}</td>
                    <td className={`${cell} space-x-2 whitespace-nowrap`}>
                      <button type="button" className="text-primary hover:underline" onClick={() => setExpanded(expanded === o.id ? null : o.id)}>
                        {expanded === o.id ? 'Hide' : 'Display'}
                      </button>
                      {o.status === 'Draft' && (
                        <button
                          type="button"
                          className="text-primary hover:underline disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline"
                          disabled={action.isPending || o.totalAmount <= 0}
                          title={o.totalAmount <= 0 ? 'Add prices first: a zero-value order cannot be submitted' : undefined}
                          onClick={() => action.mutate({ id: o.id, verb: 'submit-for-approval' })}
                        >
                          Submit for approval
                        </button>
                      )}
                      {o.status === 'PendingApproval' && (
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          disabled={action.isPending}
                          title="Someone other than the person who created the order must approve it"
                          onClick={() => action.mutate({ id: o.id, verb: 'approve' })}
                        >
                          Approve
                        </button>
                      )}
                      {(o.status === 'Approved' || o.status === 'PartiallyReceived') && (
                        <Link to="/inventory/migo" className="text-primary hover:underline">
                          Goods receipt
                        </Link>
                      )}
                      {(o.status === 'Draft' || o.status === 'Approved') && (
                        <button
                          type="button"
                          className="text-danger hover:underline"
                          disabled={action.isPending}
                          onClick={() => window.confirm('Cancel this purchase order?') && action.mutate({ id: o.id, verb: 'cancel' })}
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                  {expanded === o.id && (
                    <tr>
                      <td colSpan={7} className="bg-surface-muted/50 px-4 py-2 text-sm">
                        {o.lines.map((l, i) => (
                          <div key={l.id}>
                            {(i + 1) * 10} · {productName.get(l.productId) ?? l.productId.slice(0, 8)} · {l.quantity} × {money(l.unitPrice)} = {money(l.lineTotal)} · received {l.receivedQuantity}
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
