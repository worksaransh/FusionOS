import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { GST_SLABS, GST_STATES, isValidHsn, validateGstin } from '../gst/gst';
import { fetchAll, loadTaxRates, type CompanyDto, type CustomerDto, type ProductDto, type SupplierDto } from '../gst/gstData';

type Tab = 'customers' | 'suppliers' | 'products';
const cell = 'border-b border-border px-2 py-1.5 text-sm align-top';
const input = 'rounded-md border border-border bg-surface px-2 py-1 text-sm';

/**
 * GST setup: everything GSTR-1 and e-way bills need — your GSTIN, the GST
 * rate slabs, each customer's / supplier's GSTIN (or state when
 * unregistered) and each product's HSN code. Shows a readiness checklist and
 * validates GSTINs (format + check digit) before saving.
 */
export function GstSetupPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('customers');
  const [edits, setEdits] = useState<Record<string, { gstin?: string; state?: string; hsn?: string }>>({});
  const [companyGstin, setCompanyGstin] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ['gst-setup', companyId],
    enabled: Boolean(companyId),
    queryFn: async () => {
      const [company, customers, suppliers, products, rates] = await Promise.all([
        apiClient.get<CompanyDto>(`/core/companies/${companyId}`),
        fetchAll<CustomerDto>(`/sales/customers?companyId=${companyId}`),
        fetchAll<SupplierDto>(`/procurement/suppliers?companyId=${companyId}`),
        fetchAll<ProductDto>(`/inventory/products?companyId=${companyId}`),
        loadTaxRates(companyId),
      ]);
      return { company, customers, suppliers, products, rates };
    },
  });

  if (!companyId) return null;
  const d = q.data;
  const fail = (e: unknown) => setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Failed.' });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['gst-setup', companyId] });

  const gstinValue = companyGstin ?? d?.company.taxId ?? '';
  const companyGstinError = gstinValue ? validateGstin(gstinValue) : 'Not set';
  const activeCustomers = d?.customers.filter((c) => c.isActive) ?? [];
  const activeSuppliers = d?.suppliers.filter((s) => s.isActive) ?? [];
  const activeProducts = d?.products.filter((p) => p.isActive) ?? [];
  const gstSlabsPresent = new Set((d?.rates ?? []).filter((r) => r.gstComponent && r.gstComponent !== 'NotApplicable').map((r) => Number(r.percentage)));
  const checks = [
    { ok: !companyGstinError, label: 'Your company GSTIN', detail: companyGstinError ?? gstinValue },
    { ok: GST_SLABS.filter((s) => s > 0 && s < 40).every((s) => gstSlabsPresent.has(s)), label: 'GST rate slabs (5/12/18/28 % …)', detail: `${gstSlabsPresent.size} GST rate(s) set up` },
    { ok: activeCustomers.every((c) => c.gstin || c.stateCode), label: 'Customers have GSTIN or state', detail: `${activeCustomers.filter((c) => !c.gstin && !c.stateCode).length} missing` },
    { ok: activeProducts.every((p) => p.hsnCode), label: 'Products have HSN codes', detail: `${activeProducts.filter((p) => !p.hsnCode).length} missing` },
    { ok: activeSuppliers.every((s) => s.gstin || s.stateCode), label: 'Suppliers have GSTIN or state', detail: `${activeSuppliers.filter((s) => !s.gstin && !s.stateCode).length} missing` },
  ];

  const saveCompanyGstin = async () => {
    if (!d) return;
    const err = validateGstin(gstinValue);
    if (err) return setMessage({ kind: 'error', text: err });
    setBusy(true);
    try {
      await apiClient.put(`/core/companies/${companyId}`, { name: d.company.name, legalName: d.company.legalName, taxId: gstinValue.trim().toUpperCase() });
      setMessage({ kind: 'ok', text: 'Company GSTIN saved.' });
      setCompanyGstin(null);
      refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const createSlabs = async () => {
    setBusy(true);
    try {
      const jurisdictions = await fetchAll<{ id: string; code: string }>(`/finance/tax-jurisdictions?companyId=${companyId}`);
      let j = jurisdictions.find((x) => x.code === 'IN-GST');
      if (!j) j = await apiClient.post<{ id: string; code: string }>('/finance/tax-jurisdictions', { companyId, code: 'IN-GST', name: 'India GST' });
      let created = 0;
      for (const slab of GST_SLABS) {
        if (gstSlabsPresent.has(slab)) continue;
        await apiClient.post('/finance/tax-rates', { companyId, taxJurisdictionId: j.id, code: `GST-${String(slab).replace('.', '_')}`, name: `GST ${slab}%`, percentage: slab, gstComponent: 'IGST' });
        created++;
      }
      setMessage({ kind: 'ok', text: created ? `${created} GST rate slab(s) created. Pick them on invoice lines.` : 'All GST slabs already exist.' });
      refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const saveParties = async (kind: 'customers' | 'suppliers') => {
    const list = kind === 'customers' ? activeCustomers : activeSuppliers;
    const changed = list.filter((x) => edits[x.id]);
    for (const x of changed) {
      const e = edits[x.id];
      const g = (e.gstin ?? x.gstin ?? '').trim();
      if (g && validateGstin(g)) return setMessage({ kind: 'error', text: `${x.code}: ${validateGstin(g)}` });
    }
    setBusy(true);
    try {
      for (const x of changed) {
        const e = edits[x.id];
        await apiClient.put(`/${kind === 'customers' ? 'sales/customers' : 'procurement/suppliers'}/${x.id}/gst`, {
          companyId,
          gstin: (e.gstin ?? x.gstin ?? '').trim() || null,
          stateCode: (e.state ?? x.stateCode ?? '') || null,
        });
      }
      setEdits({});
      setMessage({ kind: 'ok', text: `${changed.length} ${kind} updated.` });
      refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const saveHsn = async (items: { productId: string; hsnCode: string | null }[]) => {
    const bad = items.find((i) => i.hsnCode && !isValidHsn(i.hsnCode));
    if (bad) return setMessage({ kind: 'error', text: `HSN "${bad.hsnCode}" must be 4, 6 or 8 digits.` });
    if (!items.length) return setMessage({ kind: 'ok', text: 'Nothing to save.' });
    setBusy(true);
    try {
      await apiClient.put('/inventory/products/hsn', { companyId, items });
      setEdits({});
      setMessage({ kind: 'ok', text: `HSN saved for ${items.length} product(s).` });
      refresh();
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const fillHsnFromDescription = () => {
    const items = activeProducts
      .filter((p) => !p.hsnCode)
      .map((p) => ({ productId: p.id, hsnCode: /HSN\s*(\d{4}(?:\d{2}){0,2})\b/i.exec(p.description ?? '')?.[1] ?? null }))
      .filter((i) => i.hsnCode);
    void saveHsn(items);
  };

  const setEdit = (id: string, patch: { gstin?: string; state?: string; hsn?: string }) => setEdits((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  const partyTable = (kind: 'customers' | 'suppliers') => {
    const list = kind === 'customers' ? activeCustomers : activeSuppliers;
    return (
      <>
        <div className="max-h-[440px] overflow-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead className="sticky top-0 bg-surface">
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Code</th><th className={cell}>Name</th><th className={cell}>GSTIN</th><th className={cell}>State (if unregistered)</th><th className={cell}>Type</th>
              </tr>
            </thead>
            <tbody>
              {list.map((x) => {
                const e = edits[x.id] ?? {};
                const g = e.gstin ?? x.gstin ?? '';
                const err = g ? validateGstin(g) : null;
                return (
                  <tr key={x.id}>
                    <td className={`${cell} font-mono text-xs`}>{x.code}</td>
                    <td className={cell}>{x.name}</td>
                    <td className={cell}>
                      <input aria-label={`GSTIN for ${x.code}`} className={`${input} w-44 font-mono uppercase ${err ? 'border-danger' : ''}`} value={g} onChange={(ev) => setEdit(x.id, { gstin: ev.target.value })} placeholder="15-character GSTIN" />
                      {err && <div className="text-xs text-danger">{err}</div>}
                    </td>
                    <td className={cell}>
                      <select aria-label={`State for ${x.code}`} className={input} disabled={Boolean(g && !err)} value={g && !err ? g.slice(0, 2).toUpperCase() : e.state ?? x.stateCode ?? ''} onChange={(ev) => setEdit(x.id, { state: ev.target.value })}>
                        <option value="">—</option>
                        {Object.entries(GST_STATES).map(([code, name]) => <option key={code} value={code}>{code} · {name}</option>)}
                      </select>
                    </td>
                    <td className={`${cell} text-xs`}>{g && !err ? 'Registered (B2B)' : (e.state ?? x.stateCode) ? 'Unregistered (B2C)' : <span className="text-danger">Missing</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Button type="button" className="mt-3" disabled={busy || !list.some((x) => edits[x.id])} onClick={() => void saveParties(kind)}>
          Save {list.filter((x) => edits[x.id]).length} change(s)
        </Button>
      </>
    );
  };

  return (
    <div className="space-y-4">
      {message && <p className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

      <Card>
        <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-text-muted">GST readiness</h3>
        <ul className="space-y-1.5 text-sm">
          {checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2">
              {c.ok ? <CheckCircle2 size={16} className="mt-0.5 text-success" /> : <AlertTriangle size={16} className="mt-0.5 text-amber-500" />}
              <span><span className="font-medium text-text">{c.label}</span> <span className="text-text-muted">— {c.detail}</span></span>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-text-muted">Your GSTIN</h3>
            <div className="flex gap-2">
              <input aria-label="Company GSTIN" className={`${input} w-52 font-mono uppercase`} value={gstinValue} onChange={(e) => setCompanyGstin(e.target.value)} placeholder="e.g. 27AAPFU0939F1ZV" />
              <Button type="button" onClick={() => void saveCompanyGstin()} disabled={busy}>Save</Button>
            </div>
            {gstinValue && companyGstinError && <p className="mt-1 text-xs text-danger">{companyGstinError}</p>}
            {gstinValue && !companyGstinError && <p className="mt-1 text-xs text-text-muted">State: {GST_STATES[gstinValue.slice(0, 2)]}</p>}
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-text-muted">GST rate slabs</h3>
            <p className="mb-2 text-sm text-text-muted">Creates the India GST jurisdiction with 0 / 0.25 / 3 / 5 / 12 / 18 / 28 / 40 % rates used on invoice lines.</p>
            <Button type="button" variant="secondary" onClick={() => void createSlabs()} disabled={busy}>Create standard GST slabs</Button>
          </div>
        </div>
      </Card>

      <Card>
        <div className="mb-3 flex flex-wrap gap-2">
          {(['customers', 'suppliers', 'products'] as Tab[]).map((t) => (
            <button key={t} type="button" onClick={() => { setTab(t); setEdits({}); }} className={`rounded-full border px-3 py-1 text-sm ${tab === t ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-text-muted'}`}>
              {t === 'customers' ? 'Customer GSTIN' : t === 'suppliers' ? 'Supplier GSTIN' : 'Product HSN'}
            </button>
          ))}
        </div>
        {q.isLoading && <p className="text-sm text-text-muted">Loading…</p>}
        {d && tab !== 'products' && partyTable(tab)}
        {d && tab === 'products' && (
          <>
            <div className="max-h-[440px] overflow-auto">
              <table className="w-full min-w-[600px] border-collapse text-left">
                <thead className="sticky top-0 bg-surface">
                  <tr className="bg-surface-muted text-xs uppercase text-text-muted"><th className={cell}>SKU</th><th className={cell}>Product</th><th className={cell}>Unit</th><th className={cell}>HSN / SAC</th></tr>
                </thead>
                <tbody>
                  {activeProducts.map((p) => {
                    const v = edits[p.id]?.hsn ?? p.hsnCode ?? '';
                    return (
                      <tr key={p.id}>
                        <td className={`${cell} font-mono text-xs`}>{p.sku}</td>
                        <td className={cell}>{p.name}</td>
                        <td className={cell}>{p.unitOfMeasure}</td>
                        <td className={cell}>
                          <input aria-label={`HSN for ${p.sku}`} className={`${input} w-32 font-mono ${v && !isValidHsn(v) ? 'border-danger' : ''}`} value={v} onChange={(e) => setEdit(p.id, { hsn: e.target.value.replace(/\D/g, '') })} placeholder="4/6/8 digits" />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" disabled={busy || !Object.keys(edits).length} onClick={() => void saveHsn(Object.entries(edits).map(([productId, e]) => ({ productId, hsnCode: e.hsn || null })))}>
                Save {Object.keys(edits).length} HSN change(s)
              </Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={fillHsnFromDescription}>Fill missing HSN from descriptions (SAP import)</Button>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
