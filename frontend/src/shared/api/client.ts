/**
 * Thin fetch wrapper shared by every module's API calls. Understands the
 * RFC 7807 Problem Details error envelope every FusionOS endpoint returns
 * (08_API_STANDARDS.md §6) so components can render one consistent error UI.
 * Also attaches the signed-in session's access token (07_SECURITY.md) and
 * silently rotates it via the refresh token on the first 401 a request hits.
 */
import { useAuthStore, type AuthSession } from '../auth/authStore';

export interface ProblemDetails {
  type?: string;
  title: string;
  status: number;
  /** RFC 7807 human-readable explanation, when the API supplies one. */
  detail?: string;
  traceId?: string;
  errors?: Record<string, string[]>;
}

export class ApiError extends Error {
  problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.title);
    this.problem = problem;
  }
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

interface AuthResultResponse {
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
}

function toSession(dto: AuthResultResponse): AuthSession {
  return { ...dto };
}

// Coalesces concurrent 401s onto a single in-flight refresh call rather than
// firing one refresh request per failed request.
let refreshInFlight: Promise<boolean> | null = null;

const SESSION_STORAGE_KEY = 'fusionos.auth-session';

/** Session as currently persisted by any tab (zustand persist format). */
function readPersistedSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    return raw ? ((JSON.parse(raw) as { state?: { session?: AuthSession | null } }).state?.session ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Refresh tokens are single-use (rotated on every refresh), so two tabs must
 * never refresh with the same token: the second would be rejected and log
 * every tab out. The refresh runs under a cross-tab Web Lock; inside it, if
 * another tab already rotated the token, this tab adopts that session instead
 * of refreshing again.
 */
async function withRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  return locks ? locks.request('fusionos-token-refresh', fn) : fn();
}

async function refreshAccessToken(): Promise<boolean> {
  const session = useAuthStore.getState().session;
  if (!session) return false;
  const staleRefreshToken = session.refreshToken;

  if (!refreshInFlight) {
    refreshInFlight = withRefreshLock(async () => {
      try {
        const persisted = readPersistedSession();
        if (persisted && persisted.refreshToken !== staleRefreshToken) {
          useAuthStore.getState().setSession(persisted);
          return true;
        }

        const response = await fetch(`${BASE_URL}/core/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: staleRefreshToken }),
        });
        if (!response.ok) return false;

        const dto = (await response.json()) as AuthResultResponse;
        useAuthStore.getState().setSession(toSession(dto));
        return true;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    });
  }

  return refreshInFlight;
}

// Keep every tab on the latest session when another tab signs in, refreshes
// or signs out.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === SESSION_STORAGE_KEY) void useAuthStore.persist.rehydrate();
  });
}

async function request<T>(path: string, init?: RequestInit, isRetry = false): Promise<T> {
  const session = useAuthStore.getState().session;

  const response = await fetch(`${BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(session ? { Authorization: `Bearer ${session.accessToken}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 401 && !isRetry && session) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return request<T>(path, init, true);
    }
    // Refresh token is also expired/revoked — the session is truly over.
    // RequireAuth (app/RequireAuth.tsx) reacts to session becoming null and
    // redirects to /login.
    useAuthStore.getState().clearSession();
  }

  if (!response.ok) {
    const problem = (await response.json().catch(() => ({
      title: response.statusText,
      status: response.status,
    }))) as ProblemDetails;
    throw new ApiError(problem);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export const apiClient = {
  get: <T>(path: string) => request<T>(path, { method: 'GET' }),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
