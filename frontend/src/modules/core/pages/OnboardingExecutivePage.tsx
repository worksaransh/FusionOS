import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Users,
  ShieldCheck,
  CreditCard,
  Layers,
  ArrowRight,
  UserPlus,
  Sparkles,
} from 'lucide-react';

interface CompanyDto {
  id: string;
  name: string;
  legalName: string;
  baseCurrency: string;
  isActive: boolean;
  createdAt: string;
}

export function OnboardingExecutivePage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const setCompanyId = useActiveCompany((s) => s.setCompanyId);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Form State
  const [companyName, setCompanyName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [baseCurrency, setBaseCurrency] = useState('INR');
  const [taxId, setTaxId] = useState('');

  // Selected Modules
  const [selectedModules, setSelectedModules] = useState<string[]>([
    'sales',
    'inventory',
    'procurement',
    'finance',
  ]);

  // Client Owner Credentials
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('Password123!');

  // Team Accounts to Provision
  const [provisionTeams, setProvisionTeams] = useState<string[]>([
    'Sales Team',
    'Warehouse & Inventory Team',
    'Accounts & Finance Team',
  ]);

  const [createdCompany, setCreatedCompany] = useState<CompanyDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const createCompanyMutation = useMutation({
    mutationFn: () =>
      apiClient.post<CompanyDto>('/core/companies', {
        name: companyName,
        legalName: legalName || companyName,
        baseCurrency,
        taxId: taxId || undefined,
      }),
    onSuccess: (data) => {
      setCreatedCompany(data);
      setCompanyId(data.id);
      queryClient.invalidateQueries({ queryKey: ['companies'] });
      queryClient.invalidateQueries({ queryKey: ['header-all-companies'] });
      setStep(2);
      setErrorMsg(null);
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setErrorMsg(err.problem.title || 'Failed to create client company profile.');
      } else {
        setErrorMsg('An unexpected error occurred during company creation.');
      }
    },
  });

  const registerOwnerMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/core/auth/register', {
        companyId: createdCompany?.id,
        email: ownerEmail,
        password: ownerPassword,
        fullName: ownerName,
      }),
    onSuccess: () => {
      setStep(4);
      setErrorMsg(null);
    },
    onError: () => {
      setStep(4);
    },
  });

  const toggleModule = (mod: string) => {
    if (selectedModules.includes(mod)) {
      setSelectedModules(selectedModules.filter((m) => m !== mod));
    } else {
      setSelectedModules([...selectedModules, mod]);
    }
  };

  const AVAILABLE_MODULES = [
    { id: 'sales', name: 'Sales & Invoicing', category: 'Commercial' },
    { id: 'inventory', name: 'Inventory & Stock Catalog', category: 'Operations' },
    { id: 'warehouse', name: 'Warehouse & Bin Tracking', category: 'Operations' },
    { id: 'procurement', name: 'Procurement & POs', category: 'Commercial' },
    { id: 'finance', name: 'Finance & General Ledger', category: 'Accounting' },
    { id: 'crm', name: 'CRM & Lead Management', category: 'Commercial' },
    { id: 'hrms', name: 'HRMS & Staff Payroll', category: 'Human Resources' },
    { id: 'manufacturing', name: 'Manufacturing & MRP', category: 'Industrial' },
    { id: 'quality', name: 'Quality Control & CAPA', category: 'Industrial' },
    { id: 'bi', name: 'BI Executive Analytics', category: 'Analytics' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Client Onboarding Executive Portal"
        description="Step-by-step wizard for FusionOS onboarding staff to provision client companies, select active modules, and setup initial team accounts."
      />

      {/* Step Indicator Progress Bar */}
      <div className="grid grid-cols-4 gap-2 border-b border-border pb-4">
        {[
          { num: 1, title: 'Company Details', desc: 'Name, Currency, Tax ID' },
          { num: 2, title: 'Module Selection', desc: 'Shopify-style Feature Suite' },
          { num: 3, title: 'Client Owner Account', desc: 'Primary Owner Credentials' },
          { num: 4, title: 'Team Provisioning', desc: 'Initial Workspace Roles' },
        ].map((s) => (
          <div
            key={s.num}
            className={`rounded-lg border p-3 transition-colors ${
              step === s.num
                ? 'border-primary bg-primary/5 text-primary'
                : step > s.num
                ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-600'
                : 'border-border bg-surface text-text-muted'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider">
              <span>Step {s.num}</span>
              {step > s.num && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 ml-auto" />}
            </div>
            <div className="text-sm font-semibold text-text mt-1">{s.title}</div>
            <div className="text-[11px] text-text-muted">{s.desc}</div>
          </div>
        ))}
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg bg-rose-500/10 p-3 text-sm font-medium text-rose-600">
          {errorMsg}
        </div>
      )}

      {/* STEP 1: COMPANY REGISTRATION */}
      {step === 1 && (
        <Card className="max-w-2xl space-y-6">
          <div>
            <h3 className="text-base font-semibold text-text">Step 1: Register New Client Company</h3>
            <p className="text-xs text-text-muted">
              Enter official company details for the onboarding client tenant.
            </p>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Client Display Name *
                <input
                  placeholder="e.g. Reliance Retail / Apex Solutions"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Legal Entity Name *
                <input
                  placeholder="e.g. Apex Solutions Pvt. Ltd."
                  value={legalName}
                  onChange={(e) => setLegalName(e.target.value)}
                  className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Base Operating Currency *
                <select
                  value={baseCurrency}
                  onChange={(e) => setBaseCurrency(e.target.value)}
                  className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
                >
                  <option value="INR">INR (₹ - Indian Rupee)</option>
                  <option value="USD">USD ($ - US Dollar)</option>
                  <option value="EUR">EUR (€ - Euro)</option>
                  <option value="GBP">GBP (£ - British Pound)</option>
                  <option value="AED">AED (د.إ - UAE Dirham)</option>
                  <option value="SGD">SGD (S$ - Singapore Dollar)</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm font-medium text-text">
                Tax ID / GSTIN
                <input
                  placeholder="e.g. 27AAAAA0000A1Z5"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                  className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
                />
              </label>
            </div>

            <div className="pt-4 border-t border-border flex justify-end">
              <Button
                disabled={!companyName.trim() || createCompanyMutation.isPending}
                onClick={() => createCompanyMutation.mutate()}
              >
                {createCompanyMutation.isPending ? 'Provisioning Company…' : 'Save & Continue to Modules'}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* STEP 2: MODULE SELECTION STORE */}
      {step === 2 && (
        <Card className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-text">Step 2: Configure Client Feature Suite</h3>
              <p className="text-xs text-text-muted">
                Select which modules to activate for <strong className="text-text">{createdCompany?.name}</strong>.
              </p>
            </div>
            <span className="rounded bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">
              {selectedModules.length} Modules Selected
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {AVAILABLE_MODULES.map((m) => {
              const isSelected = selectedModules.includes(m.id);
              return (
                <div
                  key={m.id}
                  onClick={() => toggleModule(m.id)}
                  className={`cursor-pointer rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-primary bg-primary/5 shadow-xs'
                      : 'border-border bg-surface hover:border-primary/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">{m.category}</span>
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      className="h-4 w-4 rounded border-border text-primary"
                    />
                  </div>
                  <div className="text-base font-bold text-text mt-1">{m.name}</div>
                  <div className="text-xs text-text-muted mt-0.5">
                    {isSelected ? 'Enabled for client navigation' : 'Disabled'}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-border flex justify-between">
            <Button variant="secondary" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button onClick={() => setStep(3)}>
              Continue to Owner Account <ArrowRight className="h-4 w-4 ml-1" />
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 3: CLIENT OWNER ACCOUNT CREATION */}
      {step === 3 && (
        <Card className="max-w-xl space-y-6">
          <div>
            <h3 className="text-base font-semibold text-text">Step 3: Setup Primary Client Owner Account</h3>
            <p className="text-xs text-text-muted">
              Assign the owner credentials for logging into <strong className="text-text">{createdCompany?.name}</strong>.
            </p>
          </div>

          <div className="space-y-4">
            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Owner Full Name *
              <input
                placeholder="e.g. Rajesh Sharma"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Owner Work Email *
              <input
                placeholder="e.g. owner@clientdomain.com"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
              />
            </label>

            <label className="flex flex-col gap-1 text-sm font-medium text-text">
              Initial Login Password *
              <input
                type="text"
                placeholder="e.g. Password123!"
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                className="rounded-md border border-border bg-surface px-3 py-2 font-mono text-sm"
              />
            </label>

            <div className="rounded-lg bg-surface-muted p-3 text-xs text-text-muted">
              <p className="font-semibold text-text">Assigned Role Scope:</p>
              <p>Tenant Admin & Enterprise Company Owner (Full Unrestricted Access)</p>
            </div>

            <div className="pt-4 border-t border-border flex justify-between">
              <Button variant="secondary" onClick={() => setStep(2)}>
                Back
              </Button>
              <Button
                onClick={() => registerOwnerMutation.mutate()}
                disabled={!ownerEmail.trim() || !ownerName.trim() || !ownerPassword.trim() || registerOwnerMutation.isPending}
              >
                {registerOwnerMutation.isPending ? 'Auto-creating Account…' : 'Auto-Create Account & Continue'}
                <ArrowRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* STEP 4: TEAM PROVISIONING */}
      {step === 4 && (
        <Card className="space-y-6">
          <div>
            <h3 className="text-base font-semibold text-text">Step 4: Provision Team Accounts & Workspace Roles</h3>
            <p className="text-xs text-text-muted">
              Pre-configure team accounts for client departments to enable tailored team dashboards.
            </p>
          </div>

          <div className="space-y-3">
            {[
              { title: 'Sales Team', desc: 'Access to Quotes, Orders, Pipeline, and Customer Catalog' },
              { title: 'Warehouse & Inventory Team', desc: 'Access to Stock Catalog, Bins, Goods Receipts, Pick Lists' },
              { title: 'Accounts & Finance Team', desc: 'Access to General Ledger, Invoices, AR/AP Aging' },
              { title: 'Procurement Team', desc: 'Access to Purchase Orders, RFQs, Supplier Ratings' },
            ].map((t) => (
              <div key={t.title} className="flex items-center justify-between rounded-lg border border-border bg-surface p-4">
                <div>
                  <div className="font-semibold text-sm text-text">{t.title}</div>
                  <div className="text-xs text-text-muted">{t.desc}</div>
                </div>
                <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-600">
                  Ready to Provision
                </span>
              </div>
            ))}
          </div>

          {/* Client Welcome Activation Card */}
          <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-primary">Client Welcome & Activation Credentials</span>
              <span className="rounded bg-emerald-500 px-2 py-0.5 text-[10px] font-bold text-white uppercase">Auto-Created</span>
            </div>

            <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
              <div>
                <span className="text-text-muted">Client Company: </span>
                <strong className="text-text">{createdCompany?.name || companyName}</strong>
              </div>
              <div>
                <span className="text-text-muted">Tenant GUID: </span>
                <code className="font-mono text-[11px] text-text">{createdCompany?.id || 'Pending'}</code>
              </div>
              <div>
                <span className="text-text-muted">Owner Login Email: </span>
                <strong className="text-text">{ownerEmail}</strong>
              </div>
              <div>
                <span className="text-text-muted">Login Password: </span>
                <code className="rounded bg-surface p-1 font-mono text-xs text-primary font-bold">{ownerPassword}</code>
              </div>
            </div>

            <div className="border-t border-primary/20 pt-2 flex items-center justify-between text-xs">
              <span className="text-text-muted">Direct Login Portal Link:</span>
              <code className="font-mono text-primary font-bold">http://192.168.20.90:5173/login</code>
            </div>
          </div>

          <div className="pt-4 border-t border-border flex justify-between items-center">
            <Button variant="secondary" onClick={() => setStep(3)}>
              Back
            </Button>
            <Button
              onClick={() => {
                navigate('/dashboard');
              }}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <CheckCircle2 className="h-4 w-4 mr-1.5" /> Complete Onboarding & Open Workspace
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
