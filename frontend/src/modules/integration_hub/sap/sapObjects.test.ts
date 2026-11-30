import { describe, expect, it } from 'vitest';
import { SAP_OBJECTS, autoMap, cleanCode, detectHeaderRow, mapUnit, parseSapNumber, splitCodeName, toAccountType } from './sapObjects';

const obj = (id: string) => SAP_OBJECTS.find((o) => o.id === id)!;

describe('parseSapNumber', () => {
  it('reads English, German and SAP trailing-minus formats', () => {
    expect(parseSapNumber('1,234.50', 'auto')).toBe(1234.5);
    expect(parseSapNumber('1.234,50', 'auto')).toBe(1234.5);
    expect(parseSapNumber('12,5', 'auto')).toBe(12.5);
    expect(parseSapNumber('1,000', 'auto')).toBe(1000);
    expect(parseSapNumber('25-', 'auto')).toBe(-25);
    expect(parseSapNumber('₹ 4,800.00', 'auto')).toBe(4800);
    expect(parseSapNumber(60, 'auto')).toBe(60);
    expect(parseSapNumber('', 'auto')).toBeNull();
    expect(parseSapNumber('abc', 'auto')).toBeNull();
    expect(parseSapNumber('1.234', 'de')).toBe(1234);
  });
});

describe('codes and units', () => {
  it('strips SAP leading zeros only from numeric codes', () => {
    expect(cleanCode('000000003000006415', true)).toBe('3000006415');
    expect(cleanCode('000000003000006415', false)).toBe('000000003000006415');
    expect(cleanCode('ABC-001', true)).toBe('ABC-001');
  });
  it('maps SAP units', () => {
    expect(mapUnit('ST')).toBe('PCS');
    expect(mapUnit('kg')).toBe('KG');
    expect(mapUnit('')).toBe('PCS');
  });
  it('splits combined vendor columns', () => {
    expect(splitCodeName('107358     S K PRINTERS')).toEqual({ code: '107358', name: 'S K PRINTERS' });
    expect(splitCodeName('107358')).toEqual({ code: '107358', name: '' });
  });
  it('derives G/L account types', () => {
    expect(toAccountType('Cash and bank', 'Expense')).toBe('Asset');
    expect(toAccountType('Domestic Sales', 'Expense')).toBe('Revenue');
    expect(toAccountType('', 'Liability')).toBe('Liability');
  });
});

describe('column mapping', () => {
  it('maps the SAP ME2N export headings used in practice', () => {
    const headers = ['Purchasing Document', 'Document Date', 'Name of Vendor', 'Material', 'Short Text', 'Net price', 'Currency', 'Price Unit', 'Order Unit', 'Order Quantity', 'Still to be delivered (qty)'];
    const m = autoMap(obj('purchaseOrders'), headers);
    expect(headers[m.docNo]).toBe('Purchasing Document');
    expect(headers[m.vendor]).toBe('Name of Vendor');
    expect(headers[m.sku]).toBe('Material');
    expect(headers[m.quantity]).toBe('Order Quantity');
    expect(headers[m.openQty]).toBe('Still to be delivered (qty)');
    expect(headers[m.price]).toBe('Net price');
    expect(headers[m.priceUnit]).toBe('Price Unit');
  });
  it('maps technical SE16N field names', () => {
    const m = autoMap(obj('materials'), ['MATNR', 'MAKTX', 'MEINS', 'MTART']);
    expect(m).toMatchObject({ sku: 0, name: 1, uom: 2, materialType: 3 });
  });
  it('skips title rows above the headings', () => {
    const rows = [['Purchasing documents per vendor'], [''], ['Material', 'Material Description', 'Base Unit of Measure'], ['1', 'A', 'ST']];
    expect(detectHeaderRow(rows, obj('materials'))).toBe(2);
  });
});
