import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileDown } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { downloadTable, exportFileBase, type ExportCell, type ExportFormat } from '../../../shared/export/exportTable';
import type { PagedResult } from '../../../shared/api/types';
import { CHANNELS, handleOf, hsnOf, mappedProductIds, type ChannelListingDto, type ProductLite } from '../channels/channels';

type Scope = 'all' | 'mapped' | 'unmapped';
interface Line {
  product: ProductLite;
  listing: ChannelListingDto | null;
  channelSku: string;
  price: number | null;
  mrp: number | null;
  qty: number | null;
}

async function fetchAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 100; page++) {
    const res = await apiClient.get<PagedResult<T>>(`${path}&page=${page}&pageSize=500`);
    out.push(...res.data);
    if (out.length >= res.totalCount || !res.data.length) break;
  }
  return out;
}

/** Column layout + row builder for each channel's upload file. */
function buildFile(channel: string, lines: Line[], opts: { vendor: string; sla: number }): { headers: string[]; rows: ExportCell[][]; format: ExportFormat; note: string } {
  switch (channel) {
    case 'Shopify':
      return {
        format: 'csv',
        note: 'Shopify Admin → Products → Import. Creates or updates products by Handle.',
        headers: ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Type', 'Tags', 'Published', 'Option1 Name', 'Option1 Value', 'Variant SKU', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy', 'Variant Fulfillment Service', 'Variant Price', 'Variant Compare At Price', 'Variant Requires Shipping', 'Variant Taxable', 'Variant Barcode', 'Status'],
        rows: lines.map((l) => [
          handleOf(`${l.product.name}-${l.product.sku}`), l.product.name, l.product.description ?? '', opts.vendor, '', 'FusionOS', 'TRUE', 'Title', 'Default Title',
          l.channelSku, 'shopify', l.qty ?? '', 'deny', 'manual', l.price ?? '', l.mrp ?? '', 'TRUE', 'TRUE', l.product.barcode ?? '', 'active',
        ]),
      };
    case 'Amazon':
      return {
        format: 'csv',
        note: 'Seller Central → Catalog → Add products via upload → Inventory Loader. Offers need an ASIN (mapped item ID) or EAN; rows without either are left out.',
        headers: ['sku', 'product-id', 'product-id-type', 'price', 'item-condition', 'quantity', 'add-delete', 'handling-time'],
        rows: lines
          .filter((l) => l.listing?.channelProductId || l.product.barcode)
          .map((l) => [l.channelSku, l.listing?.channelProductId || l.product.barcode || '', l.listing?.channelProductId ? 1 : 4, l.price ?? '', 11, l.qty ?? '', 'a', opts.sla]),
      };
    case 'Flipkart':
      return {
        format: 'xlsx',
        note: 'Seller Hub → Listings → Bulk update (price & inventory). New listings still need Flipkart’s category template.',
        headers: ['Seller SKU ID', 'FSN', 'Product Title', 'MRP', 'Your Selling Price', 'System Stock count', 'Procurement SLA', 'HSN', 'Listing Status'],
        rows: lines.map((l) => [l.channelSku, l.listing?.channelProductId ?? '', l.product.name, l.mrp ?? '', l.price ?? '', l.qty ?? '', opts.sla, hsnOf(l.product), 'ACTIVE']),
      };
    case 'Meesho':
      return {
        format: 'xlsx',
        note: 'Supplier Panel → Inventory → Bulk update. New catalogues still need Meesho’s category template.',
        headers: ['SKU ID', 'Product Name', 'MRP', 'Meesho Price', 'Inventory', 'HSN', 'Catalogue ID'],
        rows: lines.map((l) => [l.channelSku, l.product.name, l.mrp ?? '', l.price ?? '', l.qty ?? '', hsnOf(l.product), l.listing?.channelProductId ?? '']),
      };
    case 'WooCommerce':
      return {
        format: 'csv',
        note: 'WooCommerce → Products → Import (CSV).',
        headers: ['Type', 'SKU', 'Name', 'Published', 'Description', 'In stock?', 'Stock', 'Regular price', 'Sale price', 'GTIN, UPC, EAN, or ISBN'],
        rows: lines.map((l) => ['simple', l.channelSku, l.product.name, 1, l.product.description ?? '', (l.qty ?? 0) > 0 ? 1 : 0, l.qty ?? '', l.mrp ?? l.price ?? '', l.mrp != null && l.price != null && l.price < l.mrp ? l.price : '', l.product.barcode ?? '']),
      };
    default:
      return {
        format: 'xlsx',
        note: 'Generic catalogue sheet — paste into the channel’s template.',
        headers: ['Channel SKU', 'Master SKU', 'Product Name', 'Channel Item ID', 'EAN / Barcode', 'HSN', 'Unit', 'MRP', 'Selling Price', 'Quantity'],
        rows: lines.map((l) => [l.channelSku, l.product.sku, l.product.name, l.listing?.channelProductId ?? '', l.product.barcode ?? '', hsnOf(l.product), l.product.unitOfMeasure, l.mrp ?? '', l.price ?? '', l.qty ?? '']),
      };
  }
}

/**
 * Marketplace listing upload: builds each channel's bulk upload file from
 * FusionOS products, using the channel SKU / item ID / prices from SKU
 * mapping and the live stock on hand. Optionally records every exported
 * product as Listed in the channel SKU mapping.
 */
export function ChannelListingExportPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState('Shopify');
  const [scope, setScope] = useState<Scope>('all');
  const [includeStock, setIncludeStock] = useState(true);
  const [defaultPrice, setDefaultPrice] = useState('');
  const [defaultMrp, setDefaultMrp] = useState('');
  const [vendor, setVendor] = useState('');
  const [sla, setSla] = useState(2);
  // Off by default: downloading a file is not the same as uploading it to the channel.
  const [recordListed, setRecordListed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const productsQuery = useQuery({ queryKey: ['channel-products', companyId], queryFn: () => fetchAll<ProductLite>(`/inventory/products?companyId=${companyId}`), enabled: Boolean(companyId) });
  const listingsQuery = useQuery({ queryKey: ['channel-listings', companyId], queryFn: () => fetchAll<ChannelListingDto>(`/inventory/channel-listings?companyId=${companyId}`), enabled: Boolean(companyId) });

  const channelDef = CHANNELS.find((c) => c.id === channel)!;
  const mappedIds = useMemo(() => mappedProductIds(listingsQuery.data, channel), [listingsQuery.data, channel]);
  const listingByProduct = useMemo(() => {
    const m = new Map<string, ChannelListingDto>();
    (listingsQuery.data ?? []).filter((l) => l.channel === channel && l.status !== 'Inactive').forEach((l) => { if (!m.has(l.productId)) m.set(l.productId, l); });
    return m;
  }, [listingsQuery.data, channel]);
  const selected = (productsQuery.data ?? []).filter((p) => p.isActive && (scope === 'all' || (scope === 'mapped') === listingByProduct.has(p.id)));

  if (!companyId) return null;

  const generate = async () => {
    setMessage(null);
    if (!selected.length) return setMessage({ kind: 'error', text: 'No products in this selection.' });
    try {
      const qty = new Map<string, number>();
      if (includeStock) {
        let done = 0;
        const queue = [...selected];
        const worker = async () => {
          while (queue.length) {
            const p = queue.shift()!;
            const r = await apiClient.get<{ quantityOnHand: number }>(`/inventory/stock/on-hand?companyId=${companyId}&productId=${p.id}`);
            qty.set(p.id, Math.max(0, Math.floor(r.quantityOnHand)));
            setBusy(`Reading stock… ${++done}/${selected.length}`);
          }
        };
        await Promise.all(Array.from({ length: 6 }, worker));
      }
      const dp = defaultPrice === '' ? null : Number(defaultPrice);
      const dm = defaultMrp === '' ? null : Number(defaultMrp);
      const lines: Line[] = selected.map((p) => {
        const l = listingByProduct.get(p.id) ?? null;
        return { product: p, listing: l, channelSku: l?.channelSku ?? p.sku, price: l?.sellingPrice ?? dp, mrp: l?.mrp ?? dm, qty: includeStock ? qty.get(p.id) ?? 0 : null };
      });
      const file = buildFile(channel, lines, { vendor, sla });
      await downloadTable(exportFileBase(`${channel}-listing-upload`), file.headers, file.rows, file.format);

      let recorded = 0;
      if (recordListed) {
        const items = lines.map((l) => ({ channel, channelSku: l.channelSku, productId: l.product.id, sellingPrice: l.price ?? undefined, mrp: l.mrp ?? undefined, status: 'Listed' }));
        for (let i = 0; i < items.length; i += 500) {
          const r = await apiClient.post<{ created: number; updated: number }>('/inventory/channel-listings', { companyId, listings: items.slice(i, i + 500) });
          recorded += r.created + r.updated;
        }
        queryClient.invalidateQueries({ queryKey: ['channel-listings', companyId] });
      }
      const missingPrice = lines.filter((l) => l.price == null).length;
      const dropped = lines.length - file.rows.length;
      setMessage({
        kind: 'ok',
        text: `${file.rows.length} row(s) written for ${channel}.${recordListed ? ` ${recorded} marked Listed in SKU mapping.` : ''}${missingPrice ? ` ${missingPrice} without a price — set one in SKU mapping or a default above.` : ''}${dropped ? ` ${dropped} left out (no ASIN or EAN).` : ''}`,
      });
    } catch (e) {
      setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Export failed.' });
    } finally {
      setBusy(null);
    }
  };

  const preview = buildFile(channel, [], { vendor, sla });

  return (
    <div className="space-y-4">
      <Card>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            Channel
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-2">
              {CHANNELS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Products
            <select value={scope} onChange={(e) => setScope(e.target.value as Scope)} className="rounded-md border border-border bg-surface px-2 py-2">
              <option value="all">All active products</option>
              <option value="mapped">Only mapped on {channel}</option>
              <option value="unmapped">Only not yet on {channel}</option>
            </select>
          </label>
          <div className="flex flex-col justify-end text-sm text-text-muted">
            <span><strong className="text-text">{selected.length}</strong> product(s) selected</span>
            <span>
              {listingsQuery.isLoading || productsQuery.isLoading
                ? 'Loading mappings…'
                : listingsQuery.isError || productsQuery.isError
                  ? 'Could not load mappings — try again'
                  : `${(productsQuery.data ?? []).filter((p) => p.isActive && mappedIds.has(p.id)).length} mapped on ${channel}`}
            </span>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Default selling price (if not mapped)
            <input type="number" min={0} value={defaultPrice} onChange={(e) => setDefaultPrice(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-1.5" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Default MRP (if not mapped)
            <input type="number" min={0} value={defaultMrp} onChange={(e) => setDefaultMrp(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-1.5" />
          </label>
          {channel === 'Shopify' ? (
            <label className="flex flex-col gap-1 text-sm">
              Vendor / brand
              <input value={vendor} onChange={(e) => setVendor(e.target.value)} className="rounded-md border border-border bg-surface px-2 py-1.5" />
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-sm">
              Dispatch SLA (days)
              <input type="number" min={1} max={30} value={sla} onChange={(e) => setSla(Number(e.target.value) || 1)} className="rounded-md border border-border bg-surface px-2 py-1.5" />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeStock} onChange={(e) => setIncludeStock(e.target.checked)} /> Include live stock on hand
          </label>
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" checked={recordListed} onChange={(e) => setRecordListed(e.target.checked)} /> Mark exported products as Listed in {channel} SKU mapping
          </label>
        </div>

        <div className="mt-4 rounded-lg border border-border bg-surface-muted/40 p-3 text-sm">
          <p className="font-medium text-text">{channelDef.uploadFormat}</p>
          <p className="mt-1 text-text-muted">{preview.note}</p>
          <p className="mt-1 font-mono text-xs text-text-muted">{preview.headers.join(' · ')}</p>
        </div>

        <div className="mt-4 flex items-center gap-3">
          <Button type="button" onClick={() => void generate()} disabled={Boolean(busy) || productsQuery.isLoading}>
            <FileDown size={14} /> {busy ?? `Download ${channel} upload file (.${preview.format})`}
          </Button>
          {message && <span className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</span>}
        </div>
      </Card>
    </div>
  );
}
