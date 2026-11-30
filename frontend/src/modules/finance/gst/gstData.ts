import { apiClient } from '../../../shared/api/client';
import type { PagedResult } from '../../../shared/api/types';
import { lineRate, uqcOf, validateGstin, type GstInvoice } from './gst';

export interface CompanyDto { id: string; name: string; legalName: string; taxId: string | null }
export interface CustomerDto { id: string; code: string; name: string; gstin: string | null; stateCode: string | null; isActive: boolean }
export interface SupplierDto { id: string; code: string; name: string; gstin: string | null; stateCode: string | null; isActive: boolean }
export interface ProductDto { id: string; sku: string; name: string; description: string | null; unitOfMeasure: string; hsnCode: string | null; isActive: boolean }
export interface TaxRateDto { id: string; code: string; name: string; percentage: number; gstComponent?: string; isActive?: boolean }
export interface InvoiceDto {
  id: string; customerId: string; status: string; invoiceDate: string; totalAmount: number; irn?: string | null;
  lines: { id: string; productId: string; quantity: number; unitPrice: number; lineTotal: number; taxRateId: string | null; taxAmount: number }[];
}

export async function fetchAll<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  const sep = path.includes('?') ? '&' : '?';
  for (let page = 1; page < 100; page++) {
    const res = await apiClient.get<PagedResult<T>>(`${path}${sep}page=${page}&pageSize=500`);
    out.push(...res.data);
    if (out.length >= res.totalCount || !res.data.length) break;
  }
  return out;
}

export interface JurisdictionDto { id: string; code: string; name: string }

/** Tax rates are listed per jurisdiction. */
export async function loadTaxRates(companyId: string): Promise<TaxRateDto[]> {
  const jurisdictions = await fetchAll<JurisdictionDto>(`/finance/tax-jurisdictions?companyId=${companyId}`);
  const lists = await Promise.all(jurisdictions.map((j) => fetchAll<TaxRateDto>(`/finance/tax-rates?companyId=${companyId}&taxJurisdictionId=${j.id}`)));
  return lists.flat();
}

export interface GstContext {
  company: CompanyDto;
  gstin: string | null;
  customers: Map<string, CustomerDto>;
  products: Map<string, ProductDto>;
  rates: Map<string, TaxRateDto>;
  invoices: InvoiceDto[];
}

export async function loadGstContext(companyId: string): Promise<GstContext> {
  const [company, customers, products, rates, invoices] = await Promise.all([
    apiClient.get<CompanyDto>(`/core/companies/${companyId}`),
    fetchAll<CustomerDto>(`/sales/customers?companyId=${companyId}`),
    fetchAll<ProductDto>(`/inventory/products?companyId=${companyId}`),
    loadTaxRates(companyId),
    fetchAll<InvoiceDto>(`/sales/invoices?companyId=${companyId}`),
  ]);
  const gstin = company.taxId && !validateGstin(company.taxId) ? company.taxId.toUpperCase() : null;
  return {
    company,
    gstin,
    customers: new Map(customers.map((c) => [c.id, c])),
    products: new Map(products.map((p) => [p.id, p])),
    rates: new Map(rates.map((r) => [r.id, r])),
    invoices,
  };
}

/**
 * Printed invoice number used on GST returns. FusionOS invoices have no
 * numbering series yet, so the document number is derived from the invoice
 * id (stable, ≤16 characters as GSTN requires).
 */
export const invoiceNumber = (id: string) => `INV-${id.replace(/-/g, '').slice(0, 12).toUpperCase()}`;

/** Combined GST % of a tax-rate master (a CGST/SGST master holds half the rate). */
export function masterRate(r: TaxRateDto | undefined): number | null {
  if (!r) return null;
  return r.gstComponent === 'CGST' || r.gstComponent === 'SGST' ? r.percentage * 2 : r.percentage;
}

export interface ConvertedInvoice { invoice: GstInvoice; source: InvoiceDto; warnings: string[] }

export function toGstInvoice(ctx: GstContext, inv: InvoiceDto): ConvertedInvoice {
  const warnings: string[] = [];
  const supplierState = ctx.gstin?.slice(0, 2) ?? '';
  const cust = ctx.customers.get(inv.customerId);
  const customerGstin = cust?.gstin ?? null;
  let pos = customerGstin?.slice(0, 2) ?? cust?.stateCode ?? '';
  if (!pos) {
    pos = supplierState;
    warnings.push(`Customer ${cust?.code ?? inv.customerId.slice(0, 8)} has no GSTIN or state — place of supply assumed to be your own state.`);
  }
  const lines = inv.lines.map((l) => {
    const p = ctx.products.get(l.productId);
    if (!p?.hsnCode) warnings.push(`Product ${p?.sku ?? l.productId.slice(0, 8)} has no HSN code.`);
    const rate = lineRate(l.lineTotal, l.taxAmount, masterRate(l.taxRateId ? ctx.rates.get(l.taxRateId) : undefined));
    if (rate === 0 && !l.taxRateId) warnings.push(`A line on this invoice has no GST rate (treated as 0%).`);
    return { hsn: p?.hsnCode ?? '', description: p?.name ?? 'Item', uqc: uqcOf(p?.unitOfMeasure ?? 'PCS'), quantity: l.quantity, taxable: l.lineTotal, rate };
  });
  return {
    source: inv,
    warnings: [...new Set(warnings)],
    invoice: { number: invoiceNumber(inv.id), date: inv.invoiceDate, customerName: cust?.name ?? '', customerGstin, pos, lines },
  };
}
