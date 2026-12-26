import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Coins, Tag, Menu, Moon, Sun, Search, LogOut, X, Bell, CheckSquare, Sparkles, LayoutDashboard, Layers, Package, Warehouse as WarehouseIcon, ShoppingBag, TrendingUp, DollarSign, Factory, Users, UserCheck, ShieldCheck, Wrench, BarChart3, Bot, Grid, Cable, Building2, ChevronDown } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useActiveCompany } from '../../shared/company/useActiveCompany';
import { useAuthStore } from '../../shared/auth/authStore';
import { useCurrency, SUPPORTED_CURRENCIES } from '../../shared/currency/currencyStore';
import { useBrandStore, mergeBrands } from '../../shared/brand/brandStore';
import { apiClient } from '../../shared/api/client';
import type { PagedResult } from '../../shared/api/types';
import { MODULES } from '../modules';
import { WORKFLOWS, screenPath } from '../screens';
import { CommandPalette } from './CommandPalette';
import { TcodeBar } from './TcodeBar';
import { isPlatformAdminSession } from '../../shared/auth/platformAdmin';

function useUnreadNotificationCount(companyId: string) {
  const query = useQuery({
    queryKey: ['unread-notification-count', companyId],
    queryFn: () => apiClient.get<PagedResult<unknown>>(`/core/notifications?companyId=${companyId}&unreadOnly=true&page=1&pageSize=1`),
    enabled: Boolean(companyId),
    refetchInterval: 60_000,
  });
  return query.data?.totalCount ?? 0;
}

const moduleIcons: Record<string, React.ReactNode> = {
  core: <Layers size={16} />,
  inventory: <Package size={16} />,
  warehouse: <WarehouseIcon size={16} />,
  procurement: <ShoppingBag size={16} />,
  sales: <TrendingUp size={16} />,
  finance: <DollarSign size={16} />,
  manufacturing: <Factory size={16} />,
  crm: <Users size={16} />,
  hrms: <UserCheck size={16} />,
  quality: <ShieldCheck size={16} />,
  maintenance: <Wrench size={16} />,
  bi: <BarChart3 size={16} />,
  ai: <Bot size={16} />,
  marketplace: <Grid size={16} />,
  integration_hub: <Cable size={16} />,
};

interface NavSubItem { label: string; to: string; permission?: string; stage: string }

/** Sidebar structure: category -> module -> optional deep-linked sub-items. */
const NAV_GROUPS: Array<{ title: string; modules: string[] }> = [
  { title: 'Supply Chain', modules: ['inventory', 'warehouse', 'procurement'] },
  { title: 'Commercial', modules: ['sales', 'crm'] },
  { title: 'Finance', modules: ['finance'] },
  { title: 'Production & Quality', modules: ['manufacturing', 'quality', 'maintenance'] },
  { title: 'People', modules: ['hrms'] },
  { title: 'Intelligence & Ecosystem', modules: ['bi', 'ai', 'marketplace', 'integration_hub'] },
  { title: 'Platform', modules: ['core'] },
];

/** Sub-items come from the screen registry: one entry per workflow step, in order. */
const MODULE_SUBITEMS: Record<string, NavSubItem[]> = Object.fromEntries(
  Object.entries(WORKFLOWS).map(([module, wf]) => [
    module,
    wf.screens.map((sc) => ({ label: sc.title, to: screenPath(module, sc), permission: sc.permission ?? wf.permission, stage: sc.stage.replace(/^\d+\s*·\s*/, '') })),
  ]),
);

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex min-h-10 items-center gap-2.5 rounded-control px-2.5 py-2 transition-colors pointer-coarse:min-h-11 ${
    isActive ? 'bg-primary text-primary-foreground font-medium shadow-card' : 'text-text-secondary hover:bg-surface-muted hover:text-text'
  }`;

/** Bottom tab bar on phones: Home + the first three of these the role can open + Menu. */
const TAB_MODULES: Array<{ name: string; label: string; icon: React.ReactNode }> = [
  { name: 'sales', label: 'Sales', icon: <TrendingUp size={20} /> },
  { name: 'procurement', label: 'Purchase', icon: <ShoppingBag size={20} /> },
  { name: 'inventory', label: 'Stock', icon: <Package size={20} /> },
  { name: 'finance', label: 'Finance', icon: <DollarSign size={20} /> },
  { name: 'manufacturing', label: 'Production', icon: <Factory size={20} /> },
  { name: 'crm', label: 'CRM', icon: <Users size={20} /> },
  { name: 'hrms', label: 'People', icon: <UserCheck size={20} /> },
];

function tabClass(active: boolean) {
  return `press relative flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
    active ? 'text-primary after:absolute after:top-0 after:h-0.5 after:w-8 after:rounded-full after:bg-primary' : 'text-text-muted hover:text-text'
  }`;
}

function isSubActive(sub: NavSubItem, pathname: string, search: string): boolean {
  const [subPath, subQuery] = sub.to.split('?');
  if (pathname !== subPath) return false;
  const want = new URLSearchParams(subQuery ?? '').get('tab');
  const cur = new URLSearchParams(search).get('tab');
  return want ? want === cur : !cur;
}

export function AppShell() {
  const { theme, toggleTheme } = useTheme();
  const { companyId, setCompanyId } = useActiveCompany();
  const session = useAuthStore((s) => s.session);
  const clearSession = useAuthStore((s) => s.clearSession);
  const hasPermissionPrefix = useAuthStore((s) => s.hasPermissionPrefix);
  const hasPermission = useAuthStore((s) => s.hasPermission);
  const navigate = useNavigate();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const unreadCount = useUnreadNotificationCount(companyId);
  const location = useLocation();
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());
  const toggleKey = (key: string) =>
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  // Keep the group/module containing the current page expanded.
  useEffect(() => {
    const seg = location.pathname.split('/')[1];
    const group = NAV_GROUPS.find((g) => g.modules.includes(seg));
    if (!group) return;
    setOpenKeys((prev) => {
      if (prev.has('g:' + group.title) && prev.has('m:' + seg)) return prev;
      const next = new Set(prev);
      next.add('g:' + group.title);
      next.add('m:' + seg);
      return next;
    });
  }, [location.pathname]);

  const { currencyCode, setCurrencyCode } = useCurrency();
  const { activeBrandId, setActiveBrandId, getBrandInfo } = useBrandStore();
  const productBrandsQuery = useQuery({
    queryKey: ['product-brands', companyId],
    queryFn: () => apiClient.get<string[]>(`/inventory/products/brands?companyId=${companyId}`),
    enabled: Boolean(companyId) && hasPermission('inventory.product.read'),
  });
  const availableBrands = mergeBrands(getBrandInfo(companyId), productBrandsQuery.data);

  const isPlatformAdmin = useMemo(() => isPlatformAdminSession(session), [session]);

  const allCompaniesQuery = useQuery({
    queryKey: ['header-all-companies'],
    queryFn: () => apiClient.get<PagedResult<{ id: string; name: string; legalName: string }>>('/core/companies?page=1&pageSize=50'),
    enabled: isPlatformAdmin,
  });

  const companyCurrencyQuery = useQuery({
    queryKey: ['company-currency', companyId],
    queryFn: () => apiClient.get<{ name: string; legalName: string; baseCurrency: string }>(`/core/companies/${companyId}`),
    enabled: Boolean(companyId),
  });

  useEffect(() => {
    if (session?.companyId && session.companyId !== companyId) {
      setCompanyId(session.companyId);
    }
  }, [session?.companyId, companyId, setCompanyId]);

  useEffect(() => {
    if (companyCurrencyQuery.data?.baseCurrency) {
      setCurrencyCode(companyCurrencyQuery.data.baseCurrency);
    }
  }, [companyCurrencyQuery.data?.baseCurrency, setCurrencyCode]);

  const isStaffMember = useMemo(() => {
    if (!session?.email) return false;
    const email = session.email.toLowerCase();
    const savedStaff = localStorage.getItem(`fusionos.staff_accounts.${companyId}`);
    if (savedStaff) {
      try {
        const staffList: Array<{ email: string; teamName: string }> = JSON.parse(savedStaff);
        return staffList.some((s) => s.email.toLowerCase() === email);
      } catch {
        return false;
      }
    }
    return false;
  }, [session?.email, companyId]);

  // Company Profile edits company-wide details, so it follows the permission, not the email.
  const isCompanyOwner = Boolean(session?.permissions.includes('core.company.update'));

  const visibleModules = useMemo(() => {
    const permitted = MODULES.filter((module) => hasPermissionPrefix(module.name));

    // If signed-in user is a provisioned staff member
    if (session?.email && isStaffMember) {
      const email = session.email.toLowerCase();
      const savedStaff = localStorage.getItem(`fusionos.staff_accounts.${companyId}`);
      if (savedStaff) {
        try {
          const staffList: Array<{ email: string; teamName: string }> = JSON.parse(savedStaff);
          const staffMember = staffList.find((s) => s.email.toLowerCase() === email);

          if (staffMember) {
            const savedTeams = localStorage.getItem(`fusionos.teams_matrix.${companyId}`);
            if (savedTeams) {
              const teamList: Array<{ name: string; assignedDashboard?: string; grantedPermissions?: string[] }> = JSON.parse(savedTeams);
              const team = teamList.find((t) => t.name === staffMember.teamName);

              if (team) {
                const grantedModules = new Set<string>();
                if (team.assignedDashboard) {
                  const dash = team.assignedDashboard.toLowerCase();
                  if (dash.includes('finance')) grantedModules.add('finance');
                  else if (dash.includes('sales')) grantedModules.add('sales');
                  else if (dash.includes('warehouse') || dash.includes('inventory')) {
                    grantedModules.add('inventory');
                    grantedModules.add('warehouse');
                  }
                  else if (dash.includes('procurement')) grantedModules.add('procurement');
                  else if (dash.includes('manufacturing')) grantedModules.add('manufacturing');
                }

                if (grantedModules.size === 0 && team.grantedPermissions) {
                  team.grantedPermissions.forEach((p) => {
                    const mod = p.split('.')[0];
                    if (mod === 'finance') grantedModules.add('finance');
                    if (mod === 'sales') grantedModules.add('sales');
                    if (mod === 'inventory' || mod === 'warehouse') {
                      grantedModules.add('inventory');
                      grantedModules.add('warehouse');
                    }
                    if (mod === 'procurement') grantedModules.add('procurement');
                    if (mod === 'mfg') grantedModules.add('manufacturing');
                  });
                }

                return permitted.filter((m) => m.name === 'core' || grantedModules.has(m.name));
              }
            }
          }
        } catch {
          // fallback
        }
      }
    }

    const savedActiveModules = localStorage.getItem(`fusionos.active_modules.${companyId}`);
    if (savedActiveModules && !isPlatformAdmin) {
      try {
        const activeList: string[] = JSON.parse(savedActiveModules);
        return permitted.filter(
          (m) => m.name === 'core' || activeList.includes(m.name)
        );
      } catch {
        return permitted;
      }
    }
    return permitted;
  }, [hasPermissionPrefix, companyId, isPlatformAdmin, isStaffMember, session?.email]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsPaletteOpen(true);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Drawer: close on Escape and on navigation, lock page scroll while open.
  useEffect(() => {
    if (!isSidebarOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setIsSidebarOpen(false);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isSidebarOpen]);
  useEffect(() => setIsSidebarOpen(false), [location.pathname, location.search]);

  const tabModules = TAB_MODULES.filter((t) => visibleModules.some((m) => m.name === t.name)).slice(0, 3);
  const initials = (session?.email ?? '?').slice(0, 2).toUpperCase();

  const renderContext = (stacked: boolean) => (
    <div className={stacked ? 'flex flex-col gap-2 rounded-card border border-border bg-surface-muted/60 p-2.5 text-sm' : 'flex items-center gap-2.5 rounded-xl border border-border bg-surface-muted/60 px-3 py-1.5 text-xs'}>
                {/* 1. Company Tenant Context */}
                <div className="flex items-center gap-1.5 font-medium text-text">
                  <Building2 size={15} className="text-primary shrink-0" />
                  {isPlatformAdmin ? (
                    allCompaniesQuery.data?.data && allCompaniesQuery.data.data.length > 0 ? (
                      <select
                        value={companyId}
                        onChange={(e) => setCompanyId(e.target.value)}
                        aria-label="Active company" className="min-h-0 bg-transparent font-semibold text-text cursor-pointer max-w-[180px] truncate"
                        title="Switch Active Tenant to Inspect Data"
                      >
                        {allCompaniesQuery.data.data.map((c) => (
                          <option key={c.id} value={c.id} className="bg-surface text-text">
                            {c.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold text-text truncate max-w-[180px]">
                        {companyCurrencyQuery.data?.name || 'Active Company'}
                      </span>
                    )
                  ) : (
                    <span className="font-semibold text-text truncate max-w-[180px]">
                      {companyCurrencyQuery.data?.name || 'Active Company'}
                    </span>
                  )}
                </div>

                {!stacked && <div className="h-3.5 w-px bg-border" />}

                {/* 2. Sub-Brand Context */}
                {availableBrands.length > 0 && (
                  <>
                    <div className="flex items-center gap-1 font-semibold text-purple-600 dark:text-purple-400">
                      <Tag size={14} className="shrink-0" />
                      <select
                        value={activeBrandId}
                        onChange={(e) => setActiveBrandId(e.target.value)}
                        aria-label="Sub-brand" className="min-h-0 bg-transparent font-semibold cursor-pointer max-w-[180px] truncate"
                        title="Filter by Sub-Brand Code"
                      >
                        <option value="ALL" className="bg-surface text-text">All Sub-Brands</option>
                        {availableBrands.map((b) => (
                          <option key={b.id} value={b.code} className="bg-surface text-text">
                            {b.name}{b.code !== b.name ? ` [${b.code}]` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!stacked && <div className="h-3.5 w-px bg-border" />}
                  </>
                )}

                {/* 3. Operating Currency Context */}
                <div className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  <Coins size={14} className="shrink-0" />
                  <select
                    value={currencyCode}
                    onChange={(e) => setCurrencyCode(e.target.value)}
                    aria-label="Currency" className="min-h-0 bg-transparent font-semibold cursor-pointer"
                    title="SaaS Operating Currency"
                  >
                    {Object.values(SUPPORTED_CURRENCIES).map((c) => (
                      <option key={c.code} value={c.code} className="bg-surface text-text">
                        {c.symbol} {c.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
  );

  const handleLogout = async () => {
    if (session?.refreshToken) {
      try {
        await apiClient.post('/core/auth/logout', { refreshToken: session.refreshToken });
      } catch {
        // Ignored
      }
    }
    clearSession();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-dvh bg-surface-muted text-text font-sans antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-40 animate-fade-in bg-surface-overlay backdrop-blur-xs md:hidden"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Enterprise Sidebar */}
      <aside
        id="app-navigation"
        aria-label="Main navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-[min(20rem,86vw)] shrink-0 flex-col overflow-y-auto overscroll-contain border-r border-border bg-surface p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] shadow-overlay transition-transform duration-300 ease-[var(--ease-out-soft)] md:static md:w-64 md:translate-x-0 md:shadow-none ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg" />
            <span className="text-base font-bold tracking-tight text-text">FusionOS</span>
          </div>
          <button
            aria-label="Close navigation"
            onClick={() => setIsSidebarOpen(false)}
            className="-mr-1 flex h-11 w-11 items-center justify-center rounded-control text-text-muted hover:bg-surface-muted md:hidden"
          >
            <X size={20} />
          </button>
        </div>

        <div className="mb-4 2xl:hidden">{renderContext(true)}</div>

        {/* Navigation Sections */}
        <nav className="flex flex-col gap-1 text-sm">
          <div className="mb-2">
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Main</p>
            <NavLink
              to="/dashboard"
              onClick={() => setIsSidebarOpen(false)}
              className={navLinkClass}
            >
              <LayoutDashboard size={16} />
              <span>Home</span>
            </NavLink>

            <NavLink
              to="/core/approvals"
              onClick={() => setIsSidebarOpen(false)}
              className={navLinkClass}
            >
              <CheckSquare size={16} />
              <span>Pending Approvals</span>
            </NavLink>

            <NavLink
              to="/core/notifications"
              onClick={() => setIsSidebarOpen(false)}
              className={navLinkClass}
            >
              <Bell size={16} />
              <span>Notifications</span>
              {unreadCount > 0 && (
                <span className="ml-auto rounded-full bg-danger px-1.5 py-0.5 text-xs font-semibold text-white">
                  {unreadCount}
                </span>
              )}
            </NavLink>

            {isCompanyOwner && (
              <NavLink
                to="/core/company-profile"
                onClick={() => setIsSidebarOpen(false)}
                className={navLinkClass}
              >
                <Building2 size={16} />
                <span>Company Profile</span>
              </NavLink>
            )}
            {/* "Team Accounts & Roles" (/core/teams) and "Team Workspaces" (/team-workspace)
                nav entries removed: those pages store team/permission config in
                localStorage only and never touch real RBAC (see
                docs/compliance/iso27001 remediation plan, Tier 0.3) - reachable via
                direct URL only until they're rebuilt on real endpoints. */}
          </div>

          {isPlatformAdmin && (
            <div>
              <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Platform Admin & Onboarding
              </p>
              <div className="space-y-0.5">
                <NavLink
                  to="/admin/platform"
                  onClick={() => setIsSidebarOpen(false)}
                  className={navLinkClass}
                >
                  <ShieldCheck size={16} className="text-rose-500" />
                  <span>Super Admin Developer</span>
                </NavLink>

                <NavLink
                  to="/onboarding"
                  onClick={() => setIsSidebarOpen(false)}
                  className={navLinkClass}
                >
                  <UserCheck size={16} className="text-amber-500" />
                  <span>Onboarding Executive</span>
                </NavLink>
              </div>
            </div>
          )}

          <div>
            <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              Business Modules
            </p>
            <div className="space-y-1">
              {NAV_GROUPS.map((group) => {
                const mods = group.modules
                  .map((name) => visibleModules.find((m) => m.name === name))
                  .filter((m): m is NonNullable<typeof m> => Boolean(m));
                if (mods.length === 0) return null;
                const groupOpen = openKeys.has('g:' + group.title);
                return (
                  <div key={group.title}>
                    <button
                      type="button"
                      aria-expanded={groupOpen}
                      onClick={() => toggleKey('g:' + group.title)}
                      className="flex min-h-9 w-full items-center justify-between rounded-control px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted hover:bg-surface-muted hover:text-text pointer-coarse:min-h-11"
                    >
                      <span>{group.title}</span>
                      <ChevronDown size={14} className={`transition-transform ${groupOpen ? '' : '-rotate-90'}`} />
                    </button>
                    {groupOpen && (
                      <div className="mt-0.5 space-y-0.5">
                        {mods.map((module) => {
                          // Only the steps this user can open, grouped under their workflow stage.
                          const subs = MODULE_SUBITEMS[module.name]?.filter((sub) => !sub.permission || hasPermission(sub.permission));
                          if (subs && subs.length === 0) return null;
                          const modOpen = openKeys.has('m:' + module.name);
                          const isCurrent = location.pathname.split('/')[1] === module.name;
                          if (!subs) {
                            return (
                              <NavLink
                                key={module.name}
                                to={`/${module.name}`}
                                onClick={() => setIsSidebarOpen(false)}
                                className={navLinkClass}
                              >
                                <span className="shrink-0">{moduleIcons[module.name] || <Layers size={16} />}</span>
                                <span className="truncate">{module.label}</span>
                              </NavLink>
                            );
                          }
                          return (
                            <div key={module.name}>
                              <button
                                type="button"
                                aria-expanded={modOpen}
                                onClick={() => toggleKey('m:' + module.name)}
                                className={`flex min-h-10 w-full items-center gap-2.5 rounded-control px-2.5 py-2 transition-colors pointer-coarse:min-h-11 ${
                                  isCurrent ? 'bg-primary/10 font-medium text-primary' : 'text-text-muted hover:bg-surface-muted hover:text-text'
                                }`}
                              >
                                <span className="shrink-0">{moduleIcons[module.name] || <Layers size={16} />}</span>
                                <span className="truncate">{module.label}</span>
                                <ChevronDown size={14} className={`ml-auto transition-transform ${modOpen ? '' : '-rotate-90'}`} />
                              </button>
                              {modOpen && (
                                <div className="ml-5 mt-0.5 space-y-0.5 border-l border-border pl-2">
                                  {subs.map((sub, i) => (
                                    <div key={sub.to}>
                                    {(i === 0 || subs[i - 1].stage !== sub.stage) && (
                                      <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted first:pt-1">{sub.stage}</p>
                                    )}
                                    <NavLink
                                      to={sub.to}
                                      onClick={() => setIsSidebarOpen(false)}
                                      className={`flex min-h-9 items-center truncate rounded-md px-2.5 py-1.5 text-[13px] transition-colors pointer-coarse:min-h-11 ${
                                        isSubActive(sub, location.pathname, location.search)
                                          ? 'bg-primary text-primary-foreground font-medium'
                                          : 'text-text-muted hover:bg-surface-muted hover:text-text'
                                      }`}
                                    >
                                      {sub.label}
                                    </NavLink>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </nav>

        <div className="mt-auto border-t border-border pt-3 sm:hidden">
          {session && (
            <div className="mb-2 flex items-center gap-3 px-2">
              <span aria-hidden="true" className="flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-xs font-bold text-white">{initials}</span>
              <div className="min-w-0 text-xs">
                <p className="truncate font-semibold text-text">{session.email}</p>
                <p className="text-text-muted">{session.roleName ?? 'Member'}</p>
              </div>
            </div>
          )}
          <button type="button" onClick={handleLogout} className="flex min-h-11 w-full items-center gap-2.5 rounded-control px-2.5 text-sm text-danger hover:bg-danger/10">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      {/* Main Workspace Frame */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Top Header Bar */}
        <header className="flex items-center justify-between gap-2 border-b border-border bg-surface/90 px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] backdrop-blur-md sm:gap-3 sm:px-6 sm:py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              aria-label="Open navigation"
              aria-controls="app-navigation"
              aria-expanded={isSidebarOpen}
              onClick={() => setIsSidebarOpen(true)}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-text-secondary hover:bg-surface-muted md:hidden"
            >
              <Menu size={20} />
            </button>

            {/* Quick Cmd+K Palette Trigger */}
            <button
              onClick={() => setIsPaletteOpen(true)}
              aria-label="Search screens and menus"
              className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-control border border-border bg-surface-muted/60 px-3 text-sm text-text-muted transition-colors hover:border-primary/40 hover:bg-surface sm:h-10 sm:max-w-72 2xl:max-w-96"
            >
              <Search size={16} className="shrink-0" />
              <span className="flex-1 truncate text-left">Search screens, tcodes…</span>
              <kbd className="ml-auto hidden rounded border lg:inline border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-text">
                {typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘K' : 'Ctrl K'}
              </kbd>
            </button>
            <div className="hidden lg:block">
              <TcodeBar />
            </div>
          </div>

          {/* Company / brand / currency: in the header on wide screens, in the sidebar otherwise. */}
          <div className="hidden 2xl:flex">{renderContext(false)}</div>

          {/* Right Controls Cluster */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-2">

            {/* AI Fusion Copilot Trigger */}
            <button
              onClick={() => navigate('/ai')}
              aria-label="Fusion AI"
              className="hidden h-10 items-center gap-1.5 rounded-control bg-purple/10 px-3 text-xs font-semibold text-purple transition-colors hover:bg-purple/20 sm:flex"
            >
              <Sparkles size={15} />
              <span className="hidden sm:inline">Fusion AI</span>
            </button>

            {/* Theme Toggle */}
            <button
              aria-label="Toggle dark mode"
              onClick={toggleTheme}
              className="flex h-11 w-11 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-surface-muted hover:text-text sm:h-10 sm:w-10"
            >
              {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
            </button>

            {/* User Session & Logout */}
            <div className="flex items-center gap-2 sm:border-l sm:border-border sm:pl-3">
              {session && (
                <span aria-hidden="true" className="hidden h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-xs font-bold text-white lg:flex">
                  {initials}
                </span>
              )}
              {session && (
                <div className="hidden flex-col text-right text-xs xl:flex">
                  <span className="font-semibold text-text truncate max-w-[160px]">{session.email}</span>
                  <span className="text-[10px] text-text-muted uppercase tracking-wider">{session.roleName ?? 'Member'}</span>
                </div>
              )}
              <button
                aria-label="Sign out"
                onClick={handleLogout}
                className="hidden h-10 w-10 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-danger/10 hover:text-danger sm:flex"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </header>

        {/* Viewport Render Area */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] focus:outline-none sm:p-6 md:pb-6"
        >
          <div key={location.pathname} className="mx-auto max-w-[1600px] animate-rise-in">
            <Outlet />
          </div>
        </main>

        {/* Phone bottom tab bar */}
        <nav
          aria-label="Quick navigation"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/95 pb-safe backdrop-blur-md md:hidden"
        >
          <ul className="mx-auto flex max-w-md items-stretch justify-around">
            <li className="flex-1">
              <NavLink to="/dashboard" className={({ isActive }) => tabClass(isActive)}>
                <LayoutDashboard size={20} />
                <span>Home</span>
              </NavLink>
            </li>
            {tabModules.map((t) => (
              <li key={t.name} className="flex-1">
                <NavLink to={`/${t.name}`} className={() => tabClass(location.pathname.split('/')[1] === t.name)}>
                  {t.icon}
                  <span>{t.label}</span>
                </NavLink>
              </li>
            ))}
            <li className="flex-1">
              <button type="button" onClick={() => setIsSidebarOpen(true)} aria-controls="app-navigation" aria-expanded={isSidebarOpen} className={tabClass(false)}>
                <span className="relative">
                  <Menu size={20} />
                  {unreadCount > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-danger ring-2 ring-surface" />}
                </span>
                <span>Menu</span>
              </button>
            </li>
          </ul>
        </nav>
      </div>

      <CommandPalette open={isPaletteOpen} onClose={() => setIsPaletteOpen(false)} modules={visibleModules} />
    </div>
  );
}

