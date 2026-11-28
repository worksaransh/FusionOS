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
