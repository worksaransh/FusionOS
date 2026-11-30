import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, FileJson } from 'lucide-react';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { GST_STATES, buildEwayBill, invoiceValue, type EwbParty, type EwbTransport } from '../gst/gst';
import { loadGstContext, toGstInvoice } from '../gst/gstData';

const input = 'w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm';
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const emptyParty = (): EwbParty => ({ gstin: null, name: '', address: '', place: '', pincode: '', stateCode: '' });

/**
 * E-way bill JSON for one issued invoice, in the bulk-generation format of
 * ewaybillgst.gov.in (Generate → Bulk). Parties and items come from the
 * invoice and GST setup; addresses, pincodes, distance and vehicle are
 * entered here because FusionOS does not store them yet.
 */
export function EwayBillPanel() {
  const { companyId } = useActiveCompany();
  const ctxQuery = useQuery({ queryKey: ['gstr1-context', companyId], queryFn: () => loadGstContext(companyId!), enabled: Boolean(companyId) });
  const [invoiceId, setInvoiceId] = useState('');
  const [from, setFrom] = useState<EwbParty>(emptyParty());
  const [to, setTo] = useState<EwbParty>(emptyParty());
  const [t, setT] = useState<EwbTransport>({ mode: '1', distanceKm: 0, transporterId: '', transporterName: '', vehicleNo: '' });
  const [error, setError] = useState<string | null>(null);

  const ctx = ctxQuery.data;
  const issued = useMemo(() => (ctx?.invoices ?? []).filter((i) => i.status === 'Issued').sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate)), [ctx]);
  const converted = ctx && invoiceId ? toGstInvoice(ctx, issued.find((i) => i.id === invoiceId)!) : null;

  if (!companyId) return null;
  if (ctxQuery.isLoading) return <p className="text-sm text-text-muted">Loading invoices…</p>;
  if (ctx && !ctx.gstin) {
    return <Card><p className="flex items-center gap-2 text-sm"><AlertTriangle size={16} className="text-amber-500" /> Set a valid company GSTIN in GST setup first.</p></Card>;
  }

  const pick = (id: string) => {
    setInvoiceId(id);
    setError(null);
    if (!ctx || !id) return;
    const inv = issued.find((i) => i.id === id)!;
    const cust = ctx.customers.get(inv.customerId);
    setFrom((f) => ({ ...f, gstin: ctx.gstin, name: ctx.company.legalName || ctx.company.name, stateCode: ctx.gstin!.slice(0, 2) }));
    setTo((x) => ({ ...x, gstin: cust?.gstin ?? null, name: cust?.name ?? '', stateCode: cust?.gstin?.slice(0, 2) ?? cust?.stateCode ?? '' }));
  };

  const value = converted && ctx ? invoiceValue(converted.invoice, ctx.gstin!.slice(0, 2)) : 0;

  const download = () => {
    if (!converted) return;
    const missing: string[] = [];
    if (!/^\d{6}$/.test(from.pincode)) missing.push('dispatch pincode');
    if (!/^\d{6}$/.test(to.pincode)) missing.push('delivery pincode');
    if (!to.stateCode) missing.push('delivery state');
    if (!from.place || !to.place) missing.push('places');
    if (!t.distanceKm || t.distanceKm < 1 || t.distanceKm > 4000) missing.push('distance (1–4000 km)');
    if (t.mode === '1' && !/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/.test(t.vehicleNo.replace(/\s/g, '').toUpperCase())) missing.push('valid vehicle number (e.g. MH12AB1234)');
    if (converted.invoice.lines.some((l) => !l.hsn)) missing.push('HSN on every item');
    if (missing.length) return setError(`Fill in: ${missing.join(', ')}.`);
    const json = buildEwayBill(converted.invoice, from, to, t);
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EWB_${converted.invoice.number}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setError(null);
  };

  const party = (label: string, p: EwbParty, set: (p: EwbParty) => void, gstinEditable: boolean) => (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">{label}</h3>
      <input className={`${input} font-mono`} aria-label={`${label} GSTIN`} value={p.gstin ?? 'URP (unregistered)'} disabled={!gstinEditable} readOnly />
      <input className={input} aria-label={`${label} name`} placeholder="Trade name" value={p.name} onChange={(e) => set({ ...p, name: e.target.value })} />
      <input className={input} aria-label={`${label} address`} placeholder="Address" value={p.address} onChange={(e) => set({ ...p, address: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <input className={input} aria-label={`${label} place`} placeholder="City / place" value={p.place} onChange={(e) => set({ ...p, place: e.target.value })} />
        <input className={input} aria-label={`${label} pincode`} placeholder="Pincode" maxLength={6} value={p.pincode} onChange={(e) => set({ ...p, pincode: e.target.value.replace(/\D/g, '') })} />
      </div>
      <select className={input} aria-label={`${label} state`} value={p.stateCode} disabled={Boolean(p.gstin)} onChange={(e) => set({ ...p, stateCode: e.target.value })}>
        <option value="">State…</option>
        {Object.entries(GST_STATES).map(([c, n]) => <option key={c} value={c}>{c} · {n}</option>)}
      </select>
    </div>
  );

  return (
    <div className="space-y-4">
      <Card>
        <label className="flex max-w-xl flex-col gap-1 text-sm">
          Issued invoice
          <select className={input} value={invoiceId} onChange={(e) => pick(e.target.value)}>
            <option value="">Choose an invoice…</option>
            {issued.map((i) => (
              <option key={i.id} value={i.id}>
                {toGstInvoice(ctx!, i).invoice.number} · {new Date(i.invoiceDate).toLocaleDateString()} · {ctx!.customers.get(i.customerId)?.name ?? ''} · ₹{money(i.totalAmount)}
              </option>
            ))}
          </select>
        </label>
        {converted && (
          <p className="mt-2 text-sm text-text-muted">
            Invoice value incl. GST ₹{money(value)} · {converted.invoice.lines.length} item(s){value <= 50000 && ' · below ₹50,000 — an e-way bill is usually not mandatory'}
          </p>
        )}
        {converted?.warnings.map((w) => <p key={w} className="text-sm text-amber-600 dark:text-amber-400">{w}</p>)}
      </Card>

      {converted && (
        <Card>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {party('Dispatch from', from, setFrom, false)}
            {party('Deliver to', to, setTo, false)}
            <div className="space-y-2">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-text-muted">Transport</h3>
              <select className={input} aria-label="Transport mode" value={t.mode} onChange={(e) => setT({ ...t, mode: e.target.value as EwbTransport['mode'] })}>
                <option value="1">Road</option><option value="2">Rail</option><option value="3">Air</option><option value="4">Ship</option>
              </select>
              <input className={input} aria-label="Distance in km" type="number" min={1} max={4000} placeholder="Distance (km)" value={t.distanceKm || ''} onChange={(e) => setT({ ...t, distanceKm: Number(e.target.value) })} />
              <input className={`${input} uppercase`} aria-label="Vehicle number" placeholder="Vehicle no. (e.g. MH12AB1234)" value={t.vehicleNo} onChange={(e) => setT({ ...t, vehicleNo: e.target.value })} />
              <input className={`${input} font-mono uppercase`} aria-label="Transporter ID" placeholder="Transporter ID (GSTIN/TRANSIN, optional)" value={t.transporterId} onChange={(e) => setT({ ...t, transporterId: e.target.value.toUpperCase() })} />
              <input className={input} aria-label="Transporter name" placeholder="Transporter name (optional)" value={t.transporterName} onChange={(e) => setT({ ...t, transporterName: e.target.value })} />
            </div>
          </div>
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
          <Button type="button" className="mt-4" onClick={download}><FileJson size={14} /> Download e-way bill JSON</Button>
          <p className="mt-2 text-xs text-text-muted">Upload on ewaybillgst.gov.in → e-Waybill → Generate Bulk. {from.stateCode === to.stateCode ? 'Intra-state: CGST + SGST.' : 'Inter-state: IGST.'}</p>
        </Card>
      )}
    </div>
  );
}
