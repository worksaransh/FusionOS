import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useWarehouseOptions, useZoneOptions } from '../../../shared/api/entityOptions';
import type { PagedResult } from '../../../shared/api/types';

interface PoLine {
  id: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  receivedQuantity: number;
}
interface PurchaseOrder {
  id: string;
  supplierId: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  lines: PoLine[];
}
interface Product {
  id: string;
  sku: string;
  name: string;
  unitOfMeasure?: string;
}
interface LineInput {
  ok: boolean;
  qty: string;
  batch: string;
}

/** Movement actions in SAP MIGO; `ready` ones are wired to FusionOS endpoints today. */
const ACTIONS: Array<{ value: string; label: string; ready: boolean }> = [
  { value: 'goods_receipt', label: 'Goods Receipt', ready: true },
  { value: 'transfer_posting', label: 'Transfer Posting (use Inventory > Transfers)', ready: false },
  { value: 'cancellation', label: 'Cancellation', ready: false },
  { value: 'goods_issue', label: 'Goods Issue', ready: false },
  { value: 'display', label: 'Display (use Inventory > Stock Ledger)', ready: false },
  { value: 'return_delivery', label: 'Return Delivery (use Procurement > Vendor Returns)', ready: false },
  { value: 'remove_from_storage', label: 'Remove from Storage', ready: false },
  { value: 'place_in_storage', label: 'Place in Storage (use Goods Receipts > put-away)', ready: false },
  { value: 'release_blocked', label: 'Release GR Blocked Stock', ready: false },
  { value: 'subsequent_adjustment', label: 'Subsequent Adjustment', ready: false },
  { value: 'subsequent_delivery', label: 'Subsequent Delivery', ready: false },
];

const REFERENCES: Array<{ value: string; label: string; ready: boolean }> = [
  { value: 'purchase_order', label: 'Purchase Order', ready: true },
  { value: 'inbound_delivery', label: 'Inbound Delivery', ready: false },
  { value: 'material_document', label: 'Material Document', ready: false },
  { value: 'order', label: 'Order', ready: false },
  { value: 'other', label: 'Other', ready: false },
  { value: 'outbound_delivery', label: 'Outbound Delivery', ready: false },
  { value: 'reservation', label: 'Reservation', ready: false },
  { value: 'transport', label: 'Transport', ready: false },
];

const cell = 'border-b border-border px-2 py-1.5 text-sm';

/**
 * MIGO — Goods Movement (SAP-style). Goods Receipt against a Purchase Order:
 * pick a PO, review its lines, tick OK, adjust the quantity, post. Posting
 * creates a Warehouse Goods Receipt (which credits the Inventory stock ledger)
 * and the PO's received quantities update.
 */
export function MigoPage() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [action, setAction] = useState('goods_receipt');
  const [reference, setReference] = useState('purchase_order');
  const [poId, setPoId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [zoneId, setZoneId] = useState('');
  const [inputs, setInputs] = useState<Record<string, LineInput>>({});
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const warehouseOptions = useWarehouseOptions(companyId);
  const zoneOptions = useZoneOptions(companyId, warehouseId || undefined);

  const posQuery = useQuery({
    queryKey: ['migo-purchase-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<PurchaseOrder>>(`/procurement/purchase-orders?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const productsQuery = useQuery({
    queryKey: ['migo-products', companyId],
    queryFn: () => apiClient.get<PagedResult<Product>>(`/inventory/products?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });

  const productById = useMemo(() => new Map((productsQuery.data?.data ?? []).map((p) => [p.id, p])), [productsQuery.data]);
  const poOptions = useMemo(
    () =>
      (posQuery.data?.data ?? [])
        .filter((p) => p.status === 'Approved' || p.status === 'PartiallyReceived')
        .map((p) => ({
          id: p.id,
          label: `${p.id.slice(0, 8)} · ${new Date(p.orderDate).toLocaleDateString()} · ${p.status} · ${p.totalAmount.toLocaleString()}`,
        })),
    [posQuery.data],
  );
  const po = posQuery.data?.data.find((p) => p.id === poId) ?? null;

  const lineInput = (line: PoLine): LineInput => {
    const open = Math.max(line.quantity - line.receivedQuantity, 0);
    return inputs[line.id] ?? { ok: open > 0, qty: String(open), batch: '' };
  };
  const setLine = (line: PoLine, patch: Partial<LineInput>) =>
    setInputs((prev) => ({ ...prev, [line.id]: { ...lineInput(line), ...patch } }));

  const selected = (po?.lines ?? []).filter((l) => lineInput(l).ok && Number(lineInput(l).qty) > 0);

  const post = useMutation({
    mutationFn: () =>
      apiClient.post(`/warehouse/warehouses/${warehouseId}/goods-receipts`, {
        companyId,
        zoneId,
        purchaseOrderId: po!.id,
        supplierId: po!.supplierId,
        lines: selected.map((l) => ({
          productId: l.productId,
          quantityReceived: Number(lineInput(l).qty),
          unitCost: l.unitPrice,
          batchNumber: lineInput(l).batch || null,
        })),
      }),
    onSuccess: () => {
      setMessage({ kind: 'ok', text: `Goods receipt posted for ${selected.length} line(s).` });
      setInputs({});
      queryClient.invalidateQueries({ queryKey: ['migo-purchase-orders', companyId] });
      queryClient.invalidateQueries({ queryKey: ['goods-receipts'] });
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Posting failed.' }),
  });

  if (!companyId) return null;

  const canPost = action === 'goods_receipt' && reference === 'purchase_order' && po && warehouseId && zoneId && selected.length > 0 && !post.isPending;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-text">Goods Movement (MIGO)</h1>
        <p className="text-sm text-text-muted">Post goods receipts against purchase orders. Other movement types are listed for parity and enable as they are built.</p>
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <label className="flex flex-col gap-1 text-sm">
            Action
            <select value={action} onChange={(e) => setAction(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-2">
              {ACTIONS.map((a) => (
                <option key={a.value} value={a.value} disabled={!a.ready}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Reference document
            <select value={reference} onChange={(e) => setReference(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-2">
              {REFERENCES.map((r) => (
                <option key={r.value} value={r.value} disabled={!r.ready}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm md:col-span-2">
            Purchase Order
            <EntityCombobox
              value={poId}
              onChange={(id) => {
                setPoId(id);
                setInputs({});
                setMessage(null);
              }}
              options={poOptions}
              isLoading={posQuery.isLoading}
              placeholder="Search purchase orders…"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm md:col-span-2">
            Warehouse (plant)
            <EntityCombobox
              value={warehouseId}
              onChange={(id) => {
                setWarehouseId(id);
                setZoneId('');
              }}
              options={warehouseOptions.options}
              isLoading={warehouseOptions.isLoading}
              onSearchChange={warehouseOptions.onSearchChange}
              placeholder="Search warehouses…"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm md:col-span-2">
            Zone (storage location)
            <EntityCombobox
              value={zoneId}
              onChange={setZoneId}
              options={zoneOptions.options}
              isLoading={zoneOptions.isLoading}
              placeholder={warehouseId ? 'Search zones…' : 'Pick a warehouse first'}
              disabled={!warehouseId}
            />
          </label>
          <div className="text-sm text-text-muted md:col-span-4">
            Document date / posting date: <span className="font-medium text-text">{new Date().toLocaleDateString()}</span>
          </div>
        </div>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Line</th>
                <th className={cell}>Material</th>
                <th className={cell}>Ordered</th>
                <th className={cell}>Received</th>
                <th className={cell}>Open</th>
                <th className={cell}>OK</th>
                <th className={cell}>Qty in UnE</th>
                <th className={cell}>EUn</th>
                <th className={cell}>Batch</th>
              </tr>
            </thead>
            <tbody>
              {!po && (
                <tr>
                  <td colSpan={9} className="px-2 py-8 text-center text-sm text-text-muted">
                    Select a purchase order to load its items.
                  </td>
                </tr>
              )}
              {po?.lines.map((l, i) => {
                const p = productById.get(l.productId);
                const li = lineInput(l);
                const open = Math.max(l.quantity - l.receivedQuantity, 0);
                return (
                  <tr key={l.id}>
                    <td className={cell}>{(i + 1) * 10}</td>
                    <td className={cell}>{p ? `${p.sku} — ${p.name}` : l.productId.slice(0, 8)}</td>
                    <td className={cell}>{l.quantity}</td>
                    <td className={cell}>{l.receivedQuantity}</td>
                    <td className={cell}>{open}</td>
                    <td className={cell}>
                      <input type="checkbox" aria-label={`Include line ${(i + 1) * 10}`} checked={li.ok} disabled={open <= 0} onChange={(e) => setLine(l, { ok: e.target.checked })} />
                    </td>
                    <td className={cell}>
                      <input
                        type="number"
                        min={0}
                        max={open}
                        value={li.qty}
                        onChange={(e) => setLine(l, { qty: e.target.value })}
                        className="w-24 rounded-md border border-border bg-surface px-2 py-1"
                      />
                    </td>
                    <td className={cell}>{p?.unitOfMeasure ?? 'PCS'}</td>
                    <td className={cell}>
                      <input value={li.batch} onChange={(e) => setLine(l, { batch: e.target.value })} className="w-28 rounded-md border border-border bg-surface px-2 py-1" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <ExportMenu
            label="Export items"
            disabled={!po}
            onExport={(format) =>
              downloadTable(
                exportFileBase('MIGO-PO-items'),
                ['PO', 'Item', 'Material', 'Ordered', 'Received', 'Open', 'Qty to receive', 'Batch'],
                (po?.lines ?? []).map((l, i) => {
                  const p = productById.get(l.productId);
                  const li = lineInput(l);
                  return [po!.id, (i + 1) * 10, p ? `${p.sku} — ${p.name}` : l.productId, l.quantity, l.receivedQuantity, Math.max(l.quantity - l.receivedQuantity, 0), Number(li.qty) || 0, li.batch];
                }),
                format,
              )
            }
          />
          <Button onClick={() => post.mutate()} disabled={!canPost}>
            {post.isPending ? 'Posting…' : 'Post'}
          </Button>
          {message && <span className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</span>}
        </div>
      </Card>
    </div>
  );
}
