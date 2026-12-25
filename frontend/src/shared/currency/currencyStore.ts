import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface CurrencyInfo {
  code: string;
  symbol: string;
  name: string;
  locale: string;
}

export const SUPPORTED_CURRENCIES: Record<string, CurrencyInfo> = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', locale: 'en-IN' },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', locale: 'en-US' },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', locale: 'en-IE' },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', locale: 'en-GB' },
  AED: { code: 'AED', symbol: 'د.إ', name: 'UAE Dirham', locale: 'ar-AE' },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', locale: 'en-SG' },
  CAD: { code: 'CAD', symbol: 'C$', name: 'Canadian Dollar', locale: 'en-CA' },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', locale: 'en-AU' },
};

interface CurrencyState {
  currencyCode: string;
  setCurrencyCode: (code: string) => void;
  getCurrencyInfo: () => CurrencyInfo;
  formatCurrency: (amount: number) => string;
}

export const useCurrency = create<CurrencyState>()(
  persist(
    (set, get) => ({
      currencyCode: 'INR',
      setCurrencyCode: (code) => {
        const uppercase = code.toUpperCase();
        if (SUPPORTED_CURRENCIES[uppercase]) {
          set({ currencyCode: uppercase });
        } else {
          set({ currencyCode: uppercase });
        }
      },
      getCurrencyInfo: () => {
        const code = get().currencyCode.toUpperCase();
        return SUPPORTED_CURRENCIES[code] || {
          code,
          symbol: code,
          name: code,
          locale: 'en-US',
        };
      },
      formatCurrency: (amount: number) => {
        const info = get().getCurrencyInfo();
        try {
          return new Intl.NumberFormat(info.locale, {
            style: 'currency',
            currency: info.code,
            maximumFractionDigits: 2,
          }).format(amount);
        } catch {
          return `${info.symbol}${amount.toLocaleString()}`;
        }
      },
    }),
    { name: 'fusionos.active-currency' }
  )
);

/**
 * Global helper function to format currency amounts anywhere in the app
 */
export function formatCurrencyAmount(amount: number, overrideCode?: string): string {
  const code = overrideCode || useCurrency.getState().currencyCode;
  const info = SUPPORTED_CURRENCIES[code.toUpperCase()] || {
    code,
    symbol: code,
    name: code,
    locale: 'en-IN',
  };
  try {
    return new Intl.NumberFormat(info.locale, {
      style: 'currency',
      currency: info.code,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${info.symbol}${amount.toLocaleString()}`;
  }
}

/** Short form for KPI tiles: ₹1.6L, ₹2.4Cr (en-IN) or $1.2M. The full amount belongs in a title/tooltip. */
export function formatCurrencyCompact(amount: number, overrideCode?: string): string {
  const code = overrideCode || useCurrency.getState().currencyCode;
  const info = SUPPORTED_CURRENCIES[code.toUpperCase()] || { code, symbol: code, name: code, locale: 'en-IN' };
  if (Math.abs(amount) < 100000) return formatCurrencyAmount(amount, code).replace(/\.00$/, '');
  try {
    return new Intl.NumberFormat(info.locale, {
      style: 'currency',
      currency: info.code,
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(amount);
  } catch {
    return formatCurrencyAmount(amount, code);
  }
}
