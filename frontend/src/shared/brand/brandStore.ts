import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface BrandInfo {
  id: string;
  code: string;
  name: string;
  tagline?: string;
  category?: string;
}

interface BrandState {
  activeBrandId: string; // 'ALL' or brand ID/code
  setActiveBrandId: (brandId: string) => void;
  getBrandInfo: (companyId: string) => BrandInfo[];
}

export const useBrandStore = create<BrandState>()(
  persist(
    (set, get) => ({
      activeBrandId: 'ALL',
      setActiveBrandId: (brandId) => set({ activeBrandId: brandId }),
      getBrandInfo: (companyId) => {
        if (!companyId) return [];
        const saved = localStorage.getItem(`fusionos.brands.${companyId}`);
        if (saved) {
          try {
            return JSON.parse(saved);
          } catch {
            return [];
          }
        }
        return [
          { id: 'b1', code: 'BRD-01', name: 'Primary Core Brand', category: 'General' },
        ];
      },
    }),
    { name: 'fusionos.active-brand-store' }
  )
);

/**
 * Brand name to filter products by for the header's active brand (matched on
 * the product's Brand field), or null when "All brands" is selected.
 */
export function activeBrandName(brands: BrandInfo[], activeBrandId: string): string | null {
  if (!activeBrandId || activeBrandId === 'ALL') return null;
  const hit = brands.find((b) => b.code === activeBrandId || b.id === activeBrandId);
  return hit?.name ?? activeBrandId;
}

/** Profile brands plus brand names already used on products, without duplicates. */
export function mergeBrands(profileBrands: BrandInfo[], productBrands: string[] | undefined): BrandInfo[] {
  const seen = new Set(profileBrands.map((b) => b.name.trim().toLowerCase()));
  const extra = (productBrands ?? [])
    .filter((name) => !seen.has(name.trim().toLowerCase()))
    .map((name) => ({ id: `product:${name}`, code: name, name }));
  return [...profileBrands, ...extra];
}
