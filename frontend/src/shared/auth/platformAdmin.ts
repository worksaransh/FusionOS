import type { AuthSession } from './authStore';

/**
 * The "FusionOS Central SaaS" tenant. Only users signed in to this company are
 * platform administrators — the same rule the backend applies when listing every
 * tenant (ListCompaniesQueryHandler). Email patterns are NOT a reliable signal:
 * any company can register an address that looks like ours.
 */
export const PLATFORM_COMPANY_ID = '798259ea-37b6-4bbe-be8c-f2170730ecce';

export function isPlatformAdminSession(session: AuthSession | null | undefined): boolean {
  return session?.companyId === PLATFORM_COMPANY_ID;
}
