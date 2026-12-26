import { Fragment, useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { CrudListPage } from '../../../shared/ui/CrudListPage';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import type { PagedResult } from '../../../shared/api/types';
import { BarcodeLabel } from '../../../shared/barcode/BarcodeLabel';
import { useBrandStore, activeBrandName } from '../../../shared/brand/brandStore';
import { Tag, Plus, ScanBarcode, Search } from 'lucide-react';
import { Sheet } from '../../../shared/ui/Sheet';
import { toast } from '../../../shared/ui/toast';
import { useAuthStore } from '../../../shared/auth/authStore';
import type { AttributeDefinitionDto, AttributeValueDto } from './AttributeDefinitionsPanel';

const schema = z.object({
  sku: z.string().min(1, 'SKU is required').max(50),
  name: z.string().min(1, 'Name is required').max(200),
  unitOfMeasure: z.string().min(1, 'Unit of measure is required').max(20),
  itemType: z.string().default('FG'),
  brand: z.string().max(100).optional(),
  description: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

// Update command deliberately excludes Sku — it's the immutable business key
// (see UpdateProductCommand's doc comment: "Sku is intentionally not editable
// here — see Product.UpdateDetails").
const editSchema = z.object({
  name: z.string().min(1, 'Name is required').max(200),
  unitOfMeasure: z.string().min(1, 'Unit of measure is required').max(20),
  itemType: z.string().optional(),
  brand: z.string().max(100).optional(),
  description: z.string().optional(),
});
type EditFormValues = z.infer<typeof editSchema>;

interface UnitOfMeasureConversionDto {
  alternateUnitOfMeasure: string;
  conversionFactor: number;
}

interface ProductVariantDto {
  id: string;
  variantSku: string;
  attributes: string;
  isActive: boolean;
}

interface ProductDto {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  unitOfMeasure: string;
  itemType?: string;
  isActive: boolean;
  createdAt: string;
  unitOfMeasureConversions: UnitOfMeasureConversionDto[];
  variants: ProductVariantDto[];
  barcode: string | null;
  hsnCode?: string | null;
  brand?: string | null;
}

const PAGE_SIZE = 25;

// Barcode/QR support (2026-07-21). Barcode itself is any string (a QR payload could be a
// case-sensitive URL, for instance) — the backend doesn't restrict its charset, so this schema
// doesn't either. Code 39's narrower charset is only enforced where it matters: by BarcodeLabel
// when it tries to render a scannable image (shared/barcode/code39.ts).
const barcodeSchema = z.object({
  barcode: z.string().max(64, 'Must be 64 characters or fewer').optional(),
});
type BarcodeFormValues = z.infer<typeof barcodeSchema>;

// M9-remaining e: Multi-UOM. This is a small standalone schema/form for the
// add-conversion input inside ProductEditPanel — kept separate from
// editSchema/EditFormValues since it edits a child collection, not the
// product's own scalar fields.
const uomConversionSchema = z.object({
  alternateUnitOfMeasure: z.string().min(1, 'Required').max(20),
  conversionFactor: z
    .string()
    .refine((v) => !Number.isNaN(Number(v)) && Number(v) > 0, 'Must be greater than zero'),
});
type UomConversionFormValues = z.infer<typeof uomConversionSchema>;

// Phase 1 closeout (2026-07-18): Variants. Small standalone schema/form for
// the add-variant input inside ProductEditPanel, same separation from
// editSchema as uomConversionSchema above.
const variantSchema = z.object({
  variantSku: z.string().min(1, 'Required').max(50),
  attributes: z.string().min(1, 'Required').max(500),
});
type VariantFormValues = z.infer<typeof variantSchema>;

/** Phase 1 slice — see backend/src/Modules/Inventory for the full CQRS handler. */
export function ProductsPage() {
  const { companyId } = useActiveCompany();
  const activeBrandId = useBrandStore((s) => s.activeBrandId);
  const getBrandInfo = useBrandStore((s) => s.getBrandInfo);
  const queryClient = useQueryClient();
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  // Search and brand filtering run on the server across every product, one page at a time.
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const headerBrand = activeBrandName(getBrandInfo(companyId), activeBrandId);
  const [brandFilter, setBrandFilter] = useState<string>(headerBrand ?? '');
  useEffect(() => {
    setBrandFilter(headerBrand ?? '');
  }, [headerBrand]);
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(t);
  }, [searchInput]);
  useEffect(() => setPage(1), [search, brandFilter]);
  // Barcode/QR support (2026-07-21) — a barcode lookup can find a product outside the current
  // list page (products list is paginated), so the matched product is held here rather than
  // relying solely on `productsQuery`'s current page to contain it.
  const [scannedProduct, setScannedProduct] = useState<ProductDto | null>(null);
  const canCreate = useAuthStore((st) => st.hasPermission('inventory.product.create'));
  const [createOpen, setCreateOpen] = useState(false);
  // Warehouse users scan all day, so the scanner remembers whether it was left open.
  const [showScanner, setShowScanner] = useState(() => localStorage.getItem('fusionos.products.scanner') === '1');
  const toggleScanner = () =>
    setShowScanner((v) => {
      localStorage.setItem('fusionos.products.scanner', v ? '0' : '1');
      return !v;
    });
  const closeEdit = useCallback(() => {
    setEditingProductId(null);
    setScannedProduct(null);
  }, []);

  const productsQuery = useQuery({
    queryKey: ['products', companyId, page, search, brandFilter],
    queryFn: () => {
      const params = new URLSearchParams({ companyId: companyId!, page: String(page), pageSize: String(PAGE_SIZE) });
      if (search) params.set('search', search);
      if (brandFilter) params.set('brand', brandFilter);
      return apiClient.get<PagedResult<ProductDto>>(`/inventory/products?${params.toString()}`);
    },
    enabled: Boolean(companyId),
    placeholderData: (previous) => previous,
  });

  const brandsQuery = useQuery({
    queryKey: ['product-brands', companyId],
    queryFn: () => apiClient.get<string[]>(`/inventory/products/brands?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });
  const totalCount = productsQuery.data?.totalCount ?? 0;
  const lastPage = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<z.input<typeof schema>, unknown, FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { itemType: 'FG' },
  });

  const createProduct = useMutation({
    mutationFn: (values: FormValues) => apiClient.post<ProductDto>('/inventory/products', { companyId, ...values }),
    onSuccess: (product) => {
      reset();
      setCreateOpen(false);
      toast.success('Product created', { description: product?.sku ? `${product.sku} is ready to use.` : undefined });
      queryClient.invalidateQueries({ queryKey: ['products', companyId] });
      queryClient.invalidateQueries({ queryKey: ['product-brands', companyId] });
    },
    onError: (error) => {
      const apiErr = error as { problem?: { title?: string; errors?: Record<string, string[]>; detail?: string } };
      if (apiErr.problem?.errors) {
        for (const [field, messages] of Object.entries(apiErr.problem.errors)) {
          const fieldKey = field.toLowerCase();
          if (fieldKey === 'sku') setError('sku', { message: messages[0] });
          else if (fieldKey === 'name') setError('name', { message: messages[0] });
          else if (fieldKey === 'unitofmeasure') setError('unitOfMeasure', { message: messages[0] });
          else setError(field as keyof FormValues, { message: messages[0] });
        }
      }
    },
  });

  // Soft-deactivate only — hits POST /{id}/deactivate, never a DELETE
  // (apiClient has no `delete` method by design; see shared/api/client.ts).
  const deactivateProduct = useMutation({
    mutationFn: (id: string) => apiClient.post(`/inventory/products/${id}/deactivate`, { companyId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products', companyId] }),
  });

  const closeCreate = () => {
    setCreateOpen(false);
    reset();
  };

  if (!companyId) {
    return <p className="text-text-muted">Set an active Company ID in the header above to manage products.</p>;
  }

  return (
    <div className="space-y-4">
      {brandFilter && (
        <div className="flex items-center gap-2 rounded-control border border-purple/20 bg-purple/10 p-3 text-xs font-semibold text-purple">
          <Tag className="h-4 w-4 shrink-0" />
          <span>Showing only <strong>{brandFilter}</strong> products.</span>
        </div>
      )}
      <CrudListPage<ProductDto>
      title="Products"
      description="Your item master: SKU, unit, type and brand."
      actions={
        <>
          <Button type="button" variant="secondary" aria-pressed={showScanner} onClick={toggleScanner}>
            <ScanBarcode size={16} /> {showScanner ? 'Hide scanner' : 'Scan barcode'}
          </Button>
          {canCreate && (
            <Button type="button" onClick={() => setCreateOpen(true)}>
              <Plus size={16} /> New product
            </Button>
          )}
        </>
      }
      toolbar={
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                type="search"
                inputMode="search"
                aria-label="Search all products"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search SKU, name or brand"
                className="h-10 w-full rounded-control border border-border bg-surface pl-9 pr-3 text-sm"
              />
            </div>
            <div className="flex items-center gap-3">
              <select
                aria-label="Brand"
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="h-10 min-w-0 flex-1 rounded-control border border-border bg-surface px-3 text-sm sm:flex-none"
              >
                <option value="">All brands</option>
                {(brandsQuery.data ?? []).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
                {brandFilter && !(brandsQuery.data ?? []).includes(brandFilter) && (
                  <option value={brandFilter}>{brandFilter} (no products yet)</option>
                )}
              </select>
              <p className="shrink-0 text-xs text-text-muted" aria-live="polite">{productsQuery.isLoading ? 'Loading…' : `${totalCount} found`}</p>
            </div>
          </div>
          {showScanner && (
            <div className="animate-rise-in">
              <BarcodeLookupPanel
                companyId={companyId}
                onFound={(product) => {
                  setScannedProduct(product);
                  setEditingProductId(product.id);
                }}
              />
            </div>
          )}
        </div>
      }
      rows={productsQuery.data?.data}
      isLoading={productsQuery.isLoading}
      isError={productsQuery.isError}
      errorMessage="Could not load products."
      emptyMessage={search || brandFilter ? 'No products match this search.' : 'No products yet. Use "New product" to add the first one.'}
      rowKey={(row) => row.id}
      enablePagination={false}
      enableSearch={false}
      columns={[
        { header: 'SKU', render: (row) => row.sku },
        { header: 'Name', render: (row) => row.name },
        { header: 'Brand', render: (row) => row.brand ?? <span className="text-text-muted">—</span> },
        { header: 'HSN', render: (row) => row.hsnCode ?? <span className="text-amber-600">Missing</span> },
        {
          header: 'Item Type',
          render: (row) => {
            const type = (row.itemType || 'FG').toUpperCase();
            if (type === 'RAW') {
              return <span className="rounded bg-amber-500/10 px-2 py-0.5 font-bold text-amber-600 dark:text-amber-400">🧱 Raw Material</span>;
            }
            if (type === 'WIP') {
              return <span className="rounded bg-blue-500/10 px-2 py-0.5 font-bold text-blue-600 dark:text-blue-400">⚙️ Work In Progress</span>;
            }
            if (type === 'SPARE') {
              return <span className="rounded bg-purple-500/10 px-2 py-0.5 font-bold text-purple-600 dark:text-purple-400">🔧 Spare Part</span>;
            }
            if (type === 'TRAD') {
              return <span className="rounded bg-indigo-500/10 px-2 py-0.5 font-bold text-indigo-600 dark:text-indigo-400">🏷️ Resale Item</span>;
            }
            return <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-600 dark:text-emerald-400">📦 Finished Goods</span>;
          },
        },
        { header: 'UoM', render: (row) => row.unitOfMeasure },
        { header: 'Status', render: (row) => (row.isActive ? 'Active' : 'Inactive') },

        {
          header: 'Actions',
          render: (row) => (
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditingProductId(row.id)}>
                Edit
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={!row.isActive || (deactivateProduct.isPending && deactivateProduct.variables === row.id)}
                onClick={() => deactivateProduct.mutate(row.id)}
              >
                {row.isActive ? 'Deactivate' : 'Deactivated'}
              </Button>
            </div>
          ),
        },
      ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-text-muted">
          {totalCount === 0 ? '' : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, totalCount)} of ${totalCount}`}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span className="text-text-muted">Page {page} of {lastPage}</span>
          <Button type="button" variant="secondary" disabled={page >= lastPage} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      </div>
      {deactivateProduct.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not deactivate that product.</p>
      )}

      <Sheet
        open={createOpen}
        onClose={closeCreate}
        title="New product"
        description="Add an item to your master data."
        footer={
          <>
            <Button type="button" variant="ghost" onClick={closeCreate}>Cancel</Button>
            <Button type="submit" form="create-product-form" loading={isSubmitting || createProduct.isPending}>
              Create product
            </Button>
          </>
        }
      >
        <form id="create-product-form" noValidate onSubmit={handleSubmit((values) => createProduct.mutate(values))} className="grid grid-cols-1 gap-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            SKU *
            <input className="h-10 rounded-control border border-border bg-surface px-3" placeholder="e.g. RAW-PLASTIC-01" autoCapitalize="characters" autoComplete="off" spellCheck={false} {...register('sku')} />
            {errors.sku && <span className="text-xs text-danger">{errors.sku.message}</span>}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Name *
            <input className="h-10 rounded-control border border-border bg-surface px-3" placeholder="e.g. Polypropylene Plastic Granules" {...register('name')} />
            {errors.name && <span className="text-xs text-danger">{errors.name.message}</span>}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Inventory Classification (Item Type) *
            <select className="h-10 rounded-control border border-border bg-surface px-3" {...register('itemType')}>
              <option value="FG">📦 Finished Goods (FG) - Ready to sell</option>
              <option value="RAW">🧱 Raw Material (RAW) - Production input</option>
              <option value="WIP">⚙️ Work In Progress (WIP) - Assembly floor</option>
              <option value="SPARE">🔧 Spares & Consumables (SPARE) - Maintenance</option>
              <option value="TRAD">🏷️ Resale Goods (TRAD) - Direct trading</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Unit of measure *
            <input className="h-10 rounded-control border border-border bg-surface px-3" placeholder="PCS / KG / MTR" autoCapitalize="characters" autoComplete="off" {...register('unitOfMeasure')} />
            {errors.unitOfMeasure && <span className="text-xs text-danger">{errors.unitOfMeasure.message}</span>}
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Brand (optional)
            <input className="h-10 rounded-control border border-border bg-surface px-3" list="product-brand-options" placeholder="e.g. Parker" {...register('brand')} />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
            Description (optional)
            <textarea rows={3} className="rounded-control border border-border bg-surface px-3 py-2" {...register('description')} />
          </label>
          <datalist id="product-brand-options">
            {(brandsQuery.data ?? []).map((b) => <option key={b} value={b} />)}
          </datalist>
          <p className="rounded-control bg-surface-muted p-3 text-xs text-text-muted">
            Selling price is set in Sales → Price lists, and opening stock is entered in Goods movement (MIGO).
          </p>
        </form>
      </Sheet>

      <Sheet
        open={Boolean(editingProductId)}
        onClose={closeEdit}
        title="Edit product"
      >
        {editingProductId && (
          <ProductEditPanel
            companyId={companyId}
            product={
              productsQuery.data?.data.find((p) => p.id === editingProductId) ??
              (scannedProduct?.id === editingProductId ? scannedProduct : null)
            }
            onClose={closeEdit}
          />
        )}
      </Sheet>
    </div>
  );
}

interface ProductEditPanelProps {
  companyId: string;
  product: ProductDto | null;
  onClose: () => void;
}

function ProductEditPanel({ companyId, product, onClose }: ProductEditPanelProps) {
  const queryClient = useQueryClient();

  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<EditFormValues>({
    resolver: zodResolver(editSchema),
    values: product
      ? { name: product.name, unitOfMeasure: product.unitOfMeasure, description: product.description ?? '', brand: product.brand ?? '' }
      : undefined,
  });

  const updateProduct = useMutation({
    mutationFn: (values: EditFormValues) =>
      apiClient.put<ProductDto>(`/inventory/products/${product!.id}`, { companyId, ...values }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products', companyId] });
      queryClient.invalidateQueries({ queryKey: ['product-brands', companyId] });
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        for (const [field, messages] of Object.entries(error.problem.errors)) {
          setError(field as keyof EditFormValues, { message: messages[0] });
        }
      }
    },
  });

  if (!product) return null;

  return (
    <div>
      <p className="mb-4 inline-flex items-center gap-2 rounded-full bg-primary/10 px-3 py-1 font-mono text-xs font-semibold text-primary">{product.sku}</p>
      <form noValidate onSubmit={handleSubmit((values) => updateProduct.mutate(values))} className="grid grid-cols-1 gap-4">
        <label className="flex flex-col gap-1 text-sm">
          Name
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" {...register('name')} />
          {errors.name && <span className="text-xs text-danger">{errors.name.message}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Unit of measure
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" {...register('unitOfMeasure')} />
          {errors.unitOfMeasure && <span className="text-xs text-danger">{errors.unitOfMeasure.message}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Brand
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" placeholder="e.g. Parker" {...register('brand')} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Description (optional)
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" {...register('description')} />
        </label>
        <div className="col-span-2 flex items-center gap-3">
          <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save changes'}</Button>
          {updateProduct.isError && (
            <span role="alert" className="text-sm text-danger">Could not save that product.</span>
          )}
        </div>
      </form>

      <UnitOfMeasureConversionsPanel companyId={companyId} product={product} />
      <ProductVariantsPanel companyId={companyId} product={product} />
      <ProductBarcodePanel companyId={companyId} product={product} />
    </div>
  );
}

interface UnitOfMeasureConversionsPanelProps {
  companyId: string;
  product: ProductDto;
}

// M9-remaining e: Multi-UOM — lets a product record alternate units
// ("BOX" = 12 "PCS") so ordering/receiving/dispatching can happen in
// whichever unit is convenient; conversion into the base UOM for
// ledger/costing consistency is done by the caller at the point of use
// (see ProductUnitOfMeasureConversion.cs doc comment — this codebase has
// no synchronous cross-module aggregate reads, so the math lives wherever
// the alternate-UOM quantity is captured, not here).
function UnitOfMeasureConversionsPanel({ companyId, product }: UnitOfMeasureConversionsPanelProps) {
  const queryClient = useQueryClient();

  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<UomConversionFormValues>({
    resolver: zodResolver(uomConversionSchema),
  });

  const addConversion = useMutation({
    mutationFn: (values: UomConversionFormValues) =>
      apiClient.post<ProductDto>(`/inventory/products/${product.id}/unit-of-measure-conversions`, {
        companyId,
        alternateUnitOfMeasure: values.alternateUnitOfMeasure,
        conversionFactor: Number(values.conversionFactor),
      }),
    onSuccess: () => {
      reset();
      queryClient.invalidateQueries({ queryKey: ['products', companyId] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        for (const [field, messages] of Object.entries(error.problem.errors)) {
          setError(field as keyof UomConversionFormValues, { message: messages[0] });
        }
      }
    },
  });

  // Modeled as a POST action, not a DELETE — apiClient has no `delete` method by design.
  const removeConversion = useMutation({
    mutationFn: (alternateUnitOfMeasure: string) =>
      apiClient.post<ProductDto>(`/inventory/products/${product.id}/unit-of-measure-conversions/remove`, { companyId, alternateUnitOfMeasure }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products', companyId] }),
  });

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="mb-2 text-sm font-semibold text-text">Alternate units of measure</h3>
      {product.unitOfMeasureConversions.length === 0 ? (
        <p className="text-sm text-text-muted">No alternate units recorded — base unit is {product.unitOfMeasure}.</p>
      ) : (
        <table className="mb-3 w-full text-sm">
          <thead>
            <tr className="text-left text-text-muted">
              <th className="pb-1">Alternate unit</th>
              <th className="pb-1">1 alt. unit =</th>
              <th className="pb-1"></th>
            </tr>
          </thead>
          <tbody>
            {product.unitOfMeasureConversions.map((c) => (
              <tr key={c.alternateUnitOfMeasure} className="border-t border-border">
                <td className="py-1">{c.alternateUnitOfMeasure}</td>
                <td className="py-1">{c.conversionFactor} {product.unitOfMeasure}</td>
                <td className="py-1 text-right">
                  <Button
                    type="button"
                    variant="danger"
                    disabled={removeConversion.isPending && removeConversion.variables === c.alternateUnitOfMeasure}
                    onClick={() => removeConversion.mutate(c.alternateUnitOfMeasure)}
                  >
                    Remove
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form noValidate
        onSubmit={handleSubmit((values) => addConversion.mutate(values))}
        className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end"
      >
        <label className="flex flex-col gap-1 text-sm">
          Alternate unit
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" placeholder="BOX" {...register('alternateUnitOfMeasure')} />
          {errors.alternateUnitOfMeasure && <span className="text-xs text-danger">{errors.alternateUnitOfMeasure.message}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Conversion factor (in {product.unitOfMeasure})
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" {...register('conversionFactor')} />
          {errors.conversionFactor && <span className="text-xs text-danger">{errors.conversionFactor.message}</span>}
        </label>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Add / update unit'}</Button>
      </form>
      {addConversion.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not save that unit conversion.</p>
      )}
      {removeConversion.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not remove that unit conversion.</p>
      )}
    </div>
  );
}

interface ProductVariantsPanelProps {
  companyId: string;
  product: ProductDto;
}

// Phase 1 closeout (2026-07-18): Variants — records each sellable variation
// of this product (e.g. a color/size combination) as its own variant SKU.
// Attributes is a free-form description, not a structured attribute set (see
// ProductVariant.cs doc comment); deactivating a variant never removes the
// row (soft-deactivate only, same convention as the product itself).
function ProductVariantsPanel({ companyId, product }: ProductVariantsPanelProps) {
  const queryClient = useQueryClient();
  const [expandedVariantId, setExpandedVariantId] = useState<string | null>(null);

  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<VariantFormValues>({
    resolver: zodResolver(variantSchema),
  });

  const addVariant = useMutation({
    mutationFn: (values: VariantFormValues) =>
      apiClient.post<ProductDto>(`/inventory/products/${product.id}/variants`, {
        companyId,
        variantSku: values.variantSku,
        attributes: values.attributes,
      }),
    onSuccess: () => {
      reset();
      queryClient.invalidateQueries({ queryKey: ['products', companyId] });
    },
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        for (const [field, messages] of Object.entries(error.problem.errors)) {
          setError(field as keyof VariantFormValues, { message: messages[0] });
        }
      }
    },
  });

  const deactivateVariant = useMutation({
    mutationFn: (variantId: string) =>
      apiClient.post<ProductDto>(`/inventory/products/${product.id}/variants/${variantId}/deactivate`, { companyId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products', companyId] }),
  });

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="mb-2 text-sm font-semibold text-text">Variants</h3>
      {product.variants.length === 0 ? (
        <p className="text-sm text-text-muted">No variants recorded yet.</p>
      ) : (
        <table className="mb-3 w-full text-sm">
          <thead>
            <tr className="text-left text-text-muted">
              <th className="pb-1">Variant SKU</th>
              <th className="pb-1">Attributes (free-text)</th>
              <th className="pb-1">Status</th>
              <th className="pb-1"></th>
            </tr>
          </thead>
          <tbody>
            {product.variants.map((v) => (
              <Fragment key={v.id}>
                <tr className="border-t border-border">
                  <td className="py-1">{v.variantSku}</td>
                  <td className="py-1">{v.attributes}</td>
                  <td className="py-1">{v.isActive ? 'Active' : 'Inactive'}</td>
                  <td className="py-1 text-right">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setExpandedVariantId(expandedVariantId === v.id ? null : v.id)}
                      >
                        {expandedVariantId === v.id ? 'Hide attributes' : 'Structured attributes'}
                      </Button>
                      {v.isActive && (
                        <Button
                          type="button"
                          variant="danger"
                          disabled={deactivateVariant.isPending && deactivateVariant.variables === v.id}
                          onClick={() => deactivateVariant.mutate(v.id)}
                        >
                          Deactivate
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
                {expandedVariantId === v.id && (
                  <tr className="border-t border-border">
                    <td colSpan={4} className="py-2">
                      <VariantAttributeValuesPanel companyId={companyId} productId={product.id} variantId={v.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      <form noValidate
        onSubmit={handleSubmit((values) => addVariant.mutate(values))}
        className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end"
      >
        <label className="flex flex-col gap-1 text-sm">
          Variant SKU
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" placeholder={`${product.sku}-RED-M`} {...register('variantSku')} />
          {errors.variantSku && <span className="text-xs text-danger">{errors.variantSku.message}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Attributes
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" placeholder="Color: Red, Size: M" {...register('attributes')} />
          {errors.attributes && <span className="text-xs text-danger">{errors.attributes.message}</span>}
        </label>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Add variant'}</Button>
      </form>
      {addVariant.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not save that variant.</p>
      )}
      {deactivateVariant.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not deactivate that variant.</p>
      )}
    </div>
  );
}

interface ProductVariantAttributeValueDto {
  id: string;
  productId: string;
  variantId: string;
  attributeDefinitionId: string;
  attributeDefinitionName: string;
  attributeValueId: string;
  attributeValue: string;
}

interface VariantAttributeValuesPanelProps {
  companyId: string;
  productId: string;
  variantId: string;
}

// Structured attribute schema (AttributeDefinitionsPanel below) applied to
// this specific variant — the reusable counterpart to the free-text
// Attributes column above. Assigning a value under a definition the variant
// already carries a value for replaces it (upsert — see
// AssignAttributeValueToVariantCommand.cs's doc comment), so there is no
// separate "edit" action, only assign/remove.
function VariantAttributeValuesPanel({ companyId, productId, variantId }: VariantAttributeValuesPanelProps) {
  const queryClient = useQueryClient();
  const [selectedDefinitionId, setSelectedDefinitionId] = useState('');
  const [selectedValueId, setSelectedValueId] = useState('');

  const assignmentsQuery = useQuery({
    queryKey: ['variant-attribute-values', companyId, productId, variantId],
    queryFn: () =>
      apiClient.get<ProductVariantAttributeValueDto[]>(
        `/inventory/products/${productId}/variants/${variantId}/attribute-values?companyId=${companyId}`,
      ),
    enabled: Boolean(companyId && productId && variantId),
  });

  const definitionsQuery = useQuery({
    queryKey: ['attribute-definitions', companyId],
    queryFn: () => apiClient.get<PagedResult<AttributeDefinitionDto>>(`/inventory/attribute-definitions?companyId=${companyId}&page=1&pageSize=50`),
    enabled: Boolean(companyId),
  });

  const valuesQuery = useQuery({
    queryKey: ['attribute-values', companyId, selectedDefinitionId],
    queryFn: () => apiClient.get<AttributeValueDto[]>(`/inventory/attribute-definitions/${selectedDefinitionId}/values?companyId=${companyId}`),
    enabled: Boolean(companyId && selectedDefinitionId),
  });

  const assignValue = useMutation({
    mutationFn: (attributeValueId: string) =>
      apiClient.post<ProductVariantAttributeValueDto>(`/inventory/products/${productId}/variants/${variantId}/attribute-values`, {
        companyId,
        attributeValueId,
      }),
    onSuccess: () => {
      setSelectedValueId('');
      queryClient.invalidateQueries({ queryKey: ['variant-attribute-values', companyId, productId, variantId] });
    },
  });

  // Modeled as a POST action, not a DELETE — same convention as RemoveUnitOfMeasureConversion.
  const removeValue = useMutation({
    mutationFn: (assignmentId: string) =>
      apiClient.post(`/inventory/products/${productId}/variants/${variantId}/attribute-values/${assignmentId}/remove`, { companyId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['variant-attribute-values', companyId, productId, variantId] }),
  });

  const activeDefinitions = (definitionsQuery.data?.data ?? []).filter((d) => d.isActive);
  const activeValues = (valuesQuery.data ?? []).filter((v) => v.isActive);

  return (
    <div className="rounded-md border border-border bg-surface-muted p-3">
      <h4 className="mb-2 text-xs font-semibold uppercase text-text-muted">Structured attribute values</h4>
      {assignmentsQuery.data && assignmentsQuery.data.length > 0 ? (
        <ul className="mb-3 flex flex-wrap gap-2">
          {assignmentsQuery.data.map((a) => (
            <li key={a.id} className="flex items-center gap-1 rounded-full border border-border bg-surface px-2 py-0.5 text-xs">
              <span>{a.attributeDefinitionName}: {a.attributeValue}</span>
              <button
                type="button"
                aria-label={`Remove ${a.attributeDefinitionName} ${a.attributeValue}`}
                className="text-danger disabled:opacity-50"
                disabled={removeValue.isPending && removeValue.variables === a.id}
                onClick={() => removeValue.mutate(a.id)}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mb-3 text-xs text-text-muted">No structured attribute values assigned yet.</p>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs">
          Attribute
          <select
            className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
            value={selectedDefinitionId}
            onChange={(e) => {
              setSelectedDefinitionId(e.target.value);
              setSelectedValueId('');
            }}
          >
            <option value="">Select…</option>
            {activeDefinitions.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Value
          <select
            className="rounded-md border border-border bg-surface px-2 py-1 text-sm"
            value={selectedValueId}
            onChange={(e) => setSelectedValueId(e.target.value)}
            disabled={!selectedDefinitionId}
          >
            <option value="">Select…</option>
            {activeValues.map((v) => (
              <option key={v.id} value={v.id}>{v.value}</option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          disabled={!selectedValueId || assignValue.isPending}
          onClick={() => assignValue.mutate(selectedValueId)}
        >
          {assignValue.isPending ? 'Assigning…' : 'Assign'}
        </Button>
      </div>
      {activeDefinitions.length === 0 && (
        <p className="mt-2 text-xs text-text-muted">No attribute definitions yet — create one below in Attribute Definitions.</p>
      )}
      {assignValue.isError && (
        <p role="alert" className="mt-2 text-xs text-danger">Could not assign that attribute value.</p>
      )}
      {removeValue.isError && (
        <p role="alert" className="mt-2 text-xs text-danger">Could not remove that attribute value.</p>
      )}
    </div>
  );
}

interface BarcodeLookupPanelProps {
  companyId: string;
  onFound: (product: ProductDto) => void;
}

// Barcode/QR support (2026-07-21) — the actual point of this feature for a warehouse worker: a
// USB barcode scanner "gun" behaves exactly like a keyboard (types the encoded characters, then
// Enter), so a plain text input that reacts to Enter is all a scanner integration needs — no
// camera/decoding code required on this end. Hits GET by-barcode/{barcode} (new
// GetProductByBarcodeQuery, gated by the existing "inventory.product.read" permission).
function BarcodeLookupPanel({ companyId, onFound }: BarcodeLookupPanelProps) {
  const [barcodeInput, setBarcodeInput] = useState('');

  const lookup = useMutation({
    mutationFn: (barcode: string) =>
      apiClient.get<ProductDto>(`/inventory/products/by-barcode/${encodeURIComponent(barcode)}?companyId=${companyId}`),
    onSuccess: (product) => onFound(product),
  });

  const notFound = lookup.isError && lookup.error instanceof ApiError && lookup.error.problem.status === 404;
  const trimmedInput = barcodeInput.trim();

  const runLookup = () => {
    if (trimmedInput) lookup.mutate(trimmedInput);
  };

  return (
    <Card className="mb-6">
      <h2 className="mb-1 text-sm font-semibold text-text">Scan / look up by barcode</h2>
      <p className="mb-3 text-xs text-text-muted">
        Scan with a USB barcode scanner (it types the code and presses Enter for you) or type a
        barcode/QR value and press Enter — jumps straight to that product below.
      </p>
      <div className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-sm">
          Barcode
          <input
            className="rounded-md border border-border bg-surface px-2 py-1.5"
            value={barcodeInput}
            onChange={(event) => setBarcodeInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                runLookup();
              }
            }}
          />
        </label>
        <Button type="button" disabled={!trimmedInput || lookup.isPending} onClick={runLookup}>
          {lookup.isPending ? 'Looking up…' : 'Look up'}
        </Button>
      </div>
      {lookup.isSuccess && (
        <p className="mt-2 text-sm text-text">
          Found <strong>{lookup.data.sku}</strong> — {lookup.data.name}. Opened it below.
        </p>
      )}
      {notFound && (
        <p role="alert" className="mt-2 text-sm text-danger">No product matches barcode &quot;{trimmedInput}&quot;.</p>
      )}
      {lookup.isError && !notFound && (
        <p role="alert" className="mt-2 text-sm text-danger">Could not look up that barcode.</p>
      )}
    </Card>
  );
}

interface ProductBarcodePanelProps {
  companyId: string;
  product: ProductDto;
}

// Barcode/QR support (2026-07-21) — assigns/clears the product's single canonical barcode/QR-
// payload value (see Product.AssignBarcode's doc comment for the full scope decision: this
// stores the VALUE and looks up by it, it doesn't render QR images itself). Clearing the field
// and saving sends barcode: null, which AssignProductBarcodeCommand treats as "remove it".
function ProductBarcodePanel({ companyId, product }: ProductBarcodePanelProps) {
  const queryClient = useQueryClient();

  const { register, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<BarcodeFormValues>({
    resolver: zodResolver(barcodeSchema),
    values: { barcode: product.barcode ?? '' },
  });

  const assignBarcode = useMutation({
    mutationFn: (values: BarcodeFormValues) =>
      apiClient.post<ProductDto>(`/inventory/products/${product.id}/barcode`, {
        companyId,
        barcode: values.barcode?.trim() ? values.barcode.trim() : null,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products', companyId] }),
    onError: (error) => {
      if (error instanceof ApiError && error.problem.errors) {
        for (const [field, messages] of Object.entries(error.problem.errors)) {
          setError(field as keyof BarcodeFormValues, { message: messages[0] });
        }
      }
    },
  });

  return (
    <div className="mt-6 border-t border-border pt-4">
      <h3 className="mb-2 text-sm font-semibold text-text">Barcode / QR value</h3>
      <p className="mb-3 text-xs text-text-muted">
        FusionOS stores one canonical barcode/QR-payload string per product and can look products
        up by it (e.g. from a USB scanner gun) — see the lookup box above. It does not generate QR
        images itself; encode this same value with your label printer/software for QR or other
        symbologies. A scannable Code 39 barcode (uppercase A-Z, 0-9, and - . $ / + % space only)
        can be previewed below whenever the value fits that character set.
      </p>
      <form noValidate onSubmit={handleSubmit((values) => assignBarcode.mutate(values))} className="flex items-end gap-2">
        <label className="flex flex-1 flex-col gap-1 text-sm">
          Barcode value
          <input className="rounded-md border border-border bg-surface px-2 py-1.5" placeholder="e.g. 012345678905" {...register('barcode')} />
          {errors.barcode && <span className="text-xs text-danger">{errors.barcode.message}</span>}
        </label>
        <Button type="submit" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Save barcode'}</Button>
      </form>
      {assignBarcode.isError && (
        <p role="alert" className="mt-2 text-sm text-danger">
          Could not save that barcode — it may already be assigned to another product.
        </p>
      )}
      {product.barcode && (
        <div className="mt-4">
          <BarcodeLabel value={product.barcode} />
        </div>
      )}
    </div>
  );
}
