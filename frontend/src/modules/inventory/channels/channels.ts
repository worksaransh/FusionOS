/**
 * Sales channels FusionOS can map SKUs for and generate upload files for, in
 * the spirit of Unicommerce's channel catalogue: every channel has its own
 * SKU namespace that is mapped to the master (FusionOS) SKU.
 */
export interface ChannelDef {
  id: string;
  name: string;
  /** What the channel calls its own item id. */
  itemIdLabel: string;
  /** Upload file this channel accepts for offers / price / stock. */
  uploadFormat: string;
}

export const CHANNELS: ChannelDef[] = [
  { id: 'Shopify', name: 'Shopify', itemIdLabel: 'Shopify product / variant ID', uploadFormat: 'Shopify product import CSV (full products: title, description, SKU, barcode, price, compare-at price, stock)' },
  { id: 'Amazon', name: 'Amazon', itemIdLabel: 'ASIN', uploadFormat: 'Amazon Inventory Loader (offers against existing ASINs / EANs: SKU, price, quantity)' },
  { id: 'Flipkart', name: 'Flipkart', itemIdLabel: 'FSN / Listing ID', uploadFormat: 'Flipkart price & inventory sheet (Seller SKU, FSN, MRP, selling price, stock, SLA)' },
  { id: 'Meesho', name: 'Meesho', itemIdLabel: 'Catalogue / product ID', uploadFormat: 'Meesho price & inventory sheet (SKU, MRP, Meesho price, inventory)' },
  { id: 'Myntra', name: 'Myntra', itemIdLabel: 'Style ID', uploadFormat: 'Generic marketplace sheet' },
  { id: 'Ajio', name: 'Ajio', itemIdLabel: 'Item code', uploadFormat: 'Generic marketplace sheet' },
  { id: 'JioMart', name: 'JioMart', itemIdLabel: 'Item ID', uploadFormat: 'Generic marketplace sheet' },
  { id: 'Nykaa', name: 'Nykaa', itemIdLabel: 'Product ID', uploadFormat: 'Generic marketplace sheet' },
  { id: 'WooCommerce', name: 'WooCommerce', itemIdLabel: 'Product ID', uploadFormat: 'WooCommerce product CSV' },
  { id: 'Custom', name: 'Other / B2B portal', itemIdLabel: 'Item ID', uploadFormat: 'Generic marketplace sheet' },
];

export interface ChannelListingDto {
  id: string;
  channel: string;
  channelSku: string;
  productId: string;
  channelProductId: string | null;
  title: string | null;
  sellingPrice: number | null;
  mrp: number | null;
  status: 'Mapped' | 'Listed' | 'Inactive';
  createdAt: string;
  updatedAt: string | null;
}

export interface ProductLite {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unitOfMeasure: string;
  isActive: boolean;
  barcode: string | null;
  hsnCode?: string | null;
  brand?: string | null;
}

/** Headings used by channel catalogue exports, for auto-detecting columns in a mapping file. */
export const MAPPING_FIELDS: Array<{ key: 'channelSku' | 'masterSku' | 'channelProductId' | 'title' | 'price' | 'mrp' | 'barcode'; label: string; required?: boolean; aliases: string[] }> = [
  { key: 'channelSku', label: 'Channel SKU', required: true, aliases: ['seller sku', 'seller sku id', 'sku id', 'variant sku', 'seller-sku', 'sku', 'channel sku', 'item sku', 'style code', 'vendor sku'] },
  { key: 'masterSku', label: 'Master SKU (FusionOS)', aliases: ['master sku', 'fusionos sku', 'internal sku', 'erp sku', 'material'] },
  { key: 'channelProductId', label: 'Channel item ID', aliases: ['asin1', 'asin', 'fsn', 'listing id', 'product id', 'catalog id', 'catalogue id', 'style id', 'item id', 'variant id', 'id'] },
  { key: 'title', label: 'Title', aliases: ['item name', 'item-name', 'product title', 'product name', 'title', 'name'] },
  { key: 'price', label: 'Selling price', aliases: ['your selling price', 'selling price', 'variant price', 'meesho price', 'price', 'sale price'] },
  { key: 'mrp', label: 'MRP', aliases: ['mrp', 'variant compare at price', 'compare at price', 'maximum retail price', 'list price'] },
  { key: 'barcode', label: 'Barcode / EAN', aliases: ['variant barcode', 'barcode', 'ean', 'upc', 'gtin', 'product-id'] },
];

export const normalizeHeading = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** SKU comparison key: case, spaces, dashes, underscores and dots ignored (SKU-001 = sku_001 = SKU 001). */
export const skuKey = (s: string) => s.toUpperCase().replace(/[\s\-_.\/]+/g, '');

const tokens = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(' ')
      .filter((t) => t.length > 1),
  );

/** Token-overlap similarity (0..1) between two product titles. */
export function titleSimilarity(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  ta.forEach((t) => {
    if (tb.has(t)) common++;
  });
  return (2 * common) / (ta.size + tb.size);
}

export type MatchKind = 'existing' | 'master-sku' | 'exact-sku' | 'normalized-sku' | 'barcode' | 'title' | 'none';

export const MATCH_LABEL: Record<MatchKind, string> = {
  existing: 'Already mapped',
  'master-sku': 'Master SKU column',
  'exact-sku': 'Same SKU',
  'normalized-sku': 'SKU (ignoring - _ spaces)',
  barcode: 'Barcode / EAN',
  title: 'Similar title',
  none: 'No match',
};

export interface MatchIndex {
  bySku: Map<string, ProductLite>;
  byKey: Map<string, ProductLite>;
  byBarcode: Map<string, ProductLite>;
  products: ProductLite[];
}

export function buildIndex(products: ProductLite[]): MatchIndex {
  const active = products.filter((p) => p.isActive);
  return {
    products: active,
    bySku: new Map(active.map((p) => [p.sku.toUpperCase(), p])),
    byKey: new Map(active.map((p) => [skuKey(p.sku), p])),
    byBarcode: new Map(active.filter((p) => p.barcode).map((p) => [String(p.barcode).trim(), p])),
  };
}

/** Unicommerce-style matching order: explicit master SKU → same SKU → normalised SKU → barcode → title similarity. */
export function matchProduct(
  idx: MatchIndex,
  row: { channelSku: string; masterSku?: string; barcode?: string; title?: string },
): { product: ProductLite | null; kind: MatchKind; score?: number } {
  if (row.masterSku) {
    const p = idx.bySku.get(row.masterSku.trim().toUpperCase()) ?? idx.byKey.get(skuKey(row.masterSku));
    if (p) return { product: p, kind: 'master-sku' };
  }
  const exact = idx.bySku.get(row.channelSku.trim().toUpperCase());
  if (exact) return { product: exact, kind: 'exact-sku' };
  const norm = idx.byKey.get(skuKey(row.channelSku));
  if (norm) return { product: norm, kind: 'normalized-sku' };
  if (row.barcode) {
    const b = idx.byBarcode.get(row.barcode.trim());
    if (b) return { product: b, kind: 'barcode' };
  }
  if (row.title) {
    let best: ProductLite | null = null;
    let bestScore = 0;
    for (const p of idx.products) {
      const s = titleSimilarity(row.title, p.name);
      if (s > bestScore) {
        best = p;
        bestScore = s;
      }
    }
    if (best && bestScore >= 0.6) return { product: best, kind: 'title', score: bestScore };
  }
  return { product: null, kind: 'none' };
}

export const hsnOf = (p: ProductLite) => p.hsnCode || (/HSN\s*(\d{4,8})/i.exec(p.description ?? '')?.[1] ?? '');

/**
 * Products with a live (not Inactive) listing on the channel. The one rule both
 * Channel SKU mapping and Marketplace listing upload use for "mapped".
 */
export function mappedProductIds(listings: ChannelListingDto[] | undefined, channel: string): Set<string> {
  return new Set((listings ?? []).filter((l) => l.channel === channel && l.status !== 'Inactive').map((l) => l.productId));
}
export const handleOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
