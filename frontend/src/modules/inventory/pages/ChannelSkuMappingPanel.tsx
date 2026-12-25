import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { readSheet } from 'read-excel-file/browser';
import { Link2, Unlink, UploadCloud, Wand2 } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { DataTable } from '../../../shared/ui/DataTable';
import { EntityCombobox } from '../../../shared/ui/EntityCombobox';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useProductOptions } from '../../../shared/api/entityOptions';
import type { PagedResult } from '../../../shared/api/types';
import {
  CHANNELS,
  MAPPING_FIELDS,
  MATCH_LABEL,
  buildIndex,
  matchProduct,
  normalizeHeading,
  type ChannelListingDto,
  type MatchKind,
  type ProductLite, mappedProductIds } from '../channels/channels';

interface ReviewRow {
  line: number;
  channelSku: string;
  channelProductId: string;
  title: string;
  price: number | null;
  mrp: number | null;
  productId: string;
  kind: MatchKind;
  score?: number;
  include: boolean;
}

const cell = 'border-b border-border px-2 py-1.5 text-sm align-top';
const input = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';
const money = (n: number | null) => (n == null ? '—' : n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const toNum = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[₹,\s]|INR/gi, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

async function fetchAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 100; page++) {
    const res = await apiClient.get<PagedResult<T>>(`${path}&page=${page}&pageSize=500`);
    out.push(...res.data);
    if (out.length >= res.totalCount || !res.data.length) break;
  }
  return out;
}

function parseText(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  const first = lines[0] ?? '';
  const delim = ['\t', ';', ','].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((l) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) {
        if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"' && !cur) q = true;
      else if (c === delim) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    out.push(cur.trim());
    return out;
  });
}

/**
 * Channel SKU mapping (Unicommerce-style): which Shopify / Amazon / Flipkart /
 * Meesho … SKU is which FusionOS product. Mappings live in the database
 * (inventory.channel_listings) so order and stock sync can rely on them.
 */
export function ChannelSkuMappingPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState('Shopify');
  const [view, setView] = useState<'all' | 'mapped' | 'unmapped'>('all');
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [form, setForm] = useState({ id: '', channelSku: '', productId: '', channelProductId: '', price: '', mrp: '', status: 'Mapped' });
  const [review, setReview] = useState<ReviewRow[] | null>(null);
  const [reviewFile, setReviewFile] = useState('');
  const productOptions = useProductOptions(companyId);

  const productsQuery = useQuery({
    queryKey: ['channel-products', companyId],
    queryFn: () => fetchAll<ProductLite>(`/inventory/products?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });
  const listingsQuery = useQuery({
    queryKey: ['channel-listings', companyId],
    queryFn: () => fetchAll<ChannelListingDto>(`/inventory/channel-listings?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const products = useMemo(() => productsQuery.data ?? [], [productsQuery.data]);
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const listings = useMemo(() => (listingsQuery.data ?? []).filter((l) => l.channel === channel), [listingsQuery.data, channel]);
  const activeListings = listings.filter((l) => l.status !== 'Inactive');
  const mappedIds = mappedProductIds(listings, channel);
  const activeProducts = products.filter((p) => p.isActive);
  const unmapped = activeProducts.filter((p) => !mappedIds.has(p.id));
  const channelDef = CHANNELS.find((c) => c.id === channel)!;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['channel-listings', companyId] });
  const fail = (e: unknown) => setMessage({ kind: 'error', text: e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Request failed.' });

  const upsert = useMutation({
    mutationFn: async (items: Array<Record<string, unknown>>) => {
      let created = 0;
      let updated = 0;
      for (let i = 0; i < items.length; i += 500) {
        const res = await apiClient.post<{ created: number; updated: number }>('/inventory/channel-listings', { companyId, listings: items.slice(i, i + 500) });
        created += res.created;
        updated += res.updated;
      }
      return { created, updated };
    },
    onSuccess: ({ created, updated }) => {
      setMessage({ kind: 'ok', text: `${created} mapping(s) created, ${updated} updated on ${channel}.` });
      refresh();
    },
    onError: fail,
  });

  const unmap = useMutation({
    mutationFn: (id: string) => apiClient.post(`/inventory/channel-listings/${id}/deactivate`, { companyId }),
    onSuccess: () => {
      setMessage({ kind: 'ok', text: 'Mapping removed (marked Inactive).' });
      refresh();
    },
    onError: fail,
  });

  if (!companyId) return null;

  const saveForm = () => {
    if (!form.channelSku.trim() || !form.productId) return setMessage({ kind: 'error', text: 'Channel SKU and product are required.' });
    upsert.mutate([
      {
        channel,
        channelSku: form.channelSku.trim(),
        productId: form.productId,
        channelProductId: form.channelProductId,
        sellingPrice: toNum(form.price),
        mrp: toNum(form.mrp),
        status: form.status,
      },
    ]);
    setForm({ id: '', channelSku: '', productId: '', channelProductId: '', price: '', mrp: '', status: 'Mapped' });
  };

  const autoMapSameSku = () => {
    if (!unmapped.length) return setMessage({ kind: 'ok', text: `Every active product already has a ${channel} mapping.` });
    if (!window.confirm(`Map ${unmapped.length} unmapped product(s) to ${channel} using their FusionOS SKU as the ${channel} SKU?`)) return;
    upsert.mutate(unmapped.map((p) => ({ channel, channelSku: p.sku, productId: p.id, status: 'Mapped' })));
  };

  const onMappingFile = async (file: File) => {
    setMessage(null);
    try {
      const rows: unknown[][] = /\.xlsx$/i.test(file.name) ? ((await readSheet(file)) as unknown[][]) : parseText(await file.text());
      // Heading row = the row (of the first 10) matching the most known column names.
      let h = 0;
      let best = -1;
      rows.slice(0, 10).forEach((r, i) => {
        const norm = r.map(normalizeHeading);
        const score = MAPPING_FIELDS.filter((f) => f.aliases.some((a) => norm.includes(normalizeHeading(a)))).length;
        if (score > best) { best = score; h = i; }
      });
      const heads = (rows[h] ?? []).map(normalizeHeading);
      const col: Partial<Record<(typeof MAPPING_FIELDS)[number]['key'], number>> = {};
      const used = new Set<number>();
      for (const f of MAPPING_FIELDS) {
        for (const a of f.aliases) {
          const i = heads.findIndex((x, j) => !used.has(j) && x === normalizeHeading(a));
          if (i >= 0) { col[f.key] = i; used.add(i); break; }
        }
      }
      if (col.channelSku === undefined) throw new Error('No SKU column found. Expected a heading like "Seller SKU", "SKU", "Variant SKU" or "seller-sku".');
      const idx = buildIndex(products);
      const existing = new Map(listings.map((l) => [l.channelSku.toUpperCase(), l]));
      const get = (r: unknown[], k: keyof typeof col) => (col[k] === undefined ? '' : String(r[col[k]!] ?? '').trim());
      const seen = new Set<string>();
      const out: ReviewRow[] = [];
      rows.slice(h + 1).forEach((r, i) => {
        const channelSku = get(r, 'channelSku');
        if (!channelSku || seen.has(channelSku.toUpperCase())) return;
        seen.add(channelSku.toUpperCase());
        const ex = existing.get(channelSku.toUpperCase());
        const m = ex && ex.status !== 'Inactive'
          ? { product: productById.get(ex.productId) ?? null, kind: 'existing' as MatchKind, score: undefined }
          : matchProduct(idx, { channelSku, masterSku: get(r, 'masterSku'), barcode: get(r, 'barcode'), title: get(r, 'title') });
        out.push({
          line: h + 2 + i,
          channelSku,
          channelProductId: get(r, 'channelProductId'),
          title: get(r, 'title'),
          price: toNum(get(r, 'price')),
          mrp: toNum(get(r, 'mrp')),
          productId: m.product?.id ?? '',
          kind: m.kind,
          score: m.score,
          // Fuzzy title matches are only proposals; they must be ticked by hand.
          include: Boolean(m.product) && m.kind !== 'title',
        });
      });
      if (!out.length) throw new Error('No rows with a SKU were found.');
      setReview(out);
      setReviewFile(file.name);
    } catch (e) {
      fail(e);
    }
  };

  const saveReview = () => {
    if (!review) return;
    const items = review
      .filter((r) => r.include && r.productId)
      .map((r) => ({ channel, channelSku: r.channelSku, productId: r.productId, channelProductId: r.channelProductId || undefined, title: r.title || undefined, sellingPrice: r.price ?? undefined, mrp: r.mrp ?? undefined, status: 'Listed' }));
    if (!items.length) return setMessage({ kind: 'error', text: 'Tick at least one row with a product.' });
    upsert.mutate(items, { onSuccess: () => setReview(null) });
  };

  const tableRows =
    view === 'unmapped'
      ? []
      : listings.filter((l) => (view === 'mapped' ? l.status !== 'Inactive' : true));

  const reviewCounts = review?.reduce((a, r) => ({ ...a, [r.kind]: (a[r.kind] ?? 0) + 1 }), {} as Record<MatchKind, number>);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Sales channel">
        {CHANNELS.map((c) => {
          const n = (listingsQuery.data ?? []).filter((l) => l.channel === c.id && l.status !== 'Inactive').length;
          return (
            <button
              key={c.id}
              role="tab"
              aria-selected={channel === c.id}
              type="button"
              onClick={() => { setChannel(c.id); setReview(null); setMessage(null); }}
              className={`rounded-full border px-3 py-1 text-sm ${channel === c.id ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-text-muted hover:bg-surface-muted'}`}
            >
              {c.name} {n > 0 && <span className="ml-1 text-xs opacity-80">{n}</span>}
            </button>
          );
        })}
      </div>

      {message && <p className={`text-sm ${message.kind === 'ok' ? 'text-success' : 'text-danger'}`}>{message.text}</p>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ['Active products', activeProducts.length],
          [`Mapped on ${channel}`, activeProducts.filter((p) => mappedIds.has(p.id)).length],
          ['Unmapped', unmapped.length],
          ['Inactive mappings', listings.length - activeListings.length],
        ].map(([label, n]) => (
          <Card key={label as string}>
            <p className="text-xs uppercase tracking-wide text-text-muted">{label}</p>
            <p className="text-2xl font-bold text-text">{n as number}</p>
          </Card>
        ))}
      </div>

      <Card>
        <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-text-muted">{form.id ? 'Edit' : 'Add'} {channel} mapping</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm">
            {channel} SKU
            <input className={input} value={form.channelSku} onChange={(e) => setForm({ ...form, channelSku: e.target.value })} disabled={Boolean(form.id)} />
          </label>
          <label className="flex flex-col gap-1 text-sm md:col-span-2">
            FusionOS product (master SKU)
            <EntityCombobox value={form.productId} onChange={(id) => setForm({ ...form, productId: id })} options={productOptions.options} isLoading={productOptions.isLoading} onSearchChange={productOptions.onSearchChange} placeholder="Search products…" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {channelDef.itemIdLabel}
            <input className={input} value={form.channelProductId} onChange={(e) => setForm({ ...form, channelProductId: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Selling price
            <input className={input} type="number" min={0} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            MRP
            <input className={input} type="number" min={0} value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Status
            <select className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option>Mapped</option>
              <option>Listed</option>
            </select>
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" onClick={saveForm} disabled={upsert.isPending}>
            <Link2 size={14} /> {form.id ? 'Save changes' : 'Map SKU'}
          </Button>
          {form.id && (
            <Button type="button" variant="secondary" onClick={() => setForm({ id: '', channelSku: '', productId: '', channelProductId: '', price: '', mrp: '', status: 'Mapped' })}>
              Cancel edit
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={autoMapSameSku} disabled={upsert.isPending || !unmapped.length}>
            <Wand2 size={14} /> Map {unmapped.length} unmapped by same SKU
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface-muted">
            <UploadCloud size={14} /> Import {channel} catalogue / mapping file
            <input type="file" accept=".xlsx,.csv,.txt,.tsv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void onMappingFile(f); }} />
          </label>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          Import accepts the channel's own catalogue export (Shopify products CSV, Amazon All Listings report, Flipkart / Meesho listing sheet) or any sheet with a SKU column. Rows are matched to products by master SKU column, same SKU, SKU ignoring - _ spaces, barcode, then similar title.
        </p>
      </Card>

      {review && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-text">Review matches — {reviewFile}</h3>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(Object.keys(MATCH_LABEL) as MatchKind[]).filter((k) => reviewCounts?.[k]).map((k) => (
                <span key={k} className="rounded-full bg-surface-muted px-2 py-0.5 text-text-muted">{MATCH_LABEL[k]}: {reviewCounts?.[k]}</span>
              ))}
            </div>
          </div>
          <p className="mt-1 text-sm text-text-muted">Similar-title matches are suggestions and start unticked. Change any product by typing its master SKU.</p>
          <datalist id="channel-sku-products">
            {products.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.sku}>{p.name}</option>)}
          </datalist>
          <div className="mt-3 max-h-[460px] overflow-auto">
            <table className="w-full min-w-[820px] border-collapse text-left">
              <thead className="sticky top-0 bg-surface">
                <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                  <th className={cell}>Map</th>
                  <th className={cell}>{channel} SKU</th>
                  <th className={cell}>Title</th>
                  <th className={cell}>Price / MRP</th>
                  <th className={cell}>Match</th>
                  <th className={cell}>Master SKU</th>
                </tr>
              </thead>
              <tbody>
                {review.map((r, i) => {
                  const prod = productById.get(r.productId);
                  return (
                    <tr key={r.channelSku}>
                      <td className={cell}>
                        <input type="checkbox" aria-label={`Map ${r.channelSku}`} checked={r.include} disabled={!r.productId} onChange={(e) => setReview((prev) => prev!.map((x, j) => (j === i ? { ...x, include: e.target.checked } : x)))} />
                      </td>
                      <td className={`${cell} font-mono text-xs`}>{r.channelSku}{r.channelProductId && <div className="text-text-muted">{r.channelProductId}</div>}</td>
                      <td className={cell}>{r.title || '—'}</td>
                      <td className={cell}>{money(r.price)} / {money(r.mrp)}</td>
                      <td className={`${cell} text-xs ${r.kind === 'none' ? 'text-danger' : r.kind === 'title' ? 'text-amber-600 dark:text-amber-400' : 'text-success'}`}>
                        {MATCH_LABEL[r.kind]}{r.score ? ` (${Math.round(r.score * 100)}%)` : ''}
                      </td>
                      <td className={cell}>
                        <input
                          list="channel-sku-products"
                          aria-label={`Master SKU for ${r.channelSku}`}
                          defaultValue={prod?.sku ?? ''}
                          placeholder="Type master SKU"
                          className={`${input} w-40 font-mono text-xs`}
                          onChange={(e) => {
                            const p = products.find((x) => x.sku.toUpperCase() === e.target.value.trim().toUpperCase());
                            setReview((prev) => prev!.map((x, j) => (j === i ? { ...x, productId: p?.id ?? '', include: Boolean(p), kind: p ? (x.kind === 'none' || x.kind === 'title' ? 'master-sku' : x.kind) : 'none' } : x)));
                          }}
                        />
                        {prod && <div className="mt-0.5 max-w-[220px] truncate text-xs text-text-muted">{prod.name}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <Button type="button" onClick={saveReview} disabled={upsert.isPending}>
              Save {review.filter((r) => r.include && r.productId).length} mapping(s)
            </Button>
            <Button type="button" variant="secondary" onClick={() => setReview(null)}>Discard</Button>
          </div>
        </Card>
      )}

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {(['all', 'mapped', 'unmapped'] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} className={`rounded-full border px-3 py-1 text-sm ${view === v ? 'border-primary text-primary' : 'border-border text-text-muted'}`}>
              {v === 'all' ? 'All mappings' : v === 'mapped' ? 'Active mappings' : `Unmapped products (${unmapped.length})`}
            </button>
          ))}
        </div>
        {view === 'unmapped' ? (
          <DataTable
            exportTitle={`${channel}-unmapped-products`}
            rows={unmapped}
            isLoading={productsQuery.isLoading}
            emptyMessage={`Every active product has a ${channel} SKU.`}
            rowKey={(p) => p.id}
            columns={[
              { header: 'Master SKU', accessorKey: 'sku', sortable: true, render: (p) => <span className="font-mono text-xs">{p.sku}</span> },
              { header: 'Product', accessorKey: 'name', sortable: true, render: (p) => p.name },
              { header: 'Barcode', render: (p) => p.barcode ?? '' },
              {
                header: 'Actions',
                render: (p) => (
                  <button type="button" className="text-primary hover:underline" onClick={() => setForm({ id: '', channelSku: p.sku, productId: p.id, channelProductId: '', price: '', mrp: '', status: 'Mapped' })}>
                    Map
                  </button>
                ),
              },
            ]}
          />
        ) : (
          <DataTable
            exportTitle={`${channel}-sku-mapping`}
            rows={tableRows}
            isLoading={listingsQuery.isLoading}
            emptyMessage={`No ${channel} SKUs mapped yet.`}
            rowKey={(l) => l.id}
            columns={[
              { header: `${channel} SKU`, accessorKey: 'channelSku', sortable: true, render: (l) => <span className="font-mono text-xs">{l.channelSku}</span> },
              { header: channelDef.itemIdLabel, accessorKey: 'channelProductId', render: (l) => l.channelProductId ?? '' },
              { header: 'Master SKU', render: (l) => productById.get(l.productId)?.sku ?? l.productId.slice(0, 8) },
              { header: 'Product', render: (l) => productById.get(l.productId)?.name ?? '' },
              { header: 'Selling price', accessorKey: 'sellingPrice', sortable: true, render: (l) => money(l.sellingPrice) },
              { header: 'MRP', accessorKey: 'mrp', sortable: true, render: (l) => money(l.mrp) },
              { header: 'Status', accessorKey: 'status', sortable: true, render: (l) => l.status },
              {
                header: 'Actions',
                render: (l) => (
                  <span className="space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      className="text-primary hover:underline"
                      onClick={() => setForm({ id: l.id, channelSku: l.channelSku, productId: l.productId, channelProductId: l.channelProductId ?? '', price: l.sellingPrice?.toString() ?? '', mrp: l.mrp?.toString() ?? '', status: l.status === 'Inactive' ? 'Mapped' : l.status })}
                    >
                      {l.status === 'Inactive' ? 'Re-map' : 'Edit'}
                    </button>
                    {l.status !== 'Inactive' && (
                      <button type="button" className="inline-flex items-center gap-0.5 text-danger hover:underline" onClick={() => window.confirm(`Unmap ${channel} SKU ${l.channelSku}?`) && unmap.mutate(l.id)}>
                        <Unlink size={12} /> Unmap
                      </button>
                    )}
                  </span>
                ),
              },
            ]}
          />
        )}
      </Card>
    </div>
  );
}
