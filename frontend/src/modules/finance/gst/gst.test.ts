import { describe, expect, it } from 'vitest';
import { buildEwayBill, buildGstr1, gstinCheckDigit, lineRate, splitTax, validateGstin, type GstInvoice } from './gst';

const SUPPLIER = '27AAPFU0939F1ZV'; // Maharashtra

const inv = (over: Partial<GstInvoice>): GstInvoice => ({
  number: 'INV-1', date: '2026-11-15T06:00:00Z', customerName: 'X', customerGstin: null, pos: '27',
  lines: [{ hsn: '48201000', description: 'Register', uqc: 'NOS', quantity: 10, taxable: 1000, rate: 18 }],
  ...over,
});

describe('GSTIN', () => {
  it('matches the server check-digit algorithm', () => {
    expect(gstinCheckDigit('27AAPFU0939F1Z')).toBe('V');
    expect(validateGstin('27aapfu0939f1zv')).toBeNull();
    expect(validateGstin('27AAPFU0939F1ZX')).toMatch(/Check digit/);
  });
});

describe('tax split', () => {
  it('splits intra-state into CGST+SGST and inter-state into IGST', () => {
    expect(splitTax(1000, 18, true)).toEqual({ iamt: 0, camt: 90, samt: 90 });
    expect(splitTax(1000, 18, false)).toEqual({ iamt: 180, camt: 0, samt: 0 });
    expect(splitTax(333.33, 5, true)).toEqual({ iamt: 0, camt: 8.33, samt: 8.33 });
  });
  it('derives a slab rate from amounts when no rate master is linked', () => {
    expect(lineRate(1000, 179.9, null)).toBe(18);
    expect(lineRate(1000, 0, null)).toBe(0);
    expect(lineRate(1000, 50, 12)).toBe(12);
  });
});

describe('GSTR-1', () => {
  const data = buildGstr1(
    [
      inv({ number: 'INV-1', customerGstin: '07AAPFU0939F1ZX'.slice(0, 14) + 'Z', pos: '07' }), // B2B inter-state
      inv({ number: 'INV-2', pos: '27' }), // B2C intra-state small
      inv({ number: 'INV-3', pos: '29', lines: [{ hsn: '4820', description: 'Big order', uqc: 'NOS', quantity: 1, taxable: 150000, rate: 18 }] }), // B2CL
      inv({ number: 'INV-4', pos: '29' }), // B2CS inter-state small
    ],
    { gstin: SUPPLIER, period: '112026' },
  );

  it('puts registered buyers in B2B with IGST for another state', () => {
    expect(data.b2b).toHaveLength(1);
    const i = (data.b2b[0].inv as Array<{ inum: string; idt: string; val: number; pos: string; itms: Array<{ itm_det: Record<string, number> }> }>)[0];
    expect(i).toMatchObject({ inum: 'INV-1', idt: '15-11-2026', val: 1180, pos: '07' });
    expect(i.itms[0].itm_det).toEqual({ txval: 1000, rt: 18, iamt: 180, csamt: 0 });
  });
  it('puts large inter-state B2C invoices in B2CL and the rest in B2CS', () => {
    expect(data.b2cl).toEqual([{ pos: '29', inv: [expect.objectContaining({ inum: 'INV-3', val: 177000 })] }]);
    expect(data.b2cs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sply_ty: 'INTRA', pos: '27', rt: 18, txval: 1000, camt: 90, samt: 90 }),
        expect.objectContaining({ sply_ty: 'INTER', pos: '29', rt: 18, txval: 1000, iamt: 180 }),
      ]),
    );
  });
  it('summarises HSN separately for B2B and B2C', () => {
    expect(data.hsn.hsn_b2b).toEqual([expect.objectContaining({ hsn_sc: '48201000', qty: 10, txval: 1000, iamt: 180 })]);
    expect(data.hsn.hsn_b2c.reduce((s, r) => s + Number(r.txval), 0)).toBe(152000);
  });
});

describe('e-way bill', () => {
  it('builds totals and item rates', () => {
    const j = buildEwayBill(
      inv({ number: 'INV-9', pos: '07' }),
      { gstin: SUPPLIER, name: 'Us', address: 'A', place: 'Pune', pincode: '411001', stateCode: '27' },
      { gstin: null, name: 'Them', address: 'B', place: 'Delhi', pincode: '110001', stateCode: '07' },
      { mode: '1', distanceKm: 1400, transporterId: '', transporterName: '', vehicleNo: 'mh 12 ab 1234' },
    );
    const b = j.billLists[0];
    expect(b).toMatchObject({ docNo: 'INV-9', docDate: '15/11/2026', toGstin: 'URP', igstValue: 180, totInvValue: 1180, vehicleNo: 'MH12AB1234', transDistance: '1400' });
    expect(b.itemList[0]).toMatchObject({ hsnCode: 48201000, igstRate: 18, cgstRate: 0 });
  });
});
