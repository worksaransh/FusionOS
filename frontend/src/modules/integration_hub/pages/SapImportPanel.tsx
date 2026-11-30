import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';
import { CheckCircle2, FileSpreadsheet, UploadCloud, AlertTriangle, XCircle, MinusCircle } from 'lucide-react';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { ExportMenu } from '../../../shared/export/ExportMenu';
import { downloadTable, exportFileBase } from '../../../shared/export/exportTable';
import type { PagedResult } from '../../../shared/api/types';
import {
  SAP_OBJECTS,
  autoMap,
  cleanCode,
  detectHeaderRow,
  mapUnit,
  parseSapNumber,
  splitCodeName,
  toAccountType,
  type NumberFormat,
  type SapObject,
  type SapObjectId,
} from '../sap/sapObjects';

type Status = 'ready' | 'warning' | 'skip' | 'error';
interface PlanRow {
  row: number;
  status: Status;
  key: string;
  detail: string;
  messages: string[];
  result?: string;
}
interface Task {
  label: string;
  rows: number[];
  run: () => Promise<string>;
}
interface Options {
  stripZeros: boolean;
  numberFormat: NumberFormat;
  autoCreate: boolean;
  openQtyOnly: boolean;
  submitForApproval: boolean;
  defaultAccountType: string;
}
interface Ctx {
  products: Map<string, string>;
  suppliers: Map<string, string>;
  customers: Map<string, string>;
  warehouses: Map<string, string>;
  accounts: Map<string, string>;
}

const STEPS = ['Choose SAP object', 'Upload export', 'Map columns', 'Validate', 'Import'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cell = 'border-b border-border px-2 py-1.5 text-sm align-top';

async function fetchAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page < 200; page++) {
    const sep = path.includes('?') ? '&' : '?';
    const res = await apiClient.get<PagedResult<T>>(`${path}${sep}page=${page}&pageSize=200`);
    out.push(...res.data);
    if (out.length >= res.totalCount || res.data.length === 0) break;
  }
  return out;
}

/** Tab / semicolon / comma / pipe text exports (SAP "unconverted" and "spreadsheet" formats). */
function parseDelimited(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() && !/^[-|\s]+$/.test(l));
  if (!lines.length) return [];
  const first = lines.slice(0, 5).join('\n');
  const counts = ['\t', ';', '|', ','].map((d) => [d, first.split(d).length] as const);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((line) => {
    let l = line;
    if (delim === '|') l = l.replace(/^\s*\|/, '').replace(/\|\s*$/, '');
    const cells: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (quoted) {
        if (ch === '"' && l[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"' && cur === '') quoted = true;
      else if (ch === delim) {
        cells.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  });
}

function cellText(v: unknown): string {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).trim();
}

const badge: Record<Status, string> = {
  ready: 'bg-success/15 text-success',
  warning: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
  skip: 'bg-surface-muted text-text-muted',
  error: 'bg-danger/15 text-danger',
};

/**
 * SAP data import (LSMW-style): choose the SAP object, upload the export from
 * the matching report (xlsx / csv / SAP text), confirm the column mapping,
 * review row-by-row validation, then import. Masters referenced by documents
 * (vendors, customers, materials, plants) are matched by code and can be
 * created on the fly. Every step's outcome can be downloaded.
 */
export function SapImportPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [objectId, setObjectId] = useState<SapObjectId | null>(null);
  const [fileName, setFileName] = useState('');
  const [rawRows, setRawRows] = useState<unknown[][]>([]);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [options, setOptions] = useState<Options>({ stripZeros: true, numberFormat: 'auto', autoCreate: true, openQtyOnly: true, submitForApproval: false, defaultAccountType: 'Expense' });
  const [plan, setPlan] = useState<PlanRow[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0, ok: 0, failed: 0 });
  const [filter, setFilter] = useState<Status | 'all'>('all');
  const [finished, setFinished] = useState(false);

  const object = SAP_OBJECTS.find((o) => o.id === objectId) ?? null;
  const headers = useMemo(() => (rawRows[headerRow] ?? []).map(cellText), [rawRows, headerRow]);
  const dataRows = useMemo(() => rawRows.slice(headerRow + 1).filter((r) => r.some((c) => cellText(c) !== '')), [rawRows, headerRow]);
  const counts = useMemo(() => plan.reduce((acc, p) => ({ ...acc, [p.status]: (acc[p.status] ?? 0) + 1 }), {} as Record<Status, number>), [plan]);

  if (!companyId) return null;

  const pick = (row: unknown[], key: string): string => (mapping[key] === undefined ? '' : cellText(row[mapping[key]]));
  const num = (row: unknown[], key: string) => (mapping[key] === undefined ? null : parseSapNumber(row[mapping[key]], options.numberFormat));
  const code = (row: unknown[], key: string) => cleanCode(pick(row, key), options.stripZeros);

  const downloadTemplate = async (o: SapObject) => {
    const cols = Object.keys(o.sample[0]);
    const data = [cols.map((c) => ({ value: c, fontWeight: 'bold' as const })), ...o.sample.map((s) => cols.map((c) => s[c] ?? null))];
    await writeXlsxFile(data, { sheet: o.name.slice(0, 30), columns: cols.map((c) => ({ width: Math.max(14, c.length + 4) })) }).toFile(`SAP-template-${o.id}.xlsx`);
  };

  const onFile = async (file: File) => {
    if (!object) return;
    setError(null);
    setBusy('Reading file…');
    try {
      let rows: unknown[][];
      if (/\.xlsx$/i.test(file.name)) rows = (await readSheet(file)) as unknown[][];
      else if (/\.xls$/i.test(file.name)) throw new Error('Legacy .xls is not supported. In SAP choose Spreadsheet (.xlsx) or "Unconverted"/text export, or save the file as .xlsx.');
      else rows = parseDelimited(await file.text());
      if (rows.length < 2) throw new Error('The file has no data rows.');
      const h = detectHeaderRow(rows, object);
      setFileName(file.name);
      setRawRows(rows);
      setHeaderRow(h);
      setMapping(autoMap(object, (rows[h] ?? []).map(cellText)));
      setPlan([]);
      setTasks([]);
      setFinished(false);
      setStep(2);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read this file.');
    } finally {
      setBusy(null);
    }
  };

  const loadCtx = async (): Promise<Ctx> => {
    const [products, suppliers, customers, warehouses, accounts] = await Promise.all([
      fetchAll<{ id: string; sku: string }>(`/inventory/products?companyId=${companyId}`),
      fetchAll<{ id: string; code: string }>(`/procurement/suppliers?companyId=${companyId}`),
      fetchAll<{ id: string; code: string }>(`/sales/customers?companyId=${companyId}`),
      fetchAll<{ id: string; code: string }>(`/warehouse/warehouses?companyId=${companyId}`),
      object?.id === 'glAccounts' ? fetchAll<{ id: string; code: string }>(`/finance/accounts?companyId=${companyId}`) : Promise.resolve([]),
    ]);
    const m = (list: { id: string }[], k: (x: never) => string) => new Map(list.map((x) => [k(x as never).toUpperCase(), x.id]));
    return {
      products: m(products, (p: { sku: string }) => p.sku),
      suppliers: m(suppliers, (s: { code: string }) => s.code),
      customers: m(customers, (c: { code: string }) => c.code),
      warehouses: m(warehouses, (w: { code: string }) => w.code),
      accounts: m(accounts, (a: { code: string }) => a.code),
    };
  };

  /** Build the per-row validation and the list of API calls to make. */
  const validate = async () => {
    if (!object) return;
    const missing = object.fields.filter((fl) => fl.required && mapping[fl.key] === undefined);
    if (missing.length) {
      setError(`Map the required field(s): ${missing.map((m) => m.label).join(', ')}.`);
      return;
    }
    setError(null);
    setBusy('Checking against existing FusionOS data…');
    try {
      const ctx = await loadCtx();
      const rows: PlanRow[] = [];
      const work: Task[] = [];
      const firstDataRow = headerRow + 2; // 1-based spreadsheet row of the first data line
      const seen = new Set<string>();
      const pendingProducts = new Map<string, { name: string; uom: string }>();
      const pendingSuppliers = new Map<string, string>();
      const pendingCustomers = new Map<string, string>();
      const pendingWarehouses = new Set<string>();

      const post = async <T extends { id: string }>(path: string, body: unknown) => (await apiClient.post<T>(path, { companyId, ...(body as object) })).id;
      const addMasterTasks = () => {
        pendingWarehouses.forEach((plant) =>
          work.unshift({ label: `Create plant/warehouse ${plant}`, rows: [], run: async () => { const id = await post('/warehouse/warehouses', { code: plant, name: `Plant ${plant}`, address: null }); ctx.warehouses.set(plant.toUpperCase(), id); return id; } }),
        );
        pendingCustomers.forEach((name, c) =>
          work.unshift({ label: `Create customer ${c}`, rows: [], run: async () => { const id = await post('/sales/customers', { code: c, name: name || `Customer ${c}`, contactEmail: null, creditLimit: 0 }); ctx.customers.set(c.toUpperCase(), id); return id; } }),
        );
        pendingSuppliers.forEach((name, c) =>
          work.unshift({ label: `Create vendor ${c}`, rows: [], run: async () => { const id = await post('/procurement/suppliers', { code: c, name: name || `Vendor ${c}`, contactEmail: null, contactPhone: null }); ctx.suppliers.set(c.toUpperCase(), id); return id; } }),
        );
        pendingProducts.forEach((p, sku) =>
          work.unshift({ label: `Create material ${sku}`, rows: [], run: async () => { const id = await post('/inventory/products', { sku, name: p.name || `Material ${sku}`, unitOfMeasure: p.uom, description: 'Created by SAP import' }); ctx.products.set(sku.toUpperCase(), id); return id; } }),
        );
      };
      const needProduct = (sku: string, name: string, uom: string, msgs: string[]): boolean => {
        if (ctx.products.has(sku.toUpperCase()) || pendingProducts.has(sku)) return true;
        if (!options.autoCreate) return false;
        pendingProducts.set(sku, { name, uom });
        msgs.push(`Material ${sku} will be created`);
        return true;
      };

      dataRows.forEach((r, i) => {
        const rowNo = firstDataRow + i;
        const msgs: string[] = [];
        const push = (status: Status, key: string, detail: string) => rows.push({ row: rowNo, status: status === 'ready' && msgs.length ? 'warning' : status, key, detail, messages: [...msgs] });

        switch (object.id) {
          case 'materials': {
            const sku = code(r, 'sku');
            const name = pick(r, 'name');
            if (!sku || !name) return push('error', sku || '—', 'Material number and description are required');
            if (seen.has(sku)) return push('skip', sku, 'Repeated in file');
            seen.add(sku);
            if (ctx.products.has(sku.toUpperCase())) return push('skip', sku, 'Already exists in FusionOS');
            const uom = mapUnit(pick(r, 'uom'));
            const desc = [pick(r, 'materialType') && `Type ${pick(r, 'materialType')}`, pick(r, 'materialGroup') && `Group ${pick(r, 'materialGroup')}`, pick(r, 'hsn') && `HSN ${pick(r, 'hsn')}`].filter(Boolean).join(' · ');
            const ean = code(r, 'ean');
            push('ready', sku, `${name} · ${uom}${ean ? ` · EAN ${ean}` : ''}`);
            work.push({
              label: `Material ${sku}`,
              rows: [rowNo],
              run: async () => {
                const id = await post('/inventory/products', { sku, name, unitOfMeasure: uom, description: desc || 'Imported from SAP' });
                ctx.products.set(sku.toUpperCase(), id);
                if (ean) await apiClient.post(`/inventory/products/${id}/barcode`, { companyId, barcode: ean });
                return id;
              },
            });
            return;
          }
          case 'vendors':
          case 'customers': {
            let c = code(r, 'code');
            let name = pick(r, 'name');
            const split = splitCodeName(c);
            if (split.name) {
              c = cleanCode(split.code, options.stripZeros);
              name = name || split.name;
            }
            if (!c || !name) return push('error', c || '—', 'Code and name are required');
            if (seen.has(c)) return push('skip', c, 'Repeated in file');
            seen.add(c);
            const map = object.id === 'vendors' ? ctx.suppliers : ctx.customers;
            if (map.has(c.toUpperCase())) return push('skip', c, 'Already exists in FusionOS');
            let email: string | null = pick(r, 'email') || null;
            if (email && !EMAIL.test(email)) {
              msgs.push(`E-mail "${email}" is not valid and will be left out`);
              email = null;
            }
            const extra = [pick(r, 'gstin') && `GSTIN ${pick(r, 'gstin')}`, pick(r, 'city')].filter(Boolean).join(' · ');
            if (object.id === 'vendors') {
              const phone = pick(r, 'phone') || null;
              push('ready', c, `${name}${extra ? ` · ${extra}` : ''}`);
              work.push({ label: `Vendor ${c}`, rows: [rowNo], run: async () => { const id = await post('/procurement/suppliers', { code: c, name, contactEmail: email, contactPhone: phone }); ctx.suppliers.set(c.toUpperCase(), id); return id; } });
            } else {
              const limit = num(r, 'creditLimit') ?? 0;
              if (limit < 0) msgs.push('Negative credit limit set to 0');
              push('ready', c, `${name} · limit ${Math.max(limit, 0).toLocaleString()}${extra ? ` · ${extra}` : ''}`);
              work.push({ label: `Customer ${c}`, rows: [rowNo], run: async () => { const id = await post('/sales/customers', { code: c, name, contactEmail: email, creditLimit: Math.max(limit, 0) }); ctx.customers.set(c.toUpperCase(), id); return id; } });
            }
            return;
          }
          case 'plants': {
            const c = code(r, 'code');
            const name = pick(r, 'name');
            if (!c || !name) return push('error', c || '—', 'Plant and name are required');
            if (seen.has(c)) return push('skip', c, 'Repeated in file (storage locations of one plant)');
            seen.add(c);
            if (ctx.warehouses.has(c.toUpperCase())) return push('skip', c, 'Already exists in FusionOS');
            const address = pick(r, 'address') || null;
            push('ready', c, name);
            work.push({ label: `Plant ${c}`, rows: [rowNo], run: async () => { const id = await post('/warehouse/warehouses', { code: c, name, address }); ctx.warehouses.set(c.toUpperCase(), id); return id; } });
            return;
          }
          case 'glAccounts': {
            const c = code(r, 'code');
            const name = pick(r, 'name');
            if (!c || !name) return push('error', c || '—', 'G/L account and description are required');
            if (seen.has(c)) return push('skip', c, 'Repeated in file');
            seen.add(c);
            if (ctx.accounts.has(c.toUpperCase())) return push('skip', c, 'Already exists in FusionOS');
            const rawType = pick(r, 'type');
            const type = toAccountType(rawType, options.defaultAccountType);
            if (!rawType) msgs.push(`No type column — using default ${type}`);
            push('ready', c, `${name} · ${type}`);
            work.push({ label: `G/L ${c}`, rows: [rowNo], run: async () => post('/finance/accounts', { code: c, name, accountType: type, parentAccountId: null }) });
            return;
          }
          case 'stock': {
            const sku = code(r, 'sku');
            const plant = code(r, 'plant');
            const qty = num(r, 'quantity');
            if (!sku || !plant) return push('error', sku || '—', 'Material and plant are required');
            if (qty === null) return push('error', sku, 'Quantity is not a number');
            if (qty <= 0) return push('skip', sku, 'No unrestricted stock');
            const value = num(r, 'value');
            const unitCost = value !== null && qty > 0 ? Math.round((value / qty) * 10000) / 10000 : null;
            if (!needProduct(sku, pick(r, 'name'), mapUnit(pick(r, 'uom')), msgs)) return push('error', sku, `Material ${sku} not in FusionOS (turn on auto-create or import materials first)`);
            if (!ctx.warehouses.has(plant.toUpperCase()) && !pendingWarehouses.has(plant)) {
              if (!options.autoCreate) return push('error', sku, `Plant ${plant} not in FusionOS`);
              pendingWarehouses.add(plant);
              msgs.push(`Plant ${plant} will be created`);
            }
            const batch = code(r, 'batch') || null;
            push('ready', `${sku} @ ${plant}`, `${qty} ${mapUnit(pick(r, 'uom'))}${unitCost !== null ? ` @ ${unitCost}` : ''}${batch ? ` · batch ${batch}` : ''}`);
            work.push({
              label: `Stock ${sku} @ ${plant}`,
              rows: [rowNo],
              run: async () => {
                await apiClient.post('/inventory/stock/adjustments', {
                  companyId,
                  productId: ctx.products.get(sku.toUpperCase()),
                  warehouseId: ctx.warehouses.get(plant.toUpperCase()),
                  quantityDelta: qty,
                  reason: 'SAP opening stock',
                  unitCost,
                  batchNumber: batch,
                });
                return 'posted';
              },
            });
            return;
          }
          default:
            return;
        }
      });

      // Documents: group item rows by document number.
      if (object.id === 'purchaseOrders' || object.id === 'salesOrders') {
        const isPo = object.id === 'purchaseOrders';
        const docs = new Map<string, { party: string; partyName: string; rows: number[]; lines: { sku: string; qty: number; price: number }[] }>();
        dataRows.forEach((r, i) => {
          const rowNo = firstDataRow + i;
          const msgs: string[] = [];
          const doc = code(r, 'docNo');
          let party = code(r, isPo ? 'vendor' : 'customer');
          let partyName = isPo ? '' : pick(r, 'customerName');
          const split = splitCodeName(party);
          if (split.name) {
            party = cleanCode(split.code, options.stripZeros);
            partyName = partyName || split.name;
          }
          const sku = code(r, 'sku');
          const ordered = num(r, 'quantity');
          const open = isPo && options.openQtyOnly && mapping.openQty !== undefined ? num(r, 'openQty') : ordered;
          const priceUnit = num(r, 'priceUnit') || 1;
          let price = num(r, 'price');
          if ((price === null || price === 0) && !isPo) {
            const nv = num(r, 'netValue');
            if (nv !== null && ordered) price = nv / ordered;
          }
          const fail = (m: string) => rows.push({ row: rowNo, status: 'error', key: doc || '—', detail: m, messages: [] });
          if (!doc || !party || !sku) return fail('Document, party and material are required');
          if (ordered === null) return fail('Quantity is not a number');
          if (price === null) return fail('Price is missing');
          if (!open || open <= 0) return rows.push({ row: rowNo, status: 'skip', key: `${doc}/${sku}`, detail: isPo ? 'Fully delivered (nothing still to be delivered)' : 'Zero quantity', messages: [] });
          if (price === 0) msgs.push('Net price is 0');
          if (!needProduct(sku, pick(r, 'name'), mapUnit(pick(r, 'uom')), msgs)) return fail(`Material ${sku} not in FusionOS`);
          const partyMap = isPo ? ctx.suppliers : ctx.customers;
          const pending = isPo ? pendingSuppliers : pendingCustomers;
          if (!partyMap.has(party.toUpperCase()) && !pending.has(party)) {
            if (!options.autoCreate) return fail(`${isPo ? 'Vendor' : 'Customer'} ${party} not in FusionOS`);
            pending.set(party, partyName);
            msgs.push(`${isPo ? 'Vendor' : 'Customer'} ${party} will be created`);
          }
          const unitPrice = Math.round((price / priceUnit) * 10000) / 10000;
          const d = docs.get(doc) ?? { party, partyName, rows: [], lines: [] };
          if (d.party !== party) msgs.push(`Different ${isPo ? 'vendor' : 'customer'} on the same document — first one (${d.party}) is used`);
          d.rows.push(rowNo);
          d.lines.push({ sku, qty: open, price: unitPrice });
          docs.set(doc, d);
          rows.push({ row: rowNo, status: msgs.length ? 'warning' : 'ready', key: `${doc}/${sku}`, detail: `${party} · ${open} × ${unitPrice}`, messages: msgs });
        });
        docs.forEach((d, doc) =>
          work.push({
            label: `${isPo ? 'PO' : 'Sales order'} ${doc} (${d.lines.length} item${d.lines.length > 1 ? 's' : ''})`,
            rows: d.rows,
            run: async () => {
              const lines = d.lines.map((l) => ({ productId: ctx.products.get(l.sku.toUpperCase()), quantity: l.qty, unitPrice: l.price }));
              if (isPo) {
                const id = await post('/procurement/purchase-orders', { supplierId: ctx.suppliers.get(d.party.toUpperCase()), lines });
                if (options.submitForApproval) await apiClient.post(`/procurement/purchase-orders/${id}/submit-for-approval?companyId=${companyId}`, {});
                return id;
              }
              return post('/sales/sales-orders', { customerId: ctx.customers.get(d.party.toUpperCase()), lines: lines.map((l) => ({ ...l, discountPercentage: 0 })) });
            },
          }),
        );
      }

      addMasterTasks();
      setPlan(rows);
      setTasks(work);
      setFilter('all');
      setFinished(false);
      setProgress({ done: 0, total: work.length, ok: 0, failed: 0 });
      setStep(3);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'Validation failed.');
    } finally {
      setBusy(null);
    }
  };

  const runImport = async () => {
    setBusy('Importing…');
    setStep(4);
    let ok = 0;
    let failed = 0;
    const byRow = new Map<number, string>();
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      let outcome: string;
      try {
        const id = await t.run();
        ok++;
        outcome = `Created ${id && id !== 'posted' ? id.slice(0, 8) : ''}`.trim();
      } catch (e) {
        failed++;
        outcome = `Failed: ${e instanceof ApiError ? e.message : e instanceof Error ? e.message : 'error'}`;
      }
      t.rows.forEach((r) => byRow.set(r, outcome));
      t.label = `${t.label} — ${outcome}`;
      setProgress({ done: i + 1, total: tasks.length, ok, failed });
    }
    setPlan((prev) => prev.map((p) => (byRow.has(p.row) ? { ...p, result: byRow.get(p.row) } : p)));
    setTasks([...tasks]);
    setFinished(true);
    setBusy(null);
    queryClient.invalidateQueries();
  };

  const reset = () => {
    setStep(objectId ? 1 : 0);
    setRawRows([]);
    setPlan([]);
    setTasks([]);
    setFinished(false);
    setError(null);
  };

  const shownPlan = plan.filter((p) => filter === 'all' || p.status === filter);
  const exportPlan = (format: 'csv' | 'xlsx') =>
    downloadTable(
      exportFileBase(`SAP-${object?.id ?? 'import'}-${finished ? 'results' : 'validation'}`),
      ['Row', 'Status', 'Key', 'Detail', 'Messages', 'Result'],
      plan.map((p) => [p.row, p.status, p.key, p.detail, p.messages.join('; '), p.result ?? '']),
      format,
    );

  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap gap-2" aria-label="Import steps">
        {STEPS.map((s, i) => (
          <li key={s} className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs ${i === step ? 'border-primary bg-primary text-primary-foreground' : i < step ? 'border-border bg-surface-muted text-text' : 'border-border text-text-muted'}`}>
            <span className="font-semibold">{i + 1}</span> {s}
          </li>
        ))}
      </ol>

      {error && <p className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      {busy && <p className="text-sm text-text-muted">{busy}</p>}

      {step === 0 && (
        <div className="space-y-4">
          {(['Master data', 'Finance', 'Opening balances', 'Open documents'] as const).map((g) => (
            <div key={g}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">{g}</h3>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {SAP_OBJECTS.filter((o) => o.group === g).map((o) => (
                  <Card key={o.id}>
                    <div className="flex items-start gap-3">
                      <FileSpreadsheet size={20} className="mt-0.5 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-text">{o.name}</p>
                        <p className="text-xs text-text-muted">SAP: {o.tcodes}</p>
                        <p className="mt-1 text-sm text-text-muted">{o.description}</p>
                        <p className="mt-1 text-xs text-text-muted">
                          Creates: <span className="text-text">{o.creates}</span> · Required: {o.fields.filter((x) => x.required).map((x) => x.label).join(', ')}
                        </p>
                        <div className="mt-3 flex gap-2">
                          <Button type="button" onClick={() => { setObjectId(o.id); setStep(1); setError(null); }}>
                            Select
                          </Button>
                          <Button type="button" variant="secondary" onClick={() => downloadTemplate(o)}>
                            Template
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {step === 1 && object && (
        <Card>
          <h3 className="font-semibold text-text">Upload {object.name} export</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-text-muted">
            <li>In SAP run <span className="font-mono text-text">{object.tcodes}</span> (tables {object.tables}).</li>
            <li>List → Export → Spreadsheet (.xlsx), or Local file → Unconverted / Text with tabs.</li>
            <li>Upload it below. Title rows above the column headings are detected and skipped.</li>
          </ol>
          <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border p-8 text-sm text-text-muted hover:border-primary">
            <UploadCloud size={28} className="text-primary" />
            <span>Choose .xlsx, .csv or SAP .txt export</span>
            <input type="file" accept=".xlsx,.xls,.csv,.txt,.tsv" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void onFile(file); }} />
          </label>
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(0)}>Back</Button>
            <Button type="button" variant="secondary" onClick={() => downloadTemplate(object)}>Download template</Button>
          </div>
        </Card>
      )}

      {step === 2 && object && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-text">Map columns — {fileName}</h3>
            <label className="text-sm text-text-muted">
              Heading row{' '}
              <select value={headerRow} onChange={(e) => { const h = Number(e.target.value); setHeaderRow(h); setMapping(autoMap(object, (rawRows[h] ?? []).map(cellText))); }} className="ml-1 rounded-md border border-border bg-surface px-2 py-1">
                {rawRows.slice(0, 15).map((r, i) => (
                  <option key={i} value={i}>Row {i + 1}: {r.map(cellText).filter(Boolean).slice(0, 3).join(' | ').slice(0, 50)}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-1 text-sm text-text-muted">{dataRows.length} data rows. Columns were matched automatically from SAP headings; adjust any that are wrong.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                  <th className={cell}>FusionOS field</th>
                  <th className={cell}>SAP column</th>
                  <th className={cell}>Sample values</th>
                </tr>
              </thead>
              <tbody>
                {object.fields.map((fl) => (
                  <tr key={fl.key}>
                    <td className={cell}>
                      {fl.label} {fl.required && <span className="text-danger">*</span>}
                      {fl.hint && <p className="text-xs text-text-muted">{fl.hint}</p>}
                    </td>
                    <td className={cell}>
                      <select
                        aria-label={`SAP column for ${fl.label}`}
                        value={mapping[fl.key] ?? ''}
                        onChange={(e) => setMapping((m) => { const n = { ...m }; if (e.target.value === '') delete n[fl.key]; else n[fl.key] = Number(e.target.value); return n; })}
                        className={`w-full rounded-md border bg-surface px-2 py-1 ${fl.required && mapping[fl.key] === undefined ? 'border-danger' : 'border-border'}`}
                      >
                        <option value="">— not mapped —</option>
                        {headers.map((h, i) => (
                          <option key={i} value={i}>{h || `(column ${i + 1})`}</option>
                        ))}
                      </select>
                    </td>
                    <td className={`${cell} text-xs text-text-muted`}>
                      {mapping[fl.key] !== undefined ? dataRows.slice(0, 3).map((r) => cellText(r[mapping[fl.key]])).join(' · ') : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {headers.length > 0 && (
            <p className="mt-2 text-xs text-text-muted">
              Unused columns: {headers.filter((_, i) => !Object.values(mapping).includes(i)).filter(Boolean).slice(0, 25).join(', ') || 'none'}
            </p>
          )}

          <div className="mt-4 grid grid-cols-1 gap-3 rounded-lg border border-border p-3 text-sm md:grid-cols-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={options.stripZeros} onChange={(e) => setOptions({ ...options, stripZeros: e.target.checked })} />
              Strip SAP leading zeros (000000003000006415 → 3000006415)
            </label>
            <label className="flex items-center gap-2">
              Number format
              <select value={options.numberFormat} onChange={(e) => setOptions({ ...options, numberFormat: e.target.value as NumberFormat })} className="rounded-md border border-border bg-surface px-2 py-1">
                <option value="auto">Auto-detect</option>
                <option value="en">1,234.56</option>
                <option value="de">1.234,56</option>
              </select>
            </label>
            {['stock', 'purchaseOrders', 'salesOrders'].includes(object.id) && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={options.autoCreate} onChange={(e) => setOptions({ ...options, autoCreate: e.target.checked })} />
                Create missing materials / vendors / customers / plants
              </label>
            )}
            {object.id === 'purchaseOrders' && (
              <>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={options.openQtyOnly} onChange={(e) => setOptions({ ...options, openQtyOnly: e.target.checked })} />
                  Import only quantity still to be delivered
                </label>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={options.submitForApproval} onChange={(e) => setOptions({ ...options, submitForApproval: e.target.checked })} />
                  Submit imported POs for approval
                </label>
              </>
            )}
            {object.id === 'glAccounts' && (
              <label className="flex items-center gap-2">
                Default account type
                <select value={options.defaultAccountType} onChange={(e) => setOptions({ ...options, defaultAccountType: e.target.value })} className="rounded-md border border-border bg-surface px-2 py-1">
                  {['Asset', 'Liability', 'Equity', 'Revenue', 'Expense'].map((t) => <option key={t}>{t}</option>)}
                </select>
              </label>
            )}
          </div>

          <div className="mt-4 flex gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(1)}>Back</Button>
            <Button type="button" disabled={Boolean(busy)} onClick={() => void validate()}>Validate</Button>
          </div>
        </Card>
      )}

      {(step === 3 || step === 4) && object && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-semibold text-text">
              {step === 3 ? 'Validation' : finished ? 'Import finished' : 'Importing'} — {object.name}
            </h3>
            <ExportMenu label={finished ? 'Download results' : 'Download report'} disabled={!plan.length} onExport={exportPlan} />
          </div>

          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {([['all', plan.length], ['ready', counts.ready ?? 0], ['warning', counts.warning ?? 0], ['skip', counts.skip ?? 0], ['error', counts.error ?? 0]] as const).map(([k, n]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={`rounded-full border px-3 py-1 ${filter === k ? 'border-primary text-primary' : 'border-border text-text-muted'}`}>
                {k === 'all' ? 'All' : k === 'skip' ? 'Skipped' : k[0].toUpperCase() + k.slice(1)} ({n})
              </button>
            ))}
          </div>

          {step === 3 && (
            <p className="mt-3 text-sm text-text-muted">
              {tasks.length} record(s) will be created{tasks.some((t) => t.label.startsWith('Create ')) ? `, including ${tasks.filter((t) => t.label.startsWith('Create ')).length} missing master record(s)` : ''}. Skipped and error rows are not imported.
            </p>
          )}

          {step === 4 && (
            <div className="mt-3">
              <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                <div className="h-full bg-primary transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
              </div>
              <p className="mt-1 text-sm text-text-muted">
                {progress.done} / {progress.total} · <span className="text-success">{progress.ok} created</span> · <span className="text-danger">{progress.failed} failed</span>
              </p>
            </div>
          )}

          <div className="mt-3 max-h-[480px] overflow-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead className="sticky top-0 bg-surface">
                <tr className="bg-surface-muted text-xs uppercase text-text-muted">
                  <th className={cell}>Row</th>
                  <th className={cell}>Status</th>
                  <th className={cell}>Key</th>
                  <th className={cell}>Detail</th>
                  <th className={cell}>Notes</th>
                  {finished && <th className={cell}>Result</th>}
                </tr>
              </thead>
              <tbody>
                {shownPlan.slice(0, 500).map((p) => (
                  <tr key={`${p.row}-${p.key}`}>
                    <td className={cell}>{p.row}</td>
                    <td className={cell}>
                      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs ${badge[p.status]}`}>
                        {p.status === 'ready' && <CheckCircle2 size={12} />}
                        {p.status === 'warning' && <AlertTriangle size={12} />}
                        {p.status === 'skip' && <MinusCircle size={12} />}
                        {p.status === 'error' && <XCircle size={12} />}
                        {p.status === 'skip' ? 'skipped' : p.status}
                      </span>
                    </td>
                    <td className={`${cell} font-mono text-xs`}>{p.key}</td>
                    <td className={cell}>{p.detail}</td>
                    <td className={`${cell} text-xs text-text-muted`}>{p.messages.join('; ')}</td>
                    {finished && <td className={`${cell} text-xs ${p.result?.startsWith('Failed') ? 'text-danger' : 'text-success'}`}>{p.result ?? ''}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {shownPlan.length > 500 && <p className="p-2 text-xs text-text-muted">Showing 500 of {shownPlan.length} rows — download the report for all.</p>}
          </div>

          {finished && tasks.some((t) => !t.rows.length) && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-text-muted">Master records created on the fly ({tasks.filter((t) => !t.rows.length).length})</summary>
              <ul className="mt-1 list-disc pl-5 text-xs text-text-muted">
                {tasks.filter((t) => !t.rows.length).map((t) => <li key={t.label}>{t.label}</li>)}
              </ul>
            </details>
          )}

          <div className="mt-4 flex gap-2">
            {step === 3 && (
              <>
                <Button type="button" variant="secondary" onClick={() => setStep(2)}>Back to mapping</Button>
                <Button type="button" disabled={!tasks.length || Boolean(busy)} onClick={() => void runImport()}>
                  Import {tasks.length} record(s)
                </Button>
              </>
            )}
            {finished && (
              <>
                <Button type="button" onClick={reset}>Import another file</Button>
                <Button type="button" variant="secondary" onClick={() => { setObjectId(null); setStep(0); setRawRows([]); setPlan([]); setTasks([]); setFinished(false); }}>
                  Choose another SAP object
                </Button>
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
