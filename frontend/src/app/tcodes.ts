/**
 * SAP transaction-code (tcode) registry. Typing a tcode in the header command
 * field jumps to the FusionOS screen that replaces it. `path` is where it
 * lands today; `native: false` means there is no dedicated screen yet and the
 * tcode opens the nearest module page.
 */
export interface Tcode {
  code: string;
  title: string;
  path: string;
  native?: boolean;
}

const t = (code: string, title: string, path: string, native = false): Tcode => ({ code, title, path, native });

export const TCODES: Tcode[] = [
  // Inventory & goods movement
  t('MIGO', 'Goods movement', '/inventory/migo', true),
  t('ZMIGO', 'Material receipt note cum inspection', '/inventory/migo', true),
  t('MMBE', 'Stock overview', '/inventory/stock-ledger'),
  t('MB51', 'Material document list', '/inventory/stock-ledger'),
  t('MB52', 'List of warehouse stocks on hand', '/inventory/stock-ledger'),
  t('MB5B', 'Stocks for posting date', '/inventory/stock-ledger'),
  t('MB5T', 'Stock in transit', '/inventory/transfers'),
  t('ZMB5T', 'Stock in transit', '/inventory/transfers'),
  t('MM03', 'Display material', '/inventory'),
  t('MM06', 'Flag material for deletion', '/inventory'),
  t('MB26', 'Picking list', '/warehouse/pick-lists'),
  t('MI01', 'Create physical inventory document', '/warehouse/cycle-counts'),
  t('MI04', 'Enter inventory count', '/warehouse/cycle-counts'),
  t('ZHSNCODE', 'Material HSN code', '/finance/gst-setup', true),
  // Purchasing
  t('ME21N', 'Create purchase order', '/procurement/orders', true),
  t('ME23N', 'Display purchase order', '/procurement/orders', true),
  t('ME2N', 'Purchase orders by PO number', '/procurement/orders', true),
  t('ME53N', 'Display purchase requisition', '/procurement'),
  t('ME5A', 'Purchase requisitions list', '/procurement'),
  t('ME9F', 'Message output: purchase orders', '/procurement'),
  t('ME12', 'Change purchasing info record', '/procurement'),
  t('ZINRE', 'Info record report', '/procurement'),
  t('ZPENDMIRO', 'Pending MIRO report', '/procurement'),
  t('ZMM_PO_SO_GST', 'Purchase order and service order', '/procurement/orders', true),
  // Sales & distribution
  t('VA01', 'Create sales order', '/sales/orders', true),
  t('VA02', 'Change sales order', '/sales/orders', true),
  t('VA03', 'Display sales order', '/sales/orders', true),
  t('VA05', 'List of sales orders', '/sales/orders', true),
  t('VA21', 'Create quotation', '/sales'),
  t('VA22', 'Change quotation', '/sales'),
  t('VA23', 'Display quotation', '/sales'),
  t('VA25', 'Quotations list', '/sales'),
  t('VA26', 'Collective processing for quotations', '/sales'),
  t('VA45', 'List of contracts', '/sales'),
  t('ZSORDER', 'Sales order', '/sales/orders', true),
  t('ZPENDING', 'Sales orders pending', '/sales/orders', true),
  t('Z_ORDER_PND', 'Order pending report', '/sales/orders', true),
  t('ZSORD_FLOW', 'Sale order to delivery flow report', '/sales/orders', true),
  t('ZSECSALE', 'Secondary sale', '/sales'),
  t('ZQTE_OUTPUT_DISPLAY', 'Quotation output', '/sales'),
  t('ZQOT_PND', 'Quotation pending report', '/sales'),
  t('FD33', 'Customer credit management', '/sales'),
  t('VD52', 'Maintain customer-material info', '/sales'),
  t('VD53', 'Display customer-material info', '/sales'),
  t('VK13', 'Display condition', '/sales'),
  // Delivery
  t('VL01NO', 'Create outbound delivery', '/sales'),
  t('VL02N', 'Change outbound delivery', '/sales'),
  t('VL03N', 'Display outbound delivery', '/sales'),
  t('VL06O', 'Outbound delivery monitor', '/sales'),
  t('VL09', 'Cancel goods issue', '/sales'),
  t('VL10', 'User-specific delivery list', '/sales'),
  t('VL10A', 'Sales orders due for delivery', '/sales'),
  t('VL10B', 'Purchase orders due for delivery', '/procurement/orders', true),
  t('VL10C', 'Order items due for delivery', '/sales'),
  t('VL31N', 'Create inbound delivery', '/warehouse/goods-receipts'),
  t('VL32N', 'Change inbound delivery', '/warehouse/goods-receipts'),
  t('VL33N', 'Display inbound delivery', '/warehouse/goods-receipts'),
  // Billing & finance
  t('VF01', 'Create billing document', '/sales/billing', true),
  t('VF03', 'Display billing document', '/sales/billing', true),
  t('VF05N', 'List of billing documents', '/sales/billing', true),
  t('ZVF05NEW', 'List of billing documents', '/sales/billing', true),
  t('ZVF05', 'Billing document report', '/sales/billing', true),
  t('VF11', 'Cancel billing document', '/sales'),
  t('VF31', 'Output from billing documents', '/sales/billing', true),
  t('VFX3', 'List blocked billing documents', '/sales'),
  t('FB01', 'Post document', '/finance/journal-entries'),
  t('FB03', 'Display document', '/finance/journal-entries'),
  t('FB75', 'Enter outgoing credit memos', '/finance/receivables'),
  t('FB00', 'Accounting editing options', '/finance/journal-entries'),
  t('ZVF05_GST', 'Sales register (GST)', '/finance/gstr1', true),
  // India GST & compliance
  t('ZEINV', 'e-Invoice cockpit', '/finance/tax-summary'),
  t('ZEWAY', 'E-way bill program', '/finance/eway-bill', true),
  t('ZEWAYBILL', 'E-way bill format', '/finance/eway-bill', true),
  t('ZEWAYBILL_FINAL', 'E-way bill report', '/finance/tax-summary'),
  t('ZGST_INV', 'Invoice packing list', '/finance/tax-summary'),
  t('ZGST_MT', 'Invoice packing list', '/finance/tax-summary'),
  t('ZSTO_GST', 'Inter-state tax invoice', '/finance/tax-summary'),
  t('J_1IG_INV', 'Create GST inbound invoice for STO', '/finance/tax-summary'),
  t('ZLIPLVF05', 'Billing document report (LIPL)', '/finance/tax-summary'),
  t('GSTR1', 'GSTR-1 outward supplies return', '/finance/gstr1', true),
  t('GSTSETUP', 'GST setup (GSTIN, HSN, slabs)', '/finance/gst-setup', true),
  // Production
  t('ZPP_OPEN', 'Production orders', '/manufacturing'),
  t('ZMRP_RESULT', 'MRP result', '/manufacturing'),
  t('CS03', 'Display material BOM', '/manufacturing'),
  // Data migration
  t('LSMW', 'Legacy system migration (SAP import)', '/integration_hub/sap-import', true),
  t('SAP_IMPORT', 'SAP data import', '/integration_hub/sap-import', true),
  // Reporting / admin
  t('ZDBR_MAT', 'Material margin', '/bi'),
  t('SM37', 'Job overview', '/core/audit-log'),
  t('SU53', 'Evaluate authorization check', '/core/roles'),
  t('SP02', 'Display spool requests', '/core/audit-log'),
  t('SBWP', 'Business workplace', '/dashboard'),
  t('SESSION_MANAGER', 'Session manager', '/dashboard'),
];

export function findTcode(input: string): Tcode | undefined {
  const code = input.trim().toUpperCase().replace(/^\/[NO]/, '');
  return TCODES.find((x) => x.code === code);
}

export function searchTcodes(input: string, limit = 8): Tcode[] {
  const q = input.trim().toUpperCase().replace(/^\/[NO]/, '');
  if (!q) return [];
  const starts = TCODES.filter((x) => x.code.startsWith(q));
  const rest = TCODES.filter((x) => !x.code.startsWith(q) && (x.code.includes(q) || x.title.toUpperCase().includes(q)));
  return [...starts, ...rest].slice(0, limit);
}
