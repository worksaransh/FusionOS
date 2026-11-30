/**
 * Indian GST helpers for GSTR-1 and e-way bill generation. Mirrors the
 * backend's FusionOS.SharedKernel.Gst.IndianGst (state codes, GSTIN check
 * digit) so screens can validate before saving.
 *
 * Tax split rule: supplier state == place of supply → CGST + SGST (half
 * each), otherwise IGST. Invoice lines carry one combined GST rate.
 */

export const GST_STATES: Record<string, string> = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh', '97': 'Other Territory',
};

/** Standard GST slabs (combined rate). */
export const GST_SLABS = [0, 0.25, 3, 5, 12, 18, 28, 40];

const CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function gstinCheckDigit(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARSET.indexOf(first14[i]);
    if (v < 0) return '?';
    const p = v * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(p / 36) + (p % 36);
  }
  return CHARSET[(36 - (sum % 36)) % 36];
}

export const normalizeGstin = (g: string | null | undefined) => (g ?? '').trim().toUpperCase().replace(/\s/g, '');

/** Null when valid, otherwise why not (same rules as the server). */
export function validateGstin(raw: string | null | undefined): string | null {
  const g = normalizeGstin(raw);
  if (g.length !== 15) return 'GSTIN must be 15 characters.';
  if (!/^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]Z[0-9A-Z]$/.test(g)) return 'GSTIN format is invalid (e.g. 07AABCS1234F1Z5).';
  if (!GST_STATES[g.slice(0, 2)]) return `State code ${g.slice(0, 2)} is not a GST state.`;
  if (gstinCheckDigit(g.slice(0, 14)) !== g[14]) return 'Check digit does not match — re-check the GSTIN.';
  return null;
}

export const isValidHsn = (h: string | null | undefined) => /^(\d{4}|\d{6}|\d{8})$/.test((h ?? '').trim());

/** FusionOS unit → GSTN Unit Quantity Code (UQC). */
export const UQC: Record<string, string> = {
  PCS: 'NOS', NOS: 'NOS', EA: 'NOS', KG: 'KGS', GM: 'GMS', TON: 'TON', MTR: 'MTR', CM: 'CMS', MM: 'MMS', KM: 'KME',
  SQM: 'SQM', CBM: 'CBM', LTR: 'LTR', ML: 'MLT', BOX: 'BOX', CTN: 'CTN', PACK: 'PAC', ROLL: 'ROL', SET: 'SET',
  PAIR: 'PRS', DOZ: 'DOZ', BAG: 'BAG', BTL: 'BTL', REAM: 'OTH',
};
export const uqcOf = (unit: string) => UQC[unit?.toUpperCase()] ?? 'OTH';

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Combined GST rate of a line: from its tax-rate master, else derived from amounts and snapped to a slab. */
export function lineRate(taxable: number, taxAmount: number, masterRate: number | null): number {
  if (masterRate != null) return masterRate;
  if (!taxable || !taxAmount) return 0;
  const raw = (taxAmount / taxable) * 100;
  return GST_SLABS.reduce((best, s) => (Math.abs(s - raw) < Math.abs(best - raw) ? s : best), 0);
}

export function splitTax(taxable: number, rate: number, intraState: boolean) {
  // CGST and SGST are each levied at half the rate and rounded on their own (GST practice).
  if (intraState) {
    const half = r2((taxable * rate) / 200);
    return { iamt: 0, camt: half, samt: half };
  }
  return { iamt: r2((taxable * rate) / 100), camt: 0, samt: 0 };
}

export interface GstInvoiceLine {
  hsn: string;
  description: string;
  uqc: string;
  quantity: number;
  taxable: number;
  rate: number;
}

export interface GstInvoice {
  number: string;
  date: string; // ISO
  customerName: string;
  customerGstin: string | null;
  pos: string; // 2-digit place of supply
  lines: GstInvoiceLine[];
}

export interface HsnRow { num?: number; hsn_sc: string; desc: string; uqc: string; qty: number; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }

export interface Gstr1Options {
  gstin: string;
  period: string; // MMYYYY
  /** B2C large threshold (₹1,00,000 for inter-state invoices since Aug 2024). */
  b2clThreshold?: number;
}

const ddmmyyyy = (iso: string) => {
  const d = new Date(iso);
  // GST dates are Indian calendar dates.
  const ist = new Date(d.getTime() + 330 * 60000);
  return `${String(ist.getUTCDate()).padStart(2, '0')}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${ist.getUTCFullYear()}`;
};

export function invoiceValue(inv: GstInvoice, supplierState: string) {
  return r2(inv.lines.reduce((s, l) => {
    const t = splitTax(l.taxable, l.rate, inv.pos === supplierState);
    return s + l.taxable + t.iamt + t.camt + t.samt;
  }, 0));
}

/** GSTR-1 (b2b, b2cl, b2cs, hsn) in the GSTN offline-tool JSON shape. */
export function buildGstr1(invoices: GstInvoice[], opts: Gstr1Options) {
  const supplierState = opts.gstin.slice(0, 2);
  const threshold = opts.b2clThreshold ?? 100000;
  const b2b = new Map<string, unknown[]>();
  const b2cl = new Map<string, unknown[]>();
  const b2cs = new Map<string, { sply_ty: string; pos: string; typ: string; rt: number; txval: number; iamt: number; camt: number; samt: number; csamt: number }>();
  const hsnB2b = new Map<string, HsnRow>();
  const hsnB2c = new Map<string, HsnRow>();

  const itemsByRate = (inv: GstInvoice, intra: boolean) => {
    const byRate = new Map<number, number>();
    inv.lines.forEach((l) => byRate.set(l.rate, (byRate.get(l.rate) ?? 0) + l.taxable));
    return [...byRate.entries()].sort((a, b) => a[0] - b[0]).map(([rt, tx], i) => {
      const t = splitTax(tx, rt, intra);
      return { num: i + 1, itm_det: { txval: r2(tx), rt, ...(intra ? { camt: t.camt, samt: t.samt } : { iamt: t.iamt }), csamt: 0 } };
    });
  };

  for (const inv of invoices) {
    const intra = inv.pos === supplierState;
    const val = invoiceValue(inv, supplierState);
    const registered = Boolean(inv.customerGstin);
    if (registered) {
      const list = b2b.get(inv.customerGstin!) ?? [];
      list.push({ inum: inv.number, idt: ddmmyyyy(inv.date), val, pos: inv.pos, rchrg: 'N', inv_typ: 'R', itms: itemsByRate(inv, intra) });
      b2b.set(inv.customerGstin!, list);
    } else if (!intra && val > threshold) {
      const list = b2cl.get(inv.pos) ?? [];
      list.push({ inum: inv.number, idt: ddmmyyyy(inv.date), val, itms: itemsByRate(inv, false) });
      b2cl.set(inv.pos, list);
    } else {
      for (const l of inv.lines) {
        const key = `${intra ? 'INTRA' : 'INTER'}|${inv.pos}|${l.rate}`;
        const t = splitTax(l.taxable, l.rate, intra);
        const row = b2cs.get(key) ?? { sply_ty: intra ? 'INTRA' : 'INTER', pos: inv.pos, typ: 'OE', rt: l.rate, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
        row.txval = r2(row.txval + l.taxable);
        row.iamt = r2(row.iamt + t.iamt);
        row.camt = r2(row.camt + t.camt);
        row.samt = r2(row.samt + t.samt);
        b2cs.set(key, row);
      }
    }
    const hsnMap = registered ? hsnB2b : hsnB2c;
    for (const l of inv.lines) {
      const key = `${l.hsn}|${l.uqc}|${l.rate}`;
      const t = splitTax(l.taxable, l.rate, intra);
      const row: HsnRow = hsnMap.get(key) ?? { hsn_sc: l.hsn, desc: l.description.slice(0, 30), uqc: l.uqc, qty: 0, rt: l.rate, txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
      row.qty = r2(row.qty + l.quantity);
      row.txval = r2(row.txval + l.taxable);
      row.iamt = r2(row.iamt + t.iamt);
      row.camt = r2(row.camt + t.camt);
      row.samt = r2(row.samt + t.samt);
      hsnMap.set(key, row);
    }
  }

  const numbered = (m: Map<string, HsnRow>): HsnRow[] => [...m.values()].map((r, i) => ({ ...r, num: i + 1 }));
  return {
    gstin: opts.gstin,
    fp: opts.period,
    version: 'GST3.2',
    hash: 'hash',
    b2b: [...b2b.entries()].map(([ctin, inv]) => ({ ctin, inv })),
    b2cl: [...b2cl.entries()].map(([pos, inv]) => ({ pos, inv })),
    b2cs: [...b2cs.values()],
    hsn: { hsn_b2b: numbered(hsnB2b), hsn_b2c: numbered(hsnB2c) },
  };
}

export interface EwbParty { gstin: string | null; name: string; address: string; place: string; pincode: string; stateCode: string }
export interface EwbTransport { mode: '1' | '2' | '3' | '4'; distanceKm: number; transporterId: string; transporterName: string; vehicleNo: string }

/** E-way bill bulk-generation JSON (ewaybillgst.gov.in → Bulk generation). */
export function buildEwayBill(inv: GstInvoice, from: EwbParty, to: EwbParty, t: EwbTransport) {
  const intra = from.stateCode === to.stateCode;
  const totals = inv.lines.reduce(
    (a, l) => {
      const s = splitTax(l.taxable, l.rate, intra);
      return { tx: a.tx + l.taxable, i: a.i + s.iamt, c: a.c + s.camt, s: a.s + s.samt };
    },
    { tx: 0, i: 0, c: 0, s: 0 },
  );
  const d = ddmmyyyy(inv.date).replace(/-/g, '/');
  return {
    version: '1.0.0621',
    billLists: [
      {
        userGstin: from.gstin, supplyType: 'O', subSupplyType: 1, subSupplyDesc: '', docType: 'INV', docNo: inv.number, docDate: d,
        fromGstin: from.gstin, fromTrdName: from.name, fromAddr1: from.address, fromAddr2: '', fromPlace: from.place,
        fromPincode: Number(from.pincode), fromStateCode: Number(from.stateCode), actFromStateCode: Number(from.stateCode),
        toGstin: to.gstin || 'URP', toTrdName: to.name, toAddr1: to.address, toAddr2: '', toPlace: to.place,
        toPincode: Number(to.pincode), toStateCode: Number(to.stateCode), actToStateCode: Number(to.stateCode),
        transactionType: 1, dispatchFromGSTIN: '', dispatchFromTradeName: '', shipToGSTIN: '', shipToTradeName: '',
        totalValue: r2(totals.tx), cgstValue: r2(totals.c), sgstValue: r2(totals.s), igstValue: r2(totals.i), cessValue: 0, cessNonAdvolValue: 0, otherValue: 0,
        totInvValue: r2(totals.tx + totals.c + totals.s + totals.i),
        transMode: Number(t.mode), transDistance: String(Math.round(t.distanceKm)), transporterId: t.transporterId, transporterName: t.transporterName,
        transDocNo: '', transDocDate: '', vehicleNo: t.vehicleNo.replace(/\s/g, '').toUpperCase(), vehicleType: 'R',
        itemList: inv.lines.map((l, i) => ({
          itemNo: i + 1, productName: l.description.slice(0, 100), productDesc: l.description.slice(0, 100), hsnCode: Number(l.hsn),
          quantity: l.quantity, qtyUnit: l.uqc, taxableAmount: r2(l.taxable),
          sgstRate: intra ? l.rate / 2 : 0, cgstRate: intra ? l.rate / 2 : 0, igstRate: intra ? 0 : l.rate, cessRate: 0, cessNonadvol: 0,
        })),
      },
    ],
  };
}
