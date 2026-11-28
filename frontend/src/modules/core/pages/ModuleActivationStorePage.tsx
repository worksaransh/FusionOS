import { useState, useEffect } from 'react';
import { Card } from '../../../shared/ui/Card';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Button } from '../../../shared/ui/Button';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import {
  ShoppingBag,
  ShoppingCart,
  Warehouse,
  Truck,
  DollarSign,
  Users,
  Factory,
  CheckCircle2,
  ToggleLeft,
  ToggleRight,
  ShieldCheck,
  Sparkles,
  Layers,
  Settings,
} from 'lucide-react';

interface ModuleApp {
  id: string;
  name: string;
  category: string;
  description: string;
  icon: JSX.Element;
  recommendedRole: string;
}

export function ModuleActivationStorePage() {
  const activeCompanyId = useActiveCompany((s) => s.companyId);

  const ALL_MODULES: ModuleApp[] = [
    {
      id: 'sales',
      name: 'Sales & Invoicing',
      category: 'Commercial',
      description: 'Manage sales orders, customer accounts, quotations, and commercial tax invoices.',
      icon: <ShoppingCart className="h-6 w-6 text-primary" />,
      recommendedRole: 'Sales Team',
    },
    {
      id: 'inventory',
      name: 'Inventory Catalog',
      category: 'Operations',
      description: 'Track SKUs, stock valuation, reorder points, and category hierarchies.',
      icon: <Layers className="h-6 w-6 text-emerald-500" />,
      recommendedRole: 'Warehouse Team',
    },
    {
      id: 'warehouse',
      name: 'Warehouse Operations',
      category: 'Operations',
      description: 'Manage bin locations, cycle counting, pick lists, and goods receipt notes.',
      icon: <Warehouse className="h-6 w-6 text-amber-500" />,
      recommendedRole: 'Warehouse Team',
    },
    {
      id: 'procurement',
      name: 'Procurement & POs',
      category: 'Commercial',
      description: 'Issue purchase orders, manage RFQs, vendor rating scorecards, and price histories.',
      icon: <ShoppingBag className="h-6 w-6 text-purple-500" />,
      recommendedRole: 'Procurement Buyers',
    },
    {
      id: 'finance',
      name: 'Finance & General Ledger',
      category: 'Accounting',
      description: 'Track AR/AP aging, chart of accounts, journal entries, and financial statements.',
      icon: <DollarSign className="h-6 w-6 text-emerald-600" />,
      recommendedRole: 'Accounts Team',
    },
    {
      id: 'crm',
      name: 'CRM & Lead Management',
      category: 'Commercial',
      description: 'Manage sales leads, deal pipelines, customer interactions, and follow-up tasks.',
      icon: <Users className="h-6 w-6 text-blue-500" />,
      recommendedRole: 'Sales & CRM Team',
    },
    {
      id: 'manufacturing',
      name: 'Manufacturing & MRP',
      category: 'Industrial',
      description: 'Manage Bills of Materials (BOM), work orders, routings, and material requirements planning.',
      icon: <Factory className="h-6 w-6 text-rose-500" />,
      recommendedRole: 'Production Team',
    },
    {
      id: 'hrms',
      name: 'HRMS & Staff Payroll',
      category: 'Human Resources',
      description: 'Employee profiles, department structures, leave management, and payroll processing.',
      icon: <Users className="h-6 w-6 text-indigo-500" />,
      recommendedRole: 'HR Team',
    },
  ];

  const [activeModules, setActiveModules] = useState<string[]>(() => {
    const saved = localStorage.getItem(`fusionos.active_modules.${activeCompanyId}`);
    return saved
      ? JSON.parse(saved)
      : ['sales', 'inventory', 'warehouse', 'procurement', 'finance'];
  });

  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (activeCompanyId) {
      localStorage.setItem(`fusionos.active_modules.${activeCompanyId}`, JSON.stringify(activeModules));
    }
  }, [activeModules, activeCompanyId]);

  const toggleModule = (id: string) => {
    if (activeModules.includes(id)) {
      setActiveModules(activeModules.filter((m) => m !== id));
    } else {
      setActiveModules([...activeModules, id]);
    }
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shopify-Style Feature & Module Store"
        description="Enable or disable operational modules for your company workspace. Active modules instantly update navigation and team access."
      />

      {savedNotice && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          Module configurations updated! Navigation menu and team access refreshed.
        </div>
      )}

      {/* Summary Header Card */}
      <Card className="flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-primary/10 via-purple-500/5 to-transparent border-primary/20">
        <div>
          <h2 className="text-lg font-bold text-text">Active Enterprise Feature Suite</h2>
          <p className="text-xs text-text-muted">
            Customize which business modules your company team members can see and use.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-primary px-3 py-1 text-xs font-bold text-white">
            {activeModules.length} / {ALL_MODULES.length} Active Modules
          </span>
        </div>
      </Card>

      {/* Module Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ALL_MODULES.map((mod) => {
          const isActive = activeModules.includes(mod.id);
          return (
            <Card
              key={mod.id}
              className={`flex flex-col justify-between space-y-4 transition-all ${
                isActive ? 'border-primary/40 shadow-xs' : 'border-border opacity-85'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-surface-muted border border-border">
                    {mod.icon}
                  </div>
                  <button
                    onClick={() => toggleModule(mod.id)}
                    className="text-text-muted hover:text-primary transition-colors focus:outline-none"
                    title={isActive ? 'Deactivate Module' : 'Activate Module'}
                  >
                    {isActive ? (
                      <ToggleRight className="h-8 w-8 text-primary" />
                    ) : (
                      <ToggleLeft className="h-8 w-8 text-text-muted" />
                    )}
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-text">{mod.name}</h3>
                    <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-text-muted uppercase">
                      {mod.category}
                    </span>
                  </div>
                  <p className="text-xs text-text-muted mt-1 leading-relaxed">{mod.description}</p>
                </div>
              </div>

              <div className="pt-3 border-t border-border/50 flex items-center justify-between text-xs">
                <span className="text-text-muted">Target Team:</span>
                <span className="font-semibold text-text">{mod.recommendedRole}</span>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
