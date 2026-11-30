import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import writeXlsxFile from 'write-excel-file/browser';
import { AlertTriangle, FileJson, FileSpreadsheet } from 'lucide-react';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { GST_STATES, buildGstr1, invoiceValue, r2, type HsnRow } from '../gst/gst';
import { loadGstContext, toGstInvoice } from '../gst/gstData';

const cell = 'border-b border-border px-2 py-1.5 text-sm';
const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const defaultMonth = () => {
  const d = new Date();
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

type ItemDet = { txval: number; rt: number; iamt?: number; camt?: number; samt?: number };
type InvRow = { inum: string; idt: string; val: number; pos?: string; itms: { itm_det: ItemDet }[] };

/**
 * GSTR-1 (outward supplies) for a tax period, built from issued FusionOS
 * invoices: B2B (registered buyers), B2CL (unregistered, inter-state above
 * ₹1 lakh), B2CS (all other unregistered) and the HSN summary split B2B/B2C.
 * Downloads the GSTN offline-tool JSON and an Excel workbook; data problems
 * (missing HSN, GSTIN, state, rate) are listed per invoice first.
 */
export function Gstr1Panel() {
  const { companyId } = useActiveCompany();
  const [month, setMonth] = useState(defaultMonth());
  const ctxQuery = useQuery({ queryKey: ['gstr1-context', companyId], queryFn: () => loadGstContext(companyId!), enabled: Boolean(companyId) });

  const result = useMemo(() => {
    const ctx = ctxQuery.data;
    if (!ctx || !ctx.gstin) return null;
    const [y, m] = month.split('-').map(Number);
    // Tax periods follow the Indian calendar month (IST).
    const start = Date.UTC(y, m - 1, 1) - 330 * 60000;
    const end = Date.UTC(y, m, 1) - 330 * 60000;
    const issued = ctx.invoices.filter((i) => i.status === 'Issued' && Date.parse(i.invoiceDate) >= start && Date.parse(i.invoiceDate) < end);
    const converted = issued.map((i) => toGstInvoice(ctx, i));
    const gstr1 = buildGstr1(converted.map((c) => c.invoice), { gstin: ctx.gstin, period: `${String(m).padStart(2, '0')}${y}` });
    const supplierState = ctx.gstin.slice(0, 2);
    const totals = converted.reduce(
      (a, c) => ({ value: a.value + invoiceValue(c.invoice, supplierState), taxable: a.taxable + c.invoice.lines.reduce((s, l) => s + l.taxable, 0) }),
      { value: 0, taxable: 0 },
    );
    return { converted, gstr1, totals, ctx };
  }, [ctxQuery.data, month]);

  if (!companyId) return null;
  if (ctxQuery.isLoading) return <p className="text-sm text-text-muted">Loading invoices…</p>;
  if (ctxQuery.data && !ctxQuery.data.gstin) {
    return (
      <Card>
        <p className="flex items-center gap-2 text-sm text-text"><AlertTriangle size={16} className="text-amber-500" /> Set a valid company GSTIN in GST setup first — GSTR-1 is filed per GSTIN.</p>
      </Card>
    );
  }
  if (!result) return null;
  const { converted, gstr1, totals, ctx } = result;

  const sumItems = (invs: InvRow[]) => invs.reduce((a, i) => {
    i.itms.forEach(({ itm_det: d }) => { a.tx += d.txval; a.i += d.iamt ?? 0; a.c += d.camt ?? 0; a.s += d.samt ?? 0; });
    a.n += 1; a.v += i.val;
    return a;
  }, { n: 0, v: 0, tx: 0, i: 0, c: 0, s: 0 });
  const b2bInv = gstr1.b2b.flatMap((g) => g.inv as InvRow[]);
  const b2clInv = gstr1.b2cl.flatMap((g) => g.inv as InvRow[]);
  const b2b = sumItems(b2bInv);
  const b2cl = sumItems(b2clInv);
  const b2cs = gstr1.b2cs.reduce((a, r) => ({ n: a.n + 1, v: 0, tx: a.tx + r.txval, i: a.i + r.iamt, c: a.c + r.camt, s: a.s + r.samt }), { n: 0, v: 0, tx: 0, i: 0, c: 0, s: 0 });
  const withWarnings = converted.filter((c) => c.warnings.length);
  const fileBase = `GSTR1_${ctx.gstin}_${gstr1.fp}`;

  const downloadJson = () => {
    const blob = new Blob([JSON.stringify(gstr1, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileBase}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadExcel = async () => {
    const head = (cols: string[]) => cols.map((value) => ({ value, fontWeight: 'bold' as const }));
    const stateName = (pos: string) => `${pos}-${GST_STATES[pos] ?? ''}`;
    const b2bRows = gstr1.b2b.flatMap((g) => (g.inv as InvRow[]).flatMap((i) => i.itms.map(({ itm_det: d }) => [g.ctin, converted.find((c) => c.invoice.number === i.inum)?.invoice.customerName ?? '', i.inum, i.idt, i.val, stateName(i.pos ?? ''), 'N', 'Regular B2B', '', d.rt, d.txval, 0])));
    const b2clRows = gstr1.b2cl.flatMap((g) => (g.inv as InvRow[]).flatMap((i) => i.itms.map(({ itm_det: d }) => [i.inum, i.idt, i.val, stateName(g.pos), '', d.rt, d.txval, 0, ''])));
    const b2csRows = gstr1.b2cs.map((r) => ['OE', stateName(r.pos), '', r.rt, r.txval, 0, '']);
    const hsnRows = (rows: HsnRow[]) => rows.map((r) => [r.hsn_sc, r.desc, r.uqc, r.qty, r2(Number(r.txval) + Number(r.iamt) + Number(r.camt) + Number(r.samt)), r.rt, r.txval, r.iamt, r.camt, r.samt, 0]);
    const hsnHead = ['HSN', 'Description', 'UQC', 'Total Quantity', 'Total Value', 'Rate', 'Taxable Value', 'Integrated Tax Amount', 'Central Tax Amount', 'State/UT Tax Amount', 'Cess Amount'];
    await writeXlsxFile(
      [
        { sheet: 'b2b', data: [head(['GSTIN/UIN of Recipient', 'Receiver Name', 'Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Reverse Charge', 'Invoice Type', 'E-Commerce GSTIN', 'Rate', 'Taxable Value', 'Cess Amount']), ...b2bRows] },
        { sheet: 'b2cl', data: [head(['Invoice Number', 'Invoice date', 'Invoice Value', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN']), ...b2clRows] },
        { sheet: 'b2cs', data: [head(['Type', 'Place Of Supply', 'Applicable % of Tax Rate', 'Rate', 'Taxable Value', 'Cess Amount', 'E-Commerce GSTIN']), ...b2csRows] },
        { sheet: 'hsn(b2b)', data: [head(hsnHead), ...hsnRows(gstr1.hsn.hsn_b2b)] },
        { sheet: 'hsn(b2c)', data: [head(hsnHead), ...hsnRows(gstr1.hsn.hsn_b2c)] },
      ],
    ).toFile(`${fileBase}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm">
            Tax period
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-1.5" />
          </label>
          <div className="text-sm text-text-muted">
            GSTIN <span className="font-mono text-text">{ctx.gstin}</span> · {converted.length} issued invoice(s) · taxable ₹{money(totals.taxable)} · invoice value ₹{money(totals.value)}
          </div>
          <div className="ml-auto flex gap-2">
            <Button type="button" variant="secondary" onClick={downloadJson} disabled={!converted.length}><FileJson size={14} /> GSTR-1 JSON</Button>
            <Button type="button" onClick={() => void downloadExcel()} disabled={!converted.length}><FileSpreadsheet size={14} /> GSTR-1 Excel</Button>
          </div>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          Upload the JSON on the GST portal (Returns → GSTR-1 → Prepare offline → Upload) or open the Excel in the GSTN offline tool. Invoice numbers use the FusionOS document number (INV-…).
        </p>
      </Card>

      {withWarnings.length > 0 && (
        <Card>
          <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-amber-600 dark:text-amber-400"><AlertTriangle size={16} /> {withWarnings.length} invoice(s) need attention before filing</h3>
          <ul className="max-h-48 space-y-1 overflow-auto text-sm">
            {withWarnings.map((c) => (
              <li key={c.source.id}><span className="font-mono text-xs">{c.invoice.number}</span> — {c.warnings.join(' ')}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-text-muted">Fix these in Finance → GST setup, then reopen this screen.</p>
        </Card>
      )}

      <Card>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">Summary</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Section</th><th className={cell}>Records</th><th className={cell}>Taxable value</th><th className={cell}>IGST</th><th className={cell}>CGST</th><th className={cell}>SGST</th>
              </tr>
            </thead>
            <tbody>
              {([['4A · B2B invoices', b2b], ['5 · B2C large (inter-state > ₹1 lakh)', b2cl], ['7 · B2C small', b2cs]] as const).map(([label, s]) => (
                <tr key={label}>
                  <td className={cell}>{label}</td><td className={cell}>{s.n}</td><td className={cell}>{money(s.tx)}</td><td className={cell}>{money(s.i)}</td><td className={cell}>{money(s.c)}</td><td className={cell}>{money(s.s)}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className={cell}>Total</td><td className={cell}>{b2b.n + b2cl.n + b2cs.n}</td><td className={cell}>{money(b2b.tx + b2cl.tx + b2cs.tx)}</td><td className={cell}>{money(b2b.i + b2cl.i + b2cs.i)}</td><td className={cell}>{money(b2b.c + b2cl.c + b2cs.c)}</td><td className={cell}>{money(b2b.s + b2cl.s + b2cs.s)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">12 · HSN summary</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                <th className={cell}>Type</th><th className={cell}>HSN</th><th className={cell}>Description</th><th className={cell}>UQC</th><th className={cell}>Qty</th><th className={cell}>Rate</th><th className={cell}>Taxable</th><th className={cell}>IGST</th><th className={cell}>CGST</th><th className={cell}>SGST</th>
              </tr>
            </thead>
            <tbody>
              {[...gstr1.hsn.hsn_b2b.map((r) => ['B2B', r] as const), ...gstr1.hsn.hsn_b2c.map((r) => ['B2C', r] as const)].map(([t, r]) => (
                <tr key={`${t}-${r.hsn_sc}-${r.uqc}-${r.rt}`}>
                  <td className={cell}>{t}</td>
                  <td className={`${cell} font-mono text-xs ${r.hsn_sc ? '' : 'text-danger'}`}>{r.hsn_sc || 'missing'}</td>
                  <td className={cell}>{r.desc}</td><td className={cell}>{r.uqc}</td><td className={cell}>{r.qty}</td><td className={cell}>{r.rt}%</td>
                  <td className={cell}>{money(Number(r.txval))}</td><td className={cell}>{money(Number(r.iamt))}</td><td className={cell}>{money(Number(r.camt))}</td><td className={cell}>{money(Number(r.samt))}</td>
                </tr>
              ))}
              {!converted.length && (
                <tr><td colSpan={10} className="px-2 py-6 text-center text-sm text-text-muted">No issued invoices in this period.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
