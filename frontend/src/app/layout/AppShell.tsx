import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Coins, Tag, Menu, Moon, Sun, Search, LogOut, X, Bell, CheckSquare, Sparkles, LayoutDashboard, Layers, Package, Warehouse as WarehouseIcon, ShoppingBag, TrendingUp, DollarSign, Factory, Users, UserCheck, ShieldCheck, Wrench, BarChart3, Bot, Grid, Cable, Building2, ChevronDown } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useActiveCompany } from '../../shared/company/useActiveCompany';
import { useAuthStore } from '../../shared/auth/authStore';
import { useCurrency, SUPPORTED_CURRENCIES } from '../../shared/currency/currencyStore';
import { useBrandStore } from '../../shared/brand/brandStore';
import { apiClient } from '../../shared/api/client';
import type { PagedResult } from '../../shared/api/types';
import { MODULES } from '../modules';
import { CommandPalette } from './CommandPalette';
import { TcodeBar } from './TcodeBar';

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

interface NavSubItem { label: string; to: string }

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

const MODULE_SUBITEMS: Record<string, NavSubItem[]> = {
  inventory: [
    { label: 'Products', to: '/inventory' },
    { label: 'Goods Movement (MIGO)', to: '/inventory/migo' },
    { label: 'Stock Ledger & Valuation', to: '/inventory?tab=ledger' },
    { label: 'Transfers & Reservations', to: '/inventory?tab=transfers' },
    { label: 'Batches & Serials', to: '/inventory?tab=tracking' },
    { label: 'Attribute Schema', to: '/inventory?tab=attributes' },
  ],
  sales: [
    { label: 'Customers', to: '/sales' },
    { label: 'Sales Orders (VA01)', to: '/sales/orders' },
    { label: 'Billing (VF01)', to: '/sales/billing' },
  ],
  procurement: [
    { label: 'Suppliers', to: '/procurement' },
    { label: 'Purchase Orders (ME21N)', to: '/procurement/orders' },
  ],
  warehouse: [
    { label: 'Warehouses', to: '/warehouse' },
    { label: 'Zones, Racks & Bins', to: '/warehouse?tab=locations' },
    { label: 'Goods Receipts', to: '/warehouse?tab=inbound' },
    { label: 'Pick Lists', to: '/warehouse?tab=outbound' },
    { label: 'Cycle Counts', to: '/warehouse?tab=audits' },
  ],
  finance: [
    { label: 'GL & Journals', to: '/finance?tab=gl' },
    { label: 'Receivables & Payables', to: '/finance?tab=ap_ar' },
    { label: 'Banking & Treasury', to: '/finance?tab=banking' },
    { label: 'Taxation & GST', to: '/finance?tab=taxes' },
    { label: 'Budgets & Assets', to: '/finance?tab=assets' },
    { label: 'Financial Statements', to: '/finance?tab=statements' },
  ],
  core: [
    { label: 'Companies', to: '/core' },
    { label: 'Roles & Permissions', to: '/core/roles' },
    { label: 'Audit Log', to: '/core/audit-log' },
    { label: 'Feature Flags', to: '/core/feature-flags' },
    { label: 'Settings', to: '/core/settings' },
    { label: 'My Profile', to: '/core/profile' },
  ],
};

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
  const availableBrands = getBrandInfo(companyId);

  const isPlatformAdmin = useMemo(() => {
    if (!session?.email) return false;
    const email = session.email.toLowerCase();
    return (
      email.endsWith('@fusionos.com') ||
      email.endsWith('@fusionos-test.local') ||
      email.startsWith('admin@fusionos') ||
      session.permissions.includes('core.tenant.manage')
    );
  }, [session]);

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

  const isCompanyOwner = useMemo(() => {
    if (!session?.email || isStaffMember) return false;
    const email = session.email.toLowerCase();
    return (
      isPlatformAdmin ||
      email.startsWith('owner@') ||
      email.startsWith('superadmin@') ||
      email === 'luxor.saranshgulati@gmail.com' ||
      session.permissions.includes('core.company.update')
    );
  }, [session, isPlatformAdmin, isStaffMember]);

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
    <div className="flex h-screen bg-surface-muted text-text font-sans antialiased">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 backdrop-blur-xs md:hidden"
          onClick={() => setIsSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Persistent Enterprise Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-64 shrink-0 overflow-y-auto border-r border-border bg-surface p-4 transition-transform duration-200 md:static md:translate-x-0 ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-purple-600 text-white font-bold text-base shadow-xs">
              F
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-text">FusionOS</span>
              <span className="ml-1.5 rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary uppercase">
                Enterprise
              </span>
            </div>
          </div>
          <button
            aria-label="Close navigation"
            onClick={() => setIsSidebarOpen(false)}
            className="rounded-md p-1 text-text-muted hover:bg-surface-muted md:hidden"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Sections */}
        <nav className="flex flex-col gap-1 text-sm">
          <div className="mb-2">
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Main</p>
            <NavLink
              to="/dashboard"
              onClick={() => setIsSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                  isActive
                    ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text'
                }`
              }
            >
              <LayoutDashboard size={16} />
              <span>Executive Dashboard</span>
            </NavLink>

            <NavLink
              to="/core/approvals"
              onClick={() => setIsSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                  isActive
                    ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text'
                }`
              }
            >
              <CheckSquare size={16} />
              <span>Pending Approvals</span>
            </NavLink>

            <NavLink
              to="/core/notifications"
              onClick={() => setIsSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                  isActive
                    ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                    : 'text-text-muted hover:bg-surface-muted hover:text-text'
                }`
              }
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
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                    isActive
                      ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                      : 'text-text-muted hover:bg-surface-muted hover:text-text'
                  }`
                }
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
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                        : 'text-text-muted hover:bg-surface-muted hover:text-text'
                    }`
                  }
                >
                  <ShieldCheck size={16} className="text-rose-500" />
                  <span>Super Admin Developer</span>
                </NavLink>

                <NavLink
                  to="/onboarding"
                  onClick={() => setIsSidebarOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                      isActive
                        ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                        : 'text-text-muted hover:bg-surface-muted hover:text-text'
                    }`
                  }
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
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted hover:bg-surface-muted hover:text-text"
                    >
                      <span>{group.title}</span>
                      <ChevronDown size={14} className={`transition-transform ${groupOpen ? '' : '-rotate-90'}`} />
                    </button>
                    {groupOpen && (
                      <div className="mt-0.5 space-y-0.5">
                        {mods.map((module) => {
                          const subs = MODULE_SUBITEMS[module.name];
                          const modOpen = openKeys.has('m:' + module.name);
                          const isCurrent = location.pathname.split('/')[1] === module.name;
                          if (!subs) {
                            return (
                              <NavLink
                                key={module.name}
                                to={`/${module.name}`}
                                onClick={() => setIsSidebarOpen(false)}
                                className={({ isActive }) =>
                                  `flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                                    isActive
                                      ? 'bg-primary text-primary-foreground font-medium shadow-xs'
                                      : 'text-text-muted hover:bg-surface-muted hover:text-text'
                                  }`
                                }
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
                                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors ${
                                  isCurrent ? 'bg-primary/10 font-medium text-primary' : 'text-text-muted hover:bg-surface-muted hover:text-text'
                                }`}
                              >
                                <span className="shrink-0">{moduleIcons[module.name] || <Layers size={16} />}</span>
                                <span className="truncate">{module.label}</span>
                                <ChevronDown size={14} className={`ml-auto transition-transform ${modOpen ? '' : '-rotate-90'}`} />
                              </button>
                              {modOpen && (
                                <div className="ml-5 mt-0.5 space-y-0.5 border-l border-border pl-2">
                                  {subs.map((sub) => (
                                    <NavLink
                                      key={sub.to}
                                      to={sub.to}
                                      onClick={() => setIsSidebarOpen(false)}
                                      className={`block truncate rounded-md px-2.5 py-1.5 text-[13px] transition-colors ${
                                        isSubActive(sub, location.pathname, location.search)
                                          ? 'bg-primary text-primary-foreground font-medium'
                                          : 'text-text-muted hover:bg-surface-muted hover:text-text'
                                      }`}
                                    >
                                      {sub.label}
                                    </NavLink>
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
      </aside>

      {/* Main Workspace Frame */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Header Bar */}
        <header className="flex items-center justify-between gap-3 border-b border-border bg-surface px-4 py-2.5 sm:px-6 shadow-2xs">
          <div className="flex items-center gap-3">
            <button
              aria-label="Open navigation"
              onClick={() => setIsSidebarOpen(true)}
              className="rounded-lg border border-border p-2 text-text-muted hover:bg-surface-muted md:hidden"
            >
              <Menu size={18} />
            </button>

            {/* Quick Cmd+K Palette Trigger */}
            <button
              onClick={() => setIsPaletteOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-border bg-surface-muted/50 px-3 py-1.5 text-xs text-text-muted transition-colors hover:border-primary/40 hover:bg-surface"
            >
              <Search size={14} />
              <span className="hidden sm:inline font-medium">Search modules or press</span>
              <kbd className="rounded bg-surface border border-border px-1.5 py-0.5 text-[10px] font-mono text-text">
                ⌘K
              </kbd>
            </button>
            <TcodeBar />
          </div>

          {/* Center: Unified Central Enterprise Context Control Bar */}
          <div className="hidden md:flex items-center gap-2.5 rounded-xl border border-border/80 bg-surface-muted/60 px-3 py-1 text-xs shadow-2xs">
            {/* 1. Company Tenant Context */}
            <div className="flex items-center gap-1.5 font-medium text-text">
              <Building2 size={15} className="text-primary shrink-0" />
              {isPlatformAdmin ? (
                allCompaniesQuery.data?.data && allCompaniesQuery.data.data.length > 0 ? (
                  <select
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    className="bg-transparent font-semibold text-text focus:outline-none cursor-pointer max-w-[140px] truncate"
                    title="Switch Active Tenant to Inspect Data"
                  >
                    {allCompaniesQuery.data.data.map((c) => (
                      <option key={c.id} value={c.id} className="bg-surface text-text">
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="font-semibold text-text truncate max-w-[140px]">
                    {companyCurrencyQuery.data?.name || 'Active Company'}
                  </span>
                )
              ) : (
                <span className="font-semibold text-text truncate max-w-[140px]">
                  {companyCurrencyQuery.data?.name || 'Active Company'}
                </span>
              )}
            </div>

            <div className="h-3.5 w-px bg-border/80" />

            {/* 2. Sub-Brand Context */}
            {availableBrands.length > 0 && (
              <>
                <div className="flex items-center gap-1 font-semibold text-purple-600 dark:text-purple-400">
                  <Tag size={14} className="shrink-0" />
                  <select
                    value={activeBrandId}
                    onChange={(e) => setActiveBrandId(e.target.value)}
                    className="bg-transparent font-semibold focus:outline-none cursor-pointer max-w-[130px] truncate"
                    title="Filter by Sub-Brand Code"
                  >
                    <option value="ALL" className="bg-surface text-text">All Sub-Brands</option>
                    {availableBrands.map((b) => (
                      <option key={b.id} value={b.code} className="bg-surface text-text">
                        {b.name} [{b.code}]
                      </option>
                    ))}
                  </select>
                </div>

                <div className="h-3.5 w-px bg-border/80" />
              </>
            )}

            {/* 3. Operating Currency Context */}
            <div className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
              <Coins size={14} className="shrink-0" />
              <select
                value={currencyCode}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="bg-transparent font-semibold focus:outline-none cursor-pointer"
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

          {/* Right Controls Cluster */}
          <div className="flex items-center gap-3">
            <div className="h-4 w-px bg-border hidden sm:block" />

            {/* AI Fusion Copilot Trigger */}
            <button
              onClick={() => navigate('/ai')}
              className="flex items-center gap-1.5 rounded-lg bg-purple-500/10 px-2.5 py-1.5 text-xs font-semibold text-purple-600 dark:text-purple-400 hover:bg-purple-500/20 transition-colors"
            >
              <Sparkles size={14} />
              <span className="hidden sm:inline">Fusion AI</span>
            </button>

            {/* Theme Toggle */}
            <button
              aria-label="Toggle dark mode"
              onClick={toggleTheme}
              className="rounded-lg border border-border p-2 text-text-muted hover:bg-surface-muted hover:text-text transition-colors"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>

            {/* User Session & Logout */}
            <div className="flex items-center gap-2 border-l border-border pl-3">
              {session && (
                <div className="hidden flex-col text-right text-xs lg:flex">
                  <span className="font-semibold text-text truncate max-w-[120px]">{session.email}</span>
                  <span className="text-[10px] text-text-muted uppercase tracking-wider">Staff</span>
                </div>
              )}
              <button
                aria-label="Sign out"
                onClick={handleLogout}
                className="flex items-center gap-1.5 rounded-lg border border-border p-2 text-text-muted hover:bg-rose-500/10 hover:text-rose-500 hover:border-rose-500/30 transition-colors"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
        </header>

        {/* Viewport Render Area */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-4 sm:p-6 focus:outline-none">
          <Outlet />
        </main>
      </div>

      <CommandPalette open={isPaletteOpen} onClose={() => setIsPaletteOpen(false)} modules={visibleModules} />
    </div>
  );
}

