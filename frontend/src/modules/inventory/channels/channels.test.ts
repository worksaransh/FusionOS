import { describe, expect, it } from 'vitest';
import { buildIndex, matchProduct, skuKey, titleSimilarity, type ProductLite } from './channels';

const p = (sku: string, name: string, barcode: string | null = null): ProductLite => ({ id: sku, sku, name, description: null, unitOfMeasure: 'PCS', isActive: true, barcode });
const idx = buildIndex([p('PEN-BLU-001', 'Luxor Ball Pen Blue 0.7mm', '8901234567890'), p('3000006415', 'Daily Production Report A4'), p('NB-200', 'Notebook 200 pages ruled')]);

describe('channel SKU matching', () => {
  it('matches the same SKU ignoring case', () => {
    expect(matchProduct(idx, { channelSku: 'pen-blu-001' })).toMatchObject({ kind: 'exact-sku', product: { sku: 'PEN-BLU-001' } });
  });
  it('matches SKUs that differ only by separators', () => {
    expect(skuKey('PEN_BLU 001')).toBe(skuKey('PEN-BLU-001'));
    expect(matchProduct(idx, { channelSku: 'PEN_BLU 001' }).kind).toBe('normalized-sku');
  });
  it('prefers an explicit master SKU column', () => {
    expect(matchProduct(idx, { channelSku: 'AMZ-X1', masterSku: 'NB-200' })).toMatchObject({ kind: 'master-sku', product: { sku: 'NB-200' } });
  });
  it('falls back to barcode, then title', () => {
    expect(matchProduct(idx, { channelSku: 'FK-123', barcode: '8901234567890' }).kind).toBe('barcode');
    const t = matchProduct(idx, { channelSku: 'MEESHO-9', title: 'Daily Production Report - A4 size' });
    expect(t.kind).toBe('title');
    expect(t.product?.sku).toBe('3000006415');
  });
  it('reports no match for unrelated rows', () => {
    expect(matchProduct(idx, { channelSku: 'ZZZ', title: 'Steel water bottle' }).kind).toBe('none');
    expect(titleSimilarity('', 'x')).toBe(0);
  });
});
