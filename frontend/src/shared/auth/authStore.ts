import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { queryClient } from '../api/queryClient';

const LAST_USER_KEY = 'fusionos.last-user-id';

/** Id of the user who was signed in before the current sign-in page appeared (null if none). */
export function lastSignedInUserId(): string | null {
  return sessionStorage.getItem(LAST_USER_KEY);
}

/**
 * Holds the signed-in session (07_SECURITY.md). Access token lives here only
 * (attached as a Bearer header by shared/api/client.ts); the refresh token is
 * persisted too so a page reload doesn't force a fresh login — apiClient
 * silently exchanges it for a new access token on the first 401.
 */
export interface AuthSession {
  userId: string;
  email: string;
  fullName: string;
  companyId: string | null;
  branchId: string | null;
  permissions: string[];
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  /** Name of the user's role in the signed-in company (e.g. "Accountant"). */
  roleName?: string | null;
}

interface AuthState {
  session: AuthSession | null;
  setSession: (session: AuthSession) => void;
  clearSession: () => void;
  hasPermission: (code: string) => boolean;
  /**
   * True if the signed-in user holds at least one permission code under the
   * given module prefix (e.g. "sales" matches "sales.customer.read",
   * "sales.invoice.create", …) regardless of the read/write suffix — used to
   * decide whether a whole module's nav link/route is worth showing at all
   * (RBAC gating, 07_SECURITY.md — this is a UX nicety on top of the
   * backend's real IRequirePermission enforcement, not a substitute for it).
   */
  hasPermissionPrefix: (prefix: string) => boolean;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      session: null,
      setSession: (session) => set({ session }),
      clearSession: () => {
        const previous = get().session?.userId;
        if (previous) sessionStorage.setItem(LAST_USER_KEY, previous);
        // Drop every cached API response: the next person to sign in on this
        // browser must not see the previous user's figures.
        queryClient.clear();
        set({ session: null });
      },
      hasPermission: (code) => get().session?.permissions.includes(code) ?? false,
      hasPermissionPrefix: (prefix) =>
        get().session?.permissions.some((p) => p === prefix || p.startsWith(`${prefix}.`)) ?? false,
    }),
    { name: 'fusionos.auth-session' },
  ),
);
