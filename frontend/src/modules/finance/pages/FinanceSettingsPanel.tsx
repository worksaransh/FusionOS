import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useAccountOptions } from '../../../shared/api/entityOptions';
import { useAuthStore } from '../../../shared/auth/authStore';

const optionalUuid = z.union([z.string().uuid(), z.literal('')]);

const schema = z.object({
  defaultArAccountId: optionalUuid,
  defaultSalesRevenueAccountId: optionalUuid,
  defaultApAccountId: optionalUuid,
  defaultPurchaseExpenseAccountId: optionalUuid,
  defaultSalaryExpenseAccountId: optionalUuid,
  defaultSalaryPayableAccountId: optionalUuid,
});
type FormValues = z.infer<typeof schema>;

interface FinanceSettingsDto {
  companyId: string;
  defaultArAccountId: string | null;
  defaultSalesRevenueAccountId: string | null;
  defaultApAccountId: string | null;
  defaultPurchaseExpenseAccountId: string | null;
  defaultSalaryExpenseAccountId: string | null;
  defaultSalaryPayableAccountId: string | null;
}

/**
 * Finance Settings — the default-account mapping (Phase 2 closeout,
 * 2026-07-18) InvoiceIssuedConsumer/CreditNoteIssuedConsumer/
 * PurchaseOrderGoodsReceiptCostedConsumer use to auto-post a GL entry
 * alongside the AR/AP subledger entry they already write. Leaving any of the
 * four blank keeps that consumer's subledger-only behavior — GL posting
 * turns on automatically for whichever pair (AR+Revenue, AP+Expense) gets
 * configured, no separate toggle needed.
 *
 * defaultSalaryExpenseAccountId/defaultSalaryPayableAccountId (2026-07-23)
 * are the same kind of pair for HRMS's PayrollRecordPaid event — Finance's
 * PayrollRecordPaidConsumer posts a GL entry once both are configured.
 */
export function FinanceSettingsPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const accountOptions = useAccountOptions(companyId);

  const settingsQuery = useQuery({
    queryKey: ['finance-settings', companyId],
    queryFn: () => apiClient.get<FinanceSettingsDto>(`/finance/settings?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const { control, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      defaultArAccountId: '',
      defaultSalesRevenueAccountId: '',
      defaultApAccountId: '',
      defaultPurchaseExpenseAccountId: '',
      defaultSalaryExpenseAccountId: '',
      defaultSalaryPayableAccountId: '',
    },
  });

  useEffect(() => {
    if (settingsQuery.data) {
      reset({
        defaultArAccountId: settingsQuery.data.defaultArAccountId ?? '',
        defaultSalesRevenueAccountId: settingsQuery.data.defaultSalesRevenueAccountId ?? '',
        defaultApAccountId: settingsQuery.data.defaultApAccountId ?? '',
        defaultPurchaseExpenseAccountId: settingsQuery.data.defaultPurchaseExpenseAccountId ?? '',
        defaultSalaryExpenseAccountId: settingsQuery.data.defaultSalaryExpenseAccountId ?? '',
        defaultSalaryPayableAccountId: settingsQuery.data.defaultSalaryPayableAccountId ?? '',
      });
    }
  }, [settingsQuery.data, reset]);

  const updateSettings = useMutation({
    mutationFn: (values: FormValues) =>
      apiClient.put<FinanceSettingsDto>('/finance/settings', {
        companyId,
        defaultArAccountId: values.defaultArAccountId || null,
        defaultSalesRevenueAccountId: values.defaultSalesRevenueAccountId || null,
        defaultApAccountId: values.defaultApAccountId || null,
        defaultPurchaseExpenseAccountId: values.defaultPurchaseExpenseAccountId || null,
        defaultSalaryExpenseAccountId: values.defaultSalaryExpenseAccountId || null,
        defaultSalaryPayableAccountId: values.defaultSalaryPayableAccountId || null,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['finance-settings', companyId] }),
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        for (const [field, messages] of Object.entries(error.problem.errors)) {
          setError(field as keyof FormValues, { message: messages[0] });
        }
      }
    },
  });

  const canPostJournals = useAuthStore((s) => s.hasPermission('finance.journal-entry.post'));
  const postMissing = useMutation({
    mutationFn: () =>
      apiClient.post<{ posted: number; alreadyPosted: number; totalAmount: number }>(
        `/finance/settings/post-missing-invoice-journals?companyId=${companyId}`,
        {},
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      queryClient.invalidateQueries({ queryKey: ['trial-balance'] });
    },
  });
  const accountsReady = Boolean(settingsQuery.data?.defaultArAccountId && settingsQuery.data?.defaultSalesRevenueAccountId);

  if (!companyId) return null;

  return (
    <div className="mt-8">
      <h2 className="mb-3 text-lg font-semibold text-text">Finance Settings</h2>

      <Card>
        <form noValidate onSubmit={handleSubmit((values) => updateSettings.mutate(values))} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Default AR account
            <Controller
              control={control}
              name="defaultArAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultArAccountId && <span className="text-xs text-danger">{errors.defaultArAccountId.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default sales revenue account
            <Controller
              control={control}
              name="defaultSalesRevenueAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultSalesRevenueAccountId && <span className="text-xs text-danger">{errors.defaultSalesRevenueAccountId.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default AP account
            <Controller
              control={control}
              name="defaultApAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultApAccountId && <span className="text-xs text-danger">{errors.defaultApAccountId.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default purchase expense account
            <Controller
              control={control}
              name="defaultPurchaseExpenseAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultPurchaseExpenseAccountId && <span className="text-xs text-danger">{errors.defaultPurchaseExpenseAccountId.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default salary expense account
            <Controller
              control={control}
              name="defaultSalaryExpenseAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultSalaryExpenseAccountId && <span className="text-xs text-danger">{errors.defaultSalaryExpenseAccountId.message}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default salary payable account
            <Controller
              control={control}
              name="defaultSalaryPayableAccountId"
              render={({ field }) => (
                <EntityCombobox
                  value={field.value}
                  onChange={field.onChange}
                  options={accountOptions.options}
                  isLoading={accountOptions.isLoading}
                  onSearchChange={accountOptions.onSearchChange}
                  placeholder="Search accounts…"
                />
              )}
            />
            {errors.defaultSalaryPayableAccountId && <span className="text-xs text-danger">{errors.defaultSalaryPayableAccountId.message}</span>}
          </label>

          <div className="col-span-full">
            <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save settings'}</Button>
          </div>
        </form>
        {updateSettings.isError && updateSettings.error instanceof ApiError && (
          <p role="alert" className="mt-2 text-sm text-danger">{updateSettings.error.problem.title}</p>
        )}
      </Card>

      {canPostJournals && (
        <Card className="mt-4">
          <h3 className="text-sm font-semibold text-text">Invoices issued before these accounts were set</h3>
          <p className="mt-1 text-sm text-text-muted">
            Invoices issued while the receivables or sales revenue account was blank are in Receivables but have no
            journal entry, so they are missing from the trial balance. This posts them now. Invoices that already have
            their journal are skipped.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" disabled={!accountsReady || postMissing.isPending} onClick={() => postMissing.mutate()}>
              {postMissing.isPending ? 'Posting…' : 'Post missing invoice journals'}
            </Button>
            {!accountsReady && <span className="text-xs text-text-muted">Save the receivables and sales revenue accounts first.</span>}
            {postMissing.isSuccess && (
              <span role="status" className="text-sm text-text">
                Posted {postMissing.data.posted} invoice journals ({postMissing.data.totalAmount.toFixed(2)}); {postMissing.data.alreadyPosted} already had one.
              </span>
            )}
            {postMissing.isError && (
              <span role="alert" className="text-sm text-danger">
                {postMissing.error instanceof ApiError ? Object.values(postMissing.error.problem.errors ?? {}).flat()[0] ?? postMissing.error.problem.title : 'Could not post the journals.'}
              </span>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
