import { Fragment, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import type { PagedResult } from '../../../shared/api/types';

interface OrderDto {
  id: string;
  customerId: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  lines: { id: string; productId: string; quantity: number; unitPrice: number; discountPercentage: number; lineTotal: number }[];
}
interface InvoiceDto {
  id: string;
  salesOrderId: string;
  customerId: string;
  status: string;
  invoiceDate: string;
  totalAmount: number;
  irn?: string | null;
}
interface Named {
  id: string;
  code?: string;
  sku?: string;
  name: string;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cell = 'border-b border-border px-2 py-1.5 text-sm';

/**
 * VF01 / VF05N — Create billing document and list of billing documents.
 * Confirmed sales orders with no invoice yet are offered for billing; the
 * invoice copies the order's lines (net of discount) and can then be issued.
 */
export function BillingPage() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const ordersQuery = useQuery({
    queryKey: ['vf01-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<OrderDto>>(`/sales/sales-orders?companyId=${companyId}&page=1&pageSize=100`),
    enabled: Boolean(companyId),
  });
  const invoicesQuery = useQuery({
    queryKey: ['vf05-invoices', companyId],
    queryFn: () => apiClient.get<PagedResult<InvoiceDto>>(`/sales/invoices?companyId=${companyId}&page=1&pageSize=100`),
    enabled: Boolean(companyId),
  });
  const customersQuery = useQuery({
    queryKey: ['vf01-customers', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/sales/customers?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const productsQuery = useQuery({
    queryKey: ['vf01-products', companyId],
    queryFn: () => apiClient.get<PagedResult<Named>>(`/inventory/products?companyId=${companyId}&page=1&pageSize=200`),
    enabled: Boolean(companyId),
  });
  const customerName = useMemo(() => new Map((customersQuery.data?.data ?? []).map((c) => [c.id, `${c.code} — ${c.name}`])), [customersQuery.data]);
  const productName = useMemo(() => new Map((productsQuery.data?.data ?? []).map((p) => [p.id, `${p.sku} — ${p.name}`])), [productsQuery.data]);

  const billedOrderIds = new Set((invoicesQuery.data?.data ?? []).map((i) => i.salesOrderId));
  const dueOrders = (ordersQuery.data?.data ?? []).filter((o) => o.status === 'Confirmed' && !billedOrderIds.has(o.id));

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['vf01-orders', companyId] });
    queryClient.invalidateQueries({ queryKey: ['vf05-invoices', companyId] });
  };

  const createInvoice = useMutation({
    mutationFn: (order: OrderDto) =>
      apiClient.post<InvoiceDto>('/sales/invoices', {
        companyId,
        salesOrderId: order.id,
        customerId: order.customerId,
        lines: order.lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity,
          unitPrice: Math.round(l.unitPrice * (1 - l.discountPercentage / 100) * 10000) / 10000,
        })),
      }),
    onSuccess: (inv) => {
      setMessage({ kind: 'ok', text: `Billing document ${inv.id.slice(0, 8)} created (Draft).` });
      refresh();
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not create the billing document.' }),
  });

  const issueInvoice = useMutation({
    mutationFn: (id: string) => apiClient.post(`/sales/invoices/${id}/issue?companyId=${companyId}`, {}),
    onSuccess: () => {
      setMessage({ kind: 'ok', text: 'Billing document issued.' });
      refresh();
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not issue the document.' }),
  });

  const eInvoice = useMutation({
    mutationFn: (id: string) => apiClient.post(`/sales/invoices/${id}/generate-e-invoice?companyId=${companyId}`, {}),
    onSuccess: () => {
      setMessage({ kind: 'ok', text: 'e-Invoice (IRN) generated.' });
      refresh();
    },
    onError: (err) => setMessage({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not generate the e-invoice.' }),
  });

  if (!companyId) return null;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-text">Billing (VF01 / VF05N)</h1>
        <p className="text-sm text-text-muted">Bill confirmed sales orders, issue the billing document, and generate the GST e-invoice.</p>
      </div>
      {message && <p className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

      <Card>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">Due for billing</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Order</th>
                <th className={cell}>Date</th>
                <th className={cell}>Sold-to</th>
                <th className={cell}>Items</th>
                <th className={cell}>Net value</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {dueOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-2 py-6 text-center text-sm text-text-muted">
                    {ordersQuery.isLoading ? 'Loading…' : 'No confirmed sales orders are waiting to be billed. Create and confirm one in VA01.'}
                  </td>
                </tr>
              )}
              {dueOrders.map((o) => (
                <tr key={o.id}>
                  <td className={`${cell} font-mono`}>{o.id.slice(0, 8)}</td>
                  <td className={cell}>{new Date(o.orderDate).toLocaleDateString()}</td>
                  <td className={cell}>{customerName.get(o.customerId) ?? o.customerId.slice(0, 8)}</td>
                  <td className={cell}>{o.lines.length}</td>
                  <td className={cell}>{money(o.totalAmount)}</td>
                  <td className={cell}>
                    <Button type="button" disabled={createInvoice.isPending} onClick={() => createInvoice.mutate(o)}>
                      Create billing document
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-text-muted">List of Billing Documents</h2>
          <ExportMenu
            disabled={!(invoicesQuery.data?.data ?? []).length}
            onExport={(format) =>
              downloadTable(
                exportFileBase('Billing-documents'),
                ['Billing document', 'Date', 'Sold-to', 'Sales order', 'Net value', 'Status', 'IRN'],
                (invoicesQuery.data?.data ?? []).map((inv) => [
                  inv.id, new Date(inv.invoiceDate).toISOString().slice(0, 10), customerName.get(inv.customerId) ?? inv.customerId,
                  inv.salesOrderId, inv.totalAmount, inv.status, inv.irn ?? '',
                ]),
                format,
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Billing doc</th>
                <th className={cell}>Date</th>
                <th className={cell}>Sold-to</th>
                <th className={cell}>Order</th>
                <th className={cell}>Net value</th>
                <th className={cell}>Status</th>
                <th className={cell}>IRN</th>
                <th className={cell} />
              </tr>
            </thead>
            <tbody>
              {(invoicesQuery.data?.data ?? []).length === 0 && (
                <tr>
                  <td colSpan={8} className="px-2 py-6 text-center text-sm text-text-muted">
                    {invoicesQuery.isLoading ? 'Loading…' : 'No billing documents yet.'}
                  </td>
                </tr>
              )}
              {(invoicesQuery.data?.data ?? []).map((inv) => (
                <Fragment key={inv.id}>
                  <tr>
                    <td className={`${cell} font-mono`}>{inv.id.slice(0, 8)}</td>
                    <td className={cell}>{new Date(inv.invoiceDate).toLocaleDateString()}</td>
                    <td className={cell}>{customerName.get(inv.customerId) ?? inv.customerId.slice(0, 8)}</td>
                    <td className={`${cell} font-mono`}>{inv.salesOrderId.slice(0, 8)}</td>
                    <td className={cell}>{money(inv.totalAmount)}</td>
                    <td className={cell}>{inv.status}</td>
                    <td className={`${cell} font-mono text-xs`}>{inv.irn ? `${inv.irn.slice(0, 10)}…` : '—'}</td>
                    <td className={`${cell} space-x-2 whitespace-nowrap`}>
                      <button type="button" className="text-primary hover:underline" onClick={() => setExpanded(expanded === inv.id ? null : inv.id)}>
                        {expanded === inv.id ? 'Hide' : 'Display'}
                      </button>
                      {inv.status === 'Draft' && (
                        <button type="button" className="text-primary hover:underline" disabled={issueInvoice.isPending} onClick={() => issueInvoice.mutate(inv.id)}>
                          Issue
                        </button>
                      )}
                      {inv.status === 'Issued' && !inv.irn && (
                        <button type="button" className="text-primary hover:underline" disabled={eInvoice.isPending} onClick={() => eInvoice.mutate(inv.id)}>
                          e-Invoice
                        </button>
                      )}
                    </td>
                  </tr>
                  {expanded === inv.id && (
                    <tr>
                      <td colSpan={8} className="bg-surface-muted/50 px-4 py-2 text-sm">
                        {(ordersQuery.data?.data.find((o) => o.id === inv.salesOrderId)?.lines ?? []).map((l, i) => (
                          <div key={l.id}>
                            {(i + 1) * 10} · {productName.get(l.productId) ?? l.productId.slice(0, 8)} · {l.quantity} × {money(l.unitPrice)} = {money(l.lineTotal)}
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
