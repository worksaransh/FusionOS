/**
 * Marketplace order report formats: which columns each channel's order
 * export uses, so an uploaded report can be turned into FusionOS sales
 * orders without manual mapping. Unicommerce exports orders from many
 * channels in one file, so it carries a per-row channel column.
 */

export type OrderField = 'orderId' | 'orderDate' | 'sku' | 'quantity' | 'price' | 'buyer' | 'state' | 'status' | 'channel';

export interface OrderReportFormat {
  id: string;
  name: string;
  /** Channel id used for SKU mapping and the B2C customer (ignored when the file has a channel column). */
  channel: string;
  /** Amazon's item-price is the total for the line, not per unit. */
  priceIsLineTotal: boolean;
  hint: string;
  aliases: Record<OrderField, string[]>;
}

const common: Record<OrderField, string[]> = {
  orderId: ['order id', 'order no', 'order number', 'orderid'],
  orderDate: ['order date', 'created at', 'purchase date', 'date'],
  sku: ['sku', 'seller sku', 'item sku'],
  quantity: ['quantity', 'qty'],
  price: ['selling price', 'price', 'unit price'],
  buyer: ['buyer name', 'customer name', 'name'],
  state: ['state', 'ship state', 'shipping state'],
  status: ['order status', 'status'],
  channel: ['channel', 'channel name'],
};

export const ORDER_FORMATS: OrderReportFormat[] = [
  {
    id: 'Shopify', name: 'Shopify orders export', channel: 'Shopify', priceIsLineTotal: false,
    hint: 'Shopify Admin → Orders → Export → CSV for Excel.',
    aliases: { ...common, orderId: ['name', 'order name', 'id'], orderDate: ['created at', 'paid at'], sku: ['lineitem sku'], quantity: ['lineitem quantity'], price: ['lineitem price'], buyer: ['shipping name', 'billing name'], state: ['shipping province name', 'shipping province'], status: ['fulfillment status', 'financial status'], channel: [] },
  },
  {
    id: 'Amazon', name: 'Amazon order report', channel: 'Amazon', priceIsLineTotal: true,
    hint: 'Seller Central → Reports → Fulfilment → All Orders (flat file / .txt).',
    aliases: { ...common, orderId: ['amazon order id', 'order id'], orderDate: ['purchase date'], sku: ['sku'], quantity: ['quantity purchased', 'quantity'], price: ['item price'], buyer: ['buyer name', 'recipient name'], state: ['ship state'], status: ['order status', 'item status'], channel: [] },
  },
  {
    id: 'Flipkart', name: 'Flipkart orders report', channel: 'Flipkart', priceIsLineTotal: false,
    hint: 'Seller Hub → Orders → Download orders (Excel).',
    aliases: { ...common, orderId: ['order id', 'order item id'], orderDate: ['order date', 'ordered on'], sku: ['sku', 'seller sku', 'sku id'], quantity: ['quantity'], price: ['selling price per item', 'selling price', 'invoice amount'], buyer: ['buyer name', 'customer name'], state: ['state', 'customer state'], status: ['order state', 'order status'], channel: [] },
  },
  {
    id: 'Meesho', name: 'Meesho orders report', channel: 'Meesho', priceIsLineTotal: false,
    hint: 'Supplier Panel → Orders → Download.',
    aliases: { ...common, orderId: ['sub order no', 'order id', 'order number'], orderDate: ['order date'], sku: ['sku', 'sku id'], quantity: ['quantity'], price: ['supplier discounted price incl gst and commision', 'supplier discounted price', 'supplier listed price', 'price'], buyer: ['customer name'], state: ['customer state', 'state'], status: ['reason for credit entry', 'order status'], channel: [] },
  },
  {
    id: 'Unicommerce', name: 'Unicommerce sale order export (all channels)', channel: 'Unicommerce', priceIsLineTotal: false,
    hint: 'Unicommerce → Exports → Sale Orders. Each row’s Channel Name decides the channel; Item SKU Code is matched to the FusionOS SKU.',
    aliases: { ...common, orderId: ['display order code', 'sale order code', 'channel order code'], orderDate: ['order date as dd mm yyyy hh mm ss', 'order date', 'created'], sku: ['seller sku code', 'item sku code', 'channel product id', 'sku code'], quantity: ['quantity', 'qty'], price: ['selling price', 'total price'], buyer: ['billing address name', 'shipping address name'], state: ['shipping address state', 'state'], status: ['sale order status', 'sale order item status', 'status'], channel: ['channel name', 'channel'] },
  },
  {
    id: 'Generic', name: 'Other / generic sheet', channel: 'Custom', priceIsLineTotal: false,
    hint: 'Any sheet with Order ID, SKU, Quantity and Price columns.',
    aliases: common,
  },
];

/** Unicommerce channel names → FusionOS channel ids. */
export function normalizeChannelName(raw: string, fallback: string): string {
  const s = raw.toUpperCase();
  if (s.includes('AMAZON')) return 'Amazon';
  if (s.includes('FLIPKART')) return 'Flipkart';
  if (s.includes('MEESHO')) return 'Meesho';
  if (s.includes('MYNTRA')) return 'Myntra';
  if (s.includes('AJIO')) return 'Ajio';
  if (s.includes('JIO')) return 'JioMart';
  if (s.includes('NYKAA')) return 'Nykaa';
  if (s.includes('SHOPIFY')) return 'Shopify';
  if (s.includes('WOO')) return 'WooCommerce';
  return raw.trim() ? raw.trim().replace(/[^A-Za-z0-9]+/g, ' ').trim().slice(0, 40) : fallback;
}

const norm = (h: unknown) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Column index per field: exact heading match first, then "heading starts with alias". */
export function detectColumns(format: OrderReportFormat, headers: unknown[]): Partial<Record<OrderField, number>> {
  const heads = headers.map(norm);
  const out: Partial<Record<OrderField, number>> = {};
  const used = new Set<number>();
  for (const pass of ['exact', 'prefix'] as const) {
    (Object.keys(format.aliases) as OrderField[]).forEach((field) => {
      if (out[field] !== undefined) return;
      for (const alias of format.aliases[field]) {
        const a = norm(alias);
        const i = heads.findIndex((h, j) => !used.has(j) && (pass === 'exact' ? h === a : h.startsWith(a)));
        if (i >= 0) {
          out[field] = i;
          used.add(i);
          return;
        }
      }
    });
  }
  return out;
}

/** Dates as marketplaces write them: ISO, "2026-11-28 10:15:00 +0530", "28/11/2026 10:15:00", "28-11-2026", Excel dates. */
export function parseOrderDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const s = String(v ?? '').trim();
  if (!s) return null;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (dmy) {
    const [, d, m, y, hh = '0', mm = '0', ss = '0'] = dmy;
    // Indian marketplaces report local time (IST, UTC+05:30).
    const utc = Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss) - 330 * 60000;
    return new Date(utc).toISOString();
  }
  const shopify = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)\s*([+-]\d{2}):?(\d{2})$/);
  if (shopify) return new Date(`${shopify[1]}T${shopify[2]}${shopify[3]}:${shopify[4]}`).toISOString();
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function parseAmount(v: unknown): number | null {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[₹,\s]|INR|Rs\.?/gi, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
