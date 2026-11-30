/**
 * SAP migration objects: which SAP report/table each one comes from, which
 * FusionOS fields it fills, and the column headings SAP uses for them. SAP
 * exports carry either the on-screen heading in the user's language
 * ("Material", "Name of Vendor") or the technical field name when exported
 * from SE16N/SQVI ("MATNR", "LIFNR"); both are listed as aliases.
 */

export type FieldKind = 'text' | 'code' | 'number' | 'unit' | 'date';

export interface SapField {
  key: string;
  label: string;
  required?: boolean;
  kind: FieldKind;
  aliases: string[];
  hint?: string;
}

export type SapObjectId = 'materials' | 'vendors' | 'customers' | 'plants' | 'glAccounts' | 'stock' | 'purchaseOrders' | 'salesOrders';

export interface SapObject {
  id: SapObjectId;
  name: string;
  group: 'Master data' | 'Finance' | 'Opening balances' | 'Open documents';
  tcodes: string;
  tables: string;
  description: string;
  creates: string;
  fields: SapField[];
  /** Sample rows for the downloadable template (SAP-style headings). */
  sample: Array<Record<string, string | number>>;
}

const f = (key: string, label: string, kind: FieldKind, aliases: string[], required = false, hint?: string): SapField => ({ key, label, kind, aliases, required, hint });

export const SAP_OBJECTS: SapObject[] = [
  {
    id: 'materials',
    name: 'Material master',
    group: 'Master data',
    tcodes: 'MM60, MM03, SE16N (MARA + MAKT)',
    tables: 'MARA, MAKT, MARC',
    description: 'Materials become FusionOS products. EAN/UPC is stored as the product barcode.',
    creates: 'Products (+ barcode)',
    fields: [
      f('sku', 'Material number', 'code', ['material', 'material number', 'matnr', 'material no', 'article', 'sku'], true),
      f('name', 'Material description', 'text', ['material description', 'short text', 'maktx', 'description', 'material text', 'name'], true),
      f('uom', 'Base unit of measure', 'unit', ['base unit of measure', 'base unit', 'bun', 'meins', 'unit', 'uom', 'order unit']),
      f('materialType', 'Material type', 'text', ['material type', 'mtart', 'mtyp']),
      f('materialGroup', 'Material group', 'text', ['material group', 'matkl', 'matl group']),
      f('hsn', 'HSN / control code', 'text', ['control code', 'hsn', 'hsn code', 'steuc', 'hsn sac']),
      f('ean', 'EAN / UPC', 'code', ['ean upc', 'ean', 'ean11', 'international article number', 'barcode', 'gtin']),
    ],
    sample: [
      { Material: '3000006415', 'Material Description': 'Daily Production Report A4', 'Base Unit of Measure': 'ST', 'Material Type': 'VERP', 'Material Group': 'XXXXXXX', 'Control code': '48201000', 'EAN/UPC': '8901234567890' },
    ],
  },
  {
    id: 'vendors',
    name: 'Vendor master',
    group: 'Master data',
    tcodes: 'XK03, MK03, S_ALR_87012086, SE16N (LFA1)',
    tables: 'LFA1, LFB1, ADR6',
    description: 'Vendors become FusionOS suppliers. A combined "Name of Vendor" column like "107358  S K PRINTERS" is split into code and name.',
    creates: 'Suppliers',
    fields: [
      f('code', 'Vendor number', 'code', ['vendor', 'supplier', 'lifnr', 'vendor number', 'account', 'vendor code', 'creditor'], true, 'Can be the combined "Name of Vendor" column.'),
      f('name', 'Vendor name', 'text', ['name 1', 'name1', 'name', 'vendor name', 'name of vendor', 'supplier name'], true),
      f('email', 'E-mail', 'text', ['e mail address', 'email', 'smtp addr', 'smtp_addr', 'e mail']),
      f('phone', 'Telephone', 'text', ['telephone 1', 'telephone', 'telf1', 'phone', 'mobile']),
      f('gstin', 'GSTIN / tax number', 'text', ['tax number 3', 'stcd3', 'gstin', 'gst number', 'tax number']),
      f('city', 'City', 'text', ['city', 'ort01']),
    ],
    sample: [{ Vendor: '107358', 'Name 1': 'S K PRINTERS', 'E-Mail Address': 'accounts@skprinters.example', 'Telephone 1': '+91 9876543210', 'Tax Number 3': '07AABCS1234F1Z5', City: 'Gurugram' }],
  },
  {
    id: 'customers',
    name: 'Customer master',
    group: 'Master data',
    tcodes: 'XD03, VD03, S_ALR_87012179, SE16N (KNA1)',
    tables: 'KNA1, KNB1, KNKK',
    description: 'Customers (sold-to parties) become FusionOS customers, with credit limit when provided.',
    creates: 'Customers',
    fields: [
      f('code', 'Customer number', 'code', ['customer', 'kunnr', 'sold to party', 'sold to pt', 'customer number', 'debtor', 'account'], true),
      f('name', 'Customer name', 'text', ['name 1', 'name1', 'name', 'customer name', 'name of sold to party'], true),
      f('email', 'E-mail', 'text', ['e mail address', 'email', 'smtp addr', 'smtp_addr']),
      f('creditLimit', 'Credit limit', 'number', ['credit limit', 'klimk', 'cred limit']),
      f('gstin', 'GSTIN / tax number', 'text', ['tax number 3', 'stcd3', 'gstin', 'tax number']),
      f('city', 'City', 'text', ['city', 'ort01']),
    ],
    sample: [{ Customer: '200145', 'Name 1': 'Metro Stationers Pvt Ltd', 'E-Mail Address': 'purchase@metro.example', 'Credit limit': 500000, 'Tax Number 3': '07AAACM1234Q1Z2', City: 'Delhi' }],
  },
  {
    id: 'plants',
    name: 'Plants / storage locations',
    group: 'Master data',
    tcodes: 'OX10, OX09, SE16N (T001W, T001L)',
    tables: 'T001W, T001L',
    description: 'Each plant becomes a FusionOS warehouse (code = plant number).',
    creates: 'Warehouses',
    fields: [
      f('code', 'Plant', 'code', ['plant', 'werks', 'plnt', 'plant code'], true),
      f('name', 'Plant name', 'text', ['name 1', 'name1', 'name', 'plant name', 'description'], true),
      f('address', 'Address / city', 'text', ['city', 'ort01', 'address', 'street', 'stras']),
    ],
    sample: [{ Plant: '1100', 'Name 1': 'Gurugram Plant', City: 'Gurugram' }],
  },
  {
    id: 'glAccounts',
    name: 'G/L accounts',
    group: 'Finance',
    tcodes: 'FS00, S_ALR_87012326, SE16N (SKA1 + SKAT)',
    tables: 'SKA1, SKAT, SKB1',
    description: 'Chart of accounts. Account type is read from the mapped column (asset / liability / equity / revenue / expense, or SAP group text) or set by the default below.',
    creates: 'Ledger accounts',
    fields: [
      f('code', 'G/L account', 'code', ['g l account', 'gl account', 'saknr', 'g l acct', 'account number', 'account'], true),
      f('name', 'Description', 'text', ['g l acct long text', 'long text', 'short text', 'txt50', 'txt20', 'description', 'g l account name'], true),
      f('type', 'Account type / group', 'text', ['account type', 'account group', 'ktoks', 'acct group', 'p l statement acct', 'gvtyp', 'balance sheet account', 'xbilk']),
    ],
    sample: [
      { 'G/L Account': '100000', 'G/L Acct Long Text': 'Cash in hand', 'Account Group': 'Assets' },
      { 'G/L Account': '400000', 'G/L Acct Long Text': 'Domestic sales', 'Account Group': 'Revenue' },
    ],
  },
  {
    id: 'stock',
    name: 'Opening stock',
    group: 'Opening balances',
    tcodes: 'MB52, MMBE, MB5B, SE16N (MARD, MCHB)',
    tables: 'MARD, MCHB, MBEW',
    description: 'Unrestricted stock per material and plant, posted as an opening stock adjustment (with value → unit cost, and batch if present).',
    creates: 'Stock adjustments',
    fields: [
      f('sku', 'Material', 'code', ['material', 'matnr', 'material number'], true),
      f('name', 'Material description', 'text', ['material description', 'short text', 'maktx'], false, 'Used if the material must be auto-created.'),
      f('plant', 'Plant', 'code', ['plant', 'werks', 'plnt'], true),
      f('quantity', 'Unrestricted quantity', 'number', ['unrestricted', 'unrestricted use', 'labst', 'unrestr use', 'unrestricted stock', 'quantity', 'stock'], true),
      f('value', 'Value unrestricted', 'number', ['value unrestricted', 'value unrestr', 'stock value', 'value', 'total value']),
      f('uom', 'Base unit', 'unit', ['base unit of measure', 'base unit', 'bun', 'meins', 'unit']),
      f('batch', 'Batch', 'code', ['batch', 'charg']),
    ],
    sample: [{ Material: '3000006415', 'Material Description': 'Daily Production Report A4', Plant: '1100', 'Storage Location': 'FG01', Batch: '', Unrestricted: 500, 'Base Unit of Measure': 'ST', 'Value Unrestricted': 12500 }],
  },
  {
    id: 'purchaseOrders',
    name: 'Open purchase orders',
    group: 'Open documents',
    tcodes: 'ME2N, ME2M, ME2L, ME80FN (EKKO + EKPO)',
    tables: 'EKKO, EKPO, EKET',
    description: 'PO lines are grouped by purchasing document into FusionOS purchase orders. Net price is divided by price unit. Missing vendors and materials can be created on the fly.',
    creates: 'Purchase orders (Draft)',
    fields: [
      f('docNo', 'Purchasing document', 'code', ['purchasing document', 'purch doc', 'ebeln', 'po number', 'purchase order'], true),
      f('vendor', 'Vendor', 'code', ['name of vendor', 'vendor', 'supplier', 'lifnr', 'vendor supplying plant'], true, 'Code, or combined "code  name".'),
      f('sku', 'Material', 'code', ['material', 'matnr'], true),
      f('name', 'Short text', 'text', ['short text', 'txz01', 'material description']),
      f('quantity', 'Order quantity', 'number', ['order quantity', 'po quantity', 'menge', 'quantity'], true),
      f('openQty', 'Still to be delivered (qty)', 'number', ['still to be delivered qty', 'still to be delivered', 'open quantity', 'to be delivered']),
      f('price', 'Net price', 'number', ['net price', 'netpr', 'net order price'], true),
      f('priceUnit', 'Price unit', 'number', ['price unit', 'peinh', 'per']),
      f('uom', 'Order unit', 'unit', ['order unit', 'meins', 'oun', 'unit']),
      f('docDate', 'Document date', 'date', ['document date', 'bedat', 'doc date', 'po date']),
    ],
    sample: [
      { 'Purchasing Document': '1100132980', 'Document Date': '23.09.2026', 'Name of Vendor': '107358     S K PRINTERS', Material: '3000006415', 'Short Text': 'Daily Production Report A4', 'Order Quantity': 60, 'Still to be delivered (qty)': 60, 'Net price': 25, 'Price Unit': 1, 'Order Unit': 'PCS' },
    ],
  },
  {
    id: 'salesOrders',
    name: 'Open sales orders',
    group: 'Open documents',
    tcodes: 'VA05, VA05N, ZPENDING, SE16N (VBAK + VBAP)',
    tables: 'VBAK, VBAP',
    description: 'Sales order items are grouped by sales document into FusionOS sales orders (Draft). Missing customers and materials can be created on the fly.',
    creates: 'Sales orders (Draft)',
    fields: [
      f('docNo', 'Sales document', 'code', ['sales document', 'sales doc', 'vbeln', 'sales order', 'so number'], true),
      f('customer', 'Sold-to party', 'code', ['sold to party', 'sold to pt', 'kunnr', 'customer', 'sold to'], true),
      f('customerName', 'Sold-to name', 'text', ['name 1', 'name of sold to party', 'customer name', 'name']),
      f('sku', 'Material', 'code', ['material', 'matnr'], true),
      f('name', 'Description', 'text', ['description', 'short text', 'arktx', 'material description']),
      f('quantity', 'Order quantity', 'number', ['order quantity', 'kwmeng', 'quantity', 'confirmed quantity'], true),
      f('price', 'Net price', 'number', ['net price', 'netpr'], false, 'If missing, net value ÷ quantity is used.'),
      f('netValue', 'Net value', 'number', ['net value', 'netwr']),
      f('uom', 'Sales unit', 'unit', ['sales unit', 'vrkme', 'su', 'unit']),
    ],
    sample: [{ 'Sales Document': '5000012001', 'Sold-To Party': '200145', 'Name 1': 'Metro Stationers Pvt Ltd', Material: '3000006415', Description: 'Daily Production Report A4', 'Order Quantity': 120, 'Net price': 40, 'Net value': 4800, 'Sales unit': 'PCS' }],
  },
];

export const SAP_UNIT_MAP: Record<string, string> = {
  ST: 'PCS', PC: 'PCS', EA: 'PCS', NOS: 'PCS', NO: 'PCS', PCS: 'PCS',
  KG: 'KG', G: 'GM', GM: 'GM', TO: 'TON', TON: 'TON',
  M: 'MTR', MTR: 'MTR', CM: 'CM', MM: 'MM', KM: 'KM', M2: 'SQM', M3: 'CBM',
  L: 'LTR', LTR: 'LTR', ML: 'ML',
  BOX: 'BOX', KAR: 'CTN', CTN: 'CTN', PAK: 'PACK', PAC: 'PACK', PACK: 'PACK', ROL: 'ROLL', ROLL: 'ROLL',
  SET: 'SET', PAA: 'PAIR', PR: 'PAIR', DZ: 'DOZ', DOZ: 'DOZ', BAG: 'BAG', BT: 'BTL', REM: 'REAM', RM: 'REAM',
};

export function normalizeHeader(h: unknown): string {
  return String(h ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Best column for each field: exact alias match first, then "heading contains alias". */
export function autoMap(object: SapObject, headers: string[]): Record<string, number> {
  const norm = headers.map(normalizeHeader);
  const used = new Set<number>();
  const map: Record<string, number> = {};
  for (const pass of ['exact', 'contains'] as const) {
    for (const field of object.fields) {
      if (map[field.key] !== undefined) continue;
      for (const alias of field.aliases) {
        const a = normalizeHeader(alias);
        const idx = norm.findIndex((h, i) => !used.has(i) && (pass === 'exact' ? h === a : h.includes(a) && a.length >= 3));
        if (idx >= 0) {
          map[field.key] = idx;
          used.add(idx);
          break;
        }
      }
    }
  }
  return map;
}

/** Find the heading row: SAP list exports often start with title / selection rows. */
export function detectHeaderRow(rows: unknown[][], object: SapObject): number {
  let best = 0;
  let bestScore = -1;
  rows.slice(0, 15).forEach((row, i) => {
    const score = Object.keys(autoMap(object, row.map((c) => String(c ?? '')))).length;
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
  });
  return best;
}

export type NumberFormat = 'auto' | 'en' | 'de';

/** Parse SAP numbers: "1,234.50", "1.234,50", trailing minus "25-", blanks. */
export function parseSapNumber(v: unknown, format: NumberFormat): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = String(v ?? '').trim().replace(/\s/g, '');
  if (!s) return null;
  let negative = false;
  if (s.endsWith('-')) {
    negative = true;
    s = s.slice(0, -1);
  }
  if (s.startsWith('-')) {
    negative = !negative;
    s = s.slice(1);
  }
  s = s.replace(/[₹$€£]|INR|USD|EUR/gi, '');
  let fmt = format;
  if (fmt === 'auto') {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastDot >= 0 && lastComma >= 0) fmt = lastComma > lastDot ? 'de' : 'en';
    else if (lastComma >= 0) fmt = /^\d{1,3}(,\d{3})+$/.test(s) ? 'en' : 'de';
    else fmt = 'en';
  }
  s = fmt === 'de' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export function cleanCode(v: unknown, stripZeros: boolean): string {
  let s = String(v ?? '').trim();
  if (stripZeros && /^0+\d+$/.test(s)) s = s.replace(/^0+/, '');
  return s;
}

export function mapUnit(v: unknown): string {
  const s = String(v ?? '').trim().toUpperCase();
  if (!s) return 'PCS';
  return SAP_UNIT_MAP[s] ?? s.slice(0, 10);
}

/** "107358     S K PRINTERS" -> { code: '107358', name: 'S K PRINTERS' }. */
export function splitCodeName(v: unknown): { code: string; name: string } {
  const s = String(v ?? '').trim();
  const m = s.match(/^(\S+)\s{2,}(.+)$/) ?? s.match(/^(\d+)\s+(.+)$/);
  return m ? { code: m[1], name: m[2].trim() } : { code: s, name: '' };
}

export function toAccountType(v: unknown, fallback: string): string {
  const s = String(v ?? '').toLowerCase();
  if (/asset|cash|bank|receivable|inventory|stock|debtor/.test(s)) return 'Asset';
  if (/liabil|payable|creditor|loan|provision|tax payable/.test(s)) return 'Liability';
  if (/equity|capital|reserve|retained/.test(s)) return 'Equity';
  if (/revenue|income|sales|turnover/.test(s)) return 'Revenue';
  if (/expense|cost|purchase|salary|wage|depreciation|consum/.test(s)) return 'Expense';
  if (s === 'x') return 'Asset'; // XBILK = balance sheet account
  return fallback;
}
