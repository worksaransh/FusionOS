import { useState } from 'react';
import { Controller, FormProvider, useFieldArray, useForm, useFormContext, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { ActivityTimelinePanel } from '../../../shared/ui/ActivityTimelinePanel';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { DataTable } from '../../../shared/ui/DataTable';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useProductOptions, useSupplierOptions, useTaxJurisdictionOptions, useTaxRateOptions } from '../../../shared/api/entityOptions';
import type { PagedResult } from '../../../shared/api/types';

const lineSchema = z.object({
  productId: z.string().uuid('Pick a product'),
  quantity: z.string().refine((v) => Number(v) > 0, 'Quantity must be greater than zero'),
  unitPrice: z.string().refine((v) => Number(v) >= 0, 'Unit price cannot be negative'),
  taxJurisdictionId: z.string().optional(),
  taxRateId: z.string().optional(),
  taxAmount: z.string().optional(),
});

const schema = z.object({
  supplierId: z.string().uuid('Pick a supplier'),
  lines: z.array(lineSchema).min(1, 'At least one line is required'),
});
type FormValues = z.infer<typeof schema>;

const EMPTY_LINE = { productId: '', quantity: '1', unitPrice: '0', taxJurisdictionId: '', taxRateId: '', taxAmount: '0' };

interface PurchaseOrderLineDto {
  id: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  taxRateId: string | null;
  taxAmount: number;
}

interface PurchaseOrderDto {
  id: string;
  supplierId: string;
  status: string;
  orderDate: string;
  totalAmount: number;
  lines: PurchaseOrderLineDto[];
}

interface LineTaxResultDto {
  netAmount: number;
  taxRateId: string;
  taxRateCode: string;
  percentage: number;
  taxAmount: number;
  grossAmount: number;
}

/**
 * Purchase Orders — next slice after Supplier (05_MODULE_ROADMAP.md Phase 1).
 * Supplier and each line's Product are picked via the shared EntityCombobox.
 *
 * Tax (Phase 2 closeout, 2026-07-18): each line optionally picks a tax
 * jurisdiction then a rate within it, and a "Calculate tax" button calls
 * Finance's CalculateLineTaxQuery (previously wired end-to-end in the schema
 * but never actually invoked by any UI) to fill in the line's tax amount —
 * mirrors InvoicesPanel's identical addition.
 */
export function PurchaseOrdersPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  const supplierOptions = useSupplierOptions(companyId);
  const productOptions = useProductOptions(companyId);

  const formMethods = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { supplierId: '', lines: [EMPTY_LINE] },
  });
  const { control, handleSubmit, reset, formState: { errors, isSubmitting } } = formMethods;
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });

  const ordersQuery = useQuery({
    queryKey: ['purchase-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<PurchaseOrderDto>>(`/procurement/purchase-orders?companyId=${companyId}&page=1&pageSize=25`),
    enabled: Boolean(companyId),
  });

  const createOrder = useMutation({
    mutationFn: (values: FormValues) =>
      apiClient.post<PurchaseOrderDto>('/procurement/purchase-orders', {
        companyId,
        supplierId: values.supplierId,
        lines: values.lines.map((l) => ({
          productId: l.productId,
          quantity: Number(l.quantity),
          unitPrice: Number(l.unitPrice),
          taxRateId: l.taxRateId || null,
          taxAmount: Number(l.taxAmount || 0),
        })),
      }),
    onSuccess: () => {
      reset({ supplierId: '', lines: [EMPTY_LINE] });
      queryClient.invalidateQueries({ queryKey: ['purchase-orders', companyId] });
    },
  });

  const approveOrder = useMutation({
    mutationFn: (id: string) => apiClient.post(`/procurement/purchase-orders/${id}/approve?companyId=${companyId}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders', companyId] }),
  });

  // Submit into Core's generic multi-step Approval workflow engine
  // (2026-07-22) — an additive alternative next to the direct "Approve"
  // action above, which keeps working exactly as before for whatever still
  // calls it directly. Once submitted, the order moves to PendingApproval and
  // is decided from Core's own Approvals page (linked below) rather than a
  // duplicate approvals UI here.
  const submitForApproval = useMutation({
    mutationFn: (id: string) => apiClient.post(`/procurement/purchase-orders/${id}/submit-for-approval?companyId=${companyId}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders', companyId] }),
  });

  // Cancel/Reject (Phase 10 remediation, 2026-07-27) — Cancel voids an order
  // the business no longer wants before it's complete; Reject is the direct,
  // manual counterpart to the approval-engine's own rejection path. Both are
  // destructive/terminal, so confirm before firing, same weight as other
  // terminal actions in this codebase.
  const cancelOrder = useMutation({
    mutationFn: (id: string) => apiClient.post(`/procurement/purchase-orders/${id}/cancel?companyId=${companyId}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders', companyId] }),
  });

  const rejectOrder = useMutation({
    mutationFn: (id: string) => apiClient.post(`/procurement/purchase-orders/${id}/reject?companyId=${companyId}`, {}),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchase-orders', companyId] }),
  });

  if (!companyId) return null;

  return (
    <div className="mt-8">
      <h2 className="mb-3 text-lg font-semibold text-text">Purchase Orders</h2>

      <Card className="mb-6">
        <FormProvider {...formMethods}>
          <form noValidate onSubmit={handleSubmit((values) => createOrder.mutate(values))} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-sm">
              Supplier
              <Controller
                control={control}
                name="supplierId"
                render={({ field }) => (
                  <EntityCombobox
                    className="w-96"
                    value={field.value}
                    onChange={field.onChange}
                    options={supplierOptions.options}
                    isLoading={supplierOptions.isLoading}
                    onSearchChange={supplierOptions.onSearchChange}
                    placeholder="Search suppliers…"
                  />
                )}
              />
              {errors.supplierId && <span className="text-xs text-danger">{errors.supplierId.message}</span>}
            </label>

            <div className="flex flex-col gap-2">
              {fields.map((field, index) => (
                <PurchaseOrderLineFields
                  key={field.id}
                  index={index}
                  companyId={companyId}
                  productOptions={productOptions}
                  onRemove={() => remove(index)}
                  removeDisabled={fields.length === 1}
                />
              ))}
              {errors.lines && typeof errors.lines.message === 'string' && (
                <span className="text-xs text-danger">{errors.lines.message}</span>
              )}
              <Button type="button" variant="secondary" onClick={() => append(EMPTY_LINE)} className="w-fit">
                <Plus size={16} className="mr-1" /> Add line
              </Button>
            </div>

            <Button type="submit" disabled={isSubmitting} className="w-fit">
              {isSubmitting ? 'Creating…' : 'Create purchase order'}
            </Button>
          </form>
        </FormProvider>
      </Card>

      {ordersQuery.data && (
        <Card>
          <DataTable
            columns={[
              { header: 'Order date', render: (order: PurchaseOrderDto) => new Date(order.orderDate).toLocaleDateString() },
              { header: 'Status', render: (order: PurchaseOrderDto) => order.status },
              { header: 'Lines', render: (order: PurchaseOrderDto) => order.lines.length },
              { header: 'Total', render: (order: PurchaseOrderDto) => order.totalAmount.toLocaleString() },
              {
                header: '',
                render: (order: PurchaseOrderDto) => {
                  const cancellable = order.status === 'Draft' || order.status === 'PendingApproval' || order.status === 'Approved';
                  const rejectable = order.status === 'Draft' || order.status === 'PendingApproval';
                  return (
                    <div className="flex flex-wrap gap-2">
                      {order.status === 'Draft' && (
                        <Button
                          variant="secondary"
                          onClick={() => submitForApproval.mutate(order.id)}
                          disabled={submitForApproval.isPending || order.totalAmount <= 0}
                          title={order.totalAmount <= 0 ? 'Add prices first: a zero-value order cannot be submitted' : undefined}
                        >
                          Submit for approval
                        </Button>
                      )}
                      {order.status === 'PendingApproval' && (
                        <>
                          <Button
                            variant="secondary"
                            onClick={() => approveOrder.mutate(order.id)}
                            disabled={approveOrder.isPending}
                            title="Someone other than the person who created the order must approve it"
                          >
                            Approve
                          </Button>
                          <Link to="/core/approvals" className="text-sm text-primary underline">
                            View in Approvals
                          </Link>
                        </>
                      )}
                      {rejectable && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (window.confirm('Reject this purchase order? This cannot be undone.')) rejectOrder.mutate(order.id);
                          }}
                          disabled={rejectOrder.isPending}
                        >
                          Reject
                        </Button>
                      )}
                      {cancellable && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (window.confirm('Cancel this purchase order? This cannot be undone.')) cancelOrder.mutate(order.id);
                          }}
                          disabled={cancelOrder.isPending}
                        >
                          Cancel
                        </Button>
                      )}
                    </div>
                  );
                },
              },
              {
                header: '',
                render: (order: PurchaseOrderDto) => (
                  <Button
                    variant="secondary"
                    onClick={() => setExpandedOrderId(expandedOrderId === order.id ? null : order.id)}
                  >
                    {expandedOrderId === order.id ? 'Hide activity' : 'Activity'}
                  </Button>
                ),
              },
            ]}
            rows={ordersQuery.data.data}
            isLoading={ordersQuery.isLoading}
            emptyMessage="No purchase orders yet."
            rowKey={(order) => order.id}
          />
        </Card>
      )}
      {expandedOrderId && <ActivityTimelinePanel entityType="PurchaseOrder" entityId={expandedOrderId} />}
      {[approveOrder, submitForApproval].map((m, i) =>
        m.isError ? (
          <p key={i} role="alert" className="mt-2 text-sm text-danger">
            {m.error instanceof ApiError ? m.error.problem.detail ?? m.error.problem.title : 'That action failed.'}
          </p>
        ) : null,
      )}
      {createOrder.isError && createOrder.error instanceof ApiError && (
        <p role="alert" className="mt-2 text-sm text-danger">{createOrder.error.problem.title}</p>
      )}
    </div>
  );
}

interface PurchaseOrderLineFieldsProps {
  index: number;
  companyId: string;
  productOptions: ReturnType<typeof useProductOptions>;
  onRemove: () => void;
  removeDisabled: boolean;
}

/** One PO line's fields, including its own tax jurisdiction/rate pickers and "Calculate tax" action — mirrors InvoicesPanel's InvoiceLineFields exactly. */
function PurchaseOrderLineFields({ index, companyId, productOptions, onRemove, removeDisabled }: PurchaseOrderLineFieldsProps) {
  const { control, setValue } = useFormContext<FormValues>();
  const taxJurisdictionId = useWatch({ control, name: `lines.${index}.taxJurisdictionId` });
  const taxRateId = useWatch({ control, name: `lines.${index}.taxRateId` });
  const quantity = useWatch({ control, name: `lines.${index}.quantity` });
  const unitPrice = useWatch({ control, name: `lines.${index}.unitPrice` });

  const taxJurisdictionOptions = useTaxJurisdictionOptions(companyId);
  const taxRateOptions = useTaxRateOptions(companyId, taxJurisdictionId || undefined);

  const calculateTax = useMutation({
    mutationFn: () => {
      const netAmount = Number(quantity) * Number(unitPrice);
      return apiClient.get<LineTaxResultDto>(`/finance/tax-rates/calculate-line-tax?companyId=${companyId}&taxRateId=${taxRateId}&netAmount=${netAmount}`);
    },
    onSuccess: (result) => setValue(`lines.${index}.taxAmount`, String(result.taxAmount)),
  });

  return (
    <div className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2">
      <label className="flex flex-col gap-1 text-sm">
        Product
        <Controller
          control={control}
          name={`lines.${index}.productId`}
          render={({ field: lineField }) => (
            <EntityCombobox
              className="w-64"
              value={lineField.value}
              onChange={lineField.onChange}
              options={productOptions.options}
              isLoading={productOptions.isLoading}
              onSearchChange={productOptions.onSearchChange}
              placeholder="Search products…"
            />
          )}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Quantity
        <Controller
          control={control}
          name={`lines.${index}.quantity`}
          render={({ field: lineField }) => (
            <input className="w-20 rounded-md border border-border bg-surface px-2 py-1.5" {...lineField} />
          )}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Unit price
        <Controller
          control={control}
          name={`lines.${index}.unitPrice`}
          render={({ field: lineField }) => (
            <input className="w-24 rounded-md border border-border bg-surface px-2 py-1.5" {...lineField} />
          )}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Tax jurisdiction
        <Controller
          control={control}
          name={`lines.${index}.taxJurisdictionId`}
          render={({ field: lineField }) => (
            <EntityCombobox
              className="w-48"
              value={lineField.value ?? ''}
              onChange={(value) => {
                lineField.onChange(value);
                setValue(`lines.${index}.taxRateId`, '');
              }}
              options={taxJurisdictionOptions.options}
              isLoading={taxJurisdictionOptions.isLoading}
              onSearchChange={taxJurisdictionOptions.onSearchChange}
              placeholder="Optional…"
            />
          )}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Tax rate
        <Controller
          control={control}
          name={`lines.${index}.taxRateId`}
          render={({ field: lineField }) => (
            <EntityCombobox
              className="w-48"
              value={lineField.value ?? ''}
              onChange={lineField.onChange}
              options={taxRateOptions.options}
              isLoading={taxRateOptions.isLoading}
              placeholder={taxJurisdictionId ? 'Pick a rate…' : 'Pick a jurisdiction first'}
            />
          )}
        />
      </label>
      <Button type="button" variant="secondary" disabled={!taxRateId || calculateTax.isPending} onClick={() => calculateTax.mutate()}>
        {calculateTax.isPending ? 'Calculating…' : 'Calculate tax'}
      </Button>
      <label className="flex flex-col gap-1 text-sm">
        Tax amount
        <Controller
          control={control}
          name={`lines.${index}.taxAmount`}
          render={({ field: lineField }) => (
            <input className="w-24 rounded-md border border-border bg-surface px-2 py-1.5" {...lineField} readOnly />
          )}
        />
      </label>
      <Button type="button" variant="secondary" onClick={onRemove} disabled={removeDisabled}>
        <Trash2 size={16} />
      </Button>
    </div>
  );
}
