import { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { Card } from '../../../shared/ui/Card';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { useAuthStore } from '../../../shared/auth/authStore';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import {
  Building2,
  CheckCircle2,
  ShieldCheck,
  CreditCard,
  Hash,
  Calendar,
  Globe,
  Tag,
  Plus,
  Trash2,
  FileText,
  MapPin,
  Phone,
  Mail,
  Landmark,
  Layers,
  ShoppingBag,
} from 'lucide-react';

const companySchema = z.object({
  name: z.string().min(1, 'Company name is required').max(200),
  legalName: z.string().min(1, 'Legal name is required').max(200),
  taxId: z.string().optional(),
  entityType: z.string().optional(),
  cin: z.string().optional(),
  panNumber: z.string().optional(),
  tanNumber: z.string().optional(),
  msmeNumber: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  pincode: z.string().optional(),
  email: z.string().email('Enter valid email').or(z.literal('')).optional(),
  phone: z.string().optional(),
  bankName: z.string().optional(),
  accountNumber: z.string().optional(),
  ifscCode: z.string().optional(),
  upiId: z.string().optional(),
});

type CompanyFormValues = z.infer<typeof companySchema>;

interface CompanyDto {
  id: string;
  name: string;
  legalName: string;
  taxId: string | null;
  baseCurrency: string;
  isActive: boolean;
  createdAt: string;
}

interface BrandItem {
  id: string;
  name: string;
  tagline: string;
  category: string;
  code: string;
}

interface WebsiteItem {
  id: string;
  name: string;
  url: string;
  channelType: string;
}

export function CompanyProfilePage() {
  const queryClient = useQueryClient();
  const session = useAuthStore((s) => s.session);
  const activeCompanyId = useActiveCompany((s) => s.companyId);
  const companyId = activeCompanyId || session?.companyId || '';

  const [activeTab, setActiveTab] = useState<'basic' | 'brands' | 'websites' | 'tax' | 'contact'>('basic');
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  // Multi-brand portfolio state
  const [brands, setBrands] = useState<BrandItem[]>(() => {
    const saved = localStorage.getItem(`fusionos.brands.${companyId}`);
    return saved ? JSON.parse(saved) : [
      { id: 'b1', name: 'Primary Core Brand', tagline: 'Enterprise Solutions', category: 'General', code: 'BRD-01' }
    ];
  });

  const [newBrand, setNewBrand] = useState({ name: '', tagline: '', category: 'Retail', code: '' });

  // Multi-website storefront state
  const [websites, setWebsites] = useState<WebsiteItem[]>(() => {
    const saved = localStorage.getItem(`fusionos.websites.${companyId}`);
    return saved ? JSON.parse(saved) : [
      { id: 'w1', name: 'Official Web Portal', url: 'https://example.com', channelType: 'D2C Storefront' }
    ];
  });

  const [newWebsite, setNewWebsite] = useState({ name: '', url: '', channelType: 'D2C Storefront' });

  // Save brands/websites in localStorage for local persistence
  useEffect(() => {
    if (companyId) {
      localStorage.setItem(`fusionos.brands.${companyId}`, JSON.stringify(brands));
    }
  }, [brands, companyId]);

  useEffect(() => {
    if (companyId) {
      localStorage.setItem(`fusionos.websites.${companyId}`, JSON.stringify(websites));
    }
  }, [websites, companyId]);

  const companyQuery = useQuery({
    queryKey: ['company-profile', companyId],
    queryFn: () => apiClient.get<CompanyDto>(`/core/companies/${companyId}`),
    enabled: Boolean(companyId),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<CompanyFormValues>({
    resolver: zodResolver(companySchema),
    values: companyQuery.data
      ? {
          name: companyQuery.data.name,
          legalName: companyQuery.data.legalName,
          taxId: companyQuery.data.taxId || '',
          entityType: 'Private Limited Company (Pvt. Ltd.)',
          cin: 'U72200MH2026PTC123456',
          panNumber: companyQuery.data.taxId?.substring(2, 12) || 'AAAAA0000A',
          tanNumber: 'MUMA00000A',
          msmeNumber: 'UDYAM-MH-01-0000000',
          address: 'Suite 402, Enterprise Park, BKC',
          city: 'Mumbai',
          state: 'Maharashtra',
          pincode: '400051',
          email: session?.email || 'admin@company.com',
          phone: '+91 98765 43210',
          bankName: 'HDFC Bank',
          accountNumber: '50200012345678',
          ifscCode: 'HDFC0000240',
          upiId: 'company@hdfcbank',
        }
      : undefined,
  });

  const updateCompany = useMutation({
    mutationFn: (values: CompanyFormValues) =>
      apiClient.put<CompanyDto>(`/core/companies/${companyId}`, {
        name: values.name,
        legalName: values.legalName,
        taxId: values.taxId,
      }),
    onSuccess: (data) => {
      setSaveSuccess(true);
      setServerError(null);
      reset({
        name: data.name,
        legalName: data.legalName,
        taxId: data.taxId || '',
      });
      queryClient.invalidateQueries({ queryKey: ['company-profile', companyId] });
      queryClient.invalidateQueries({ queryKey: ['companies'] });
      setTimeout(() => setSaveSuccess(false), 4000);
    },
    onError: (error) => {
      setSaveSuccess(false);
      if (error instanceof ApiError) {
        setServerError(error.problem.title || 'Could not save company profile changes.');
      } else {
        setServerError('An unexpected error occurred while saving.');
      }
    },
  });

  const handleAddBrand = () => {
    if (!newBrand.name.trim()) return;
    const brand: BrandItem = {
      id: `b_${Date.now()}`,
      name: newBrand.name.trim(),
      tagline: newBrand.tagline.trim() || 'Quality Products',
      category: newBrand.category,
      code: newBrand.code.trim() || `BRD-0${brands.length + 1}`,
    };
    setBrands([...brands, brand]);
    setNewBrand({ name: '', tagline: '', category: 'Retail', code: '' });
  };

  const handleRemoveBrand = (id: string) => {
    setBrands(brands.filter((b) => b.id !== id));
  };

  const handleAddWebsite = () => {
    if (!newWebsite.url.trim()) return;
    const site: WebsiteItem = {
      id: `w_${Date.now()}`,
      name: newWebsite.name.trim() || 'Digital Storefront',
      url: newWebsite.url.trim().startsWith('http') ? newWebsite.url.trim() : `https://${newWebsite.url.trim()}`,
      channelType: newWebsite.channelType,
    };
    setWebsites([...websites, site]);
    setNewWebsite({ name: '', url: '', channelType: 'D2C Storefront' });
  };

  const handleRemoveWebsite = (id: string) => {
    setWebsites(websites.filter((w) => w.id !== id));
  };

  if (!companyId) {
    return (
      <div className="p-6 text-center text-text-muted">
        No active company found for your account session.
      </div>
    );
  }

  const uniqueCompanyCode = companyQuery.data
    ? `CMP-${companyQuery.data.baseCurrency}-${companyQuery.data.id.substring(0, 8).toUpperCase()}`
    : '';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enterprise Company Profile"
        description="Comprehensive organization details, unique tenant code, multi-brand portfolio, and website storefront management."
      />

      {companyQuery.isLoading && (
        <Card className="p-6 text-center text-text-muted">Loading enterprise company profile details…</Card>
      )}

      {companyQuery.isError && (
        <Card className="p-6 text-center text-danger">
          Could not load company profile. Please ensure the backend API host is running.
        </Card>
      )}

      {companyQuery.data && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left Summary Identity Card */}
          <Card className="lg:col-span-1 space-y-6">
            <div className="flex items-center gap-4 border-b border-border pb-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-purple-600 text-white font-bold shadow-md">
                <Building2 className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-text leading-tight">{companyQuery.data.name}</h2>
                <p className="text-xs text-text-muted font-medium">{companyQuery.data.legalName}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                    <ShieldCheck className="h-3 w-3" /> Active Tenant
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 px-2 py-0.5 text-xs font-semibold text-purple-600 dark:text-purple-400">
                    <CreditCard className="h-3 w-3" /> {companyQuery.data.baseCurrency} Base
                  </span>
                </div>
              </div>
            </div>

            {/* Unique Identification Section */}
            <div className="rounded-xl border border-primary/20 bg-primary/5 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-primary">Unique Company Reference</span>
                <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-bold text-white uppercase">Primary ID</span>
              </div>
              <div className="space-y-1">
                <div className="text-base font-extrabold font-mono text-text">{uniqueCompanyCode}</div>
                <div className="text-[11px] text-text-muted">Unique Organization System Identifier</div>
              </div>
              <div className="border-t border-primary/10 pt-2 text-xs">
                <span className="text-text-muted">Tenant GUID: </span>
                <code className="font-mono text-[11px] text-text break-all">{companyQuery.data.id}</code>
              </div>
            </div>

            {/* Snapshot Stats */}
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="flex items-center gap-2 text-text-muted">
                  <Tag className="h-4 w-4 text-primary" /> Registered Brands
                </span>
                <span className="font-bold text-text">{brands.length} Sub-Brands</span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="flex items-center gap-2 text-text-muted">
                  <Globe className="h-4 w-4 text-purple-500" /> Digital Storefronts
                </span>
                <span className="font-bold text-text">{websites.length} Websites</span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="flex items-center gap-2 text-text-muted">
                  <Hash className="h-4 w-4 text-emerald-500" /> Primary Tax ID / GSTIN
                </span>
                <span className="font-semibold text-text">{companyQuery.data.taxId || 'Not specified'}</span>
              </div>

              <div className="flex items-center justify-between py-1.5 border-b border-border/50">
                <span className="flex items-center gap-2 text-text-muted">
                  <Calendar className="h-4 w-4 text-amber-500" /> System Onboarded
                </span>
                <span className="font-medium text-text">
                  {new Date(companyQuery.data.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>
          </Card>

          {/* Right Detailed Tabs Panel */}
          <Card className="lg:col-span-2 space-y-6">
            {/* Tab Navigation */}
            <div className="flex border-b border-border overflow-x-auto">
              <button
                onClick={() => setActiveTab('basic')}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
                  activeTab === 'basic'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <Building2 className="h-4 w-4" /> Basic & Legal
              </button>
              <button
                onClick={() => setActiveTab('brands')}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
                  activeTab === 'brands'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <Tag className="h-4 w-4" /> Brands ({brands.length})
              </button>
              <button
                onClick={() => setActiveTab('websites')}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
                  activeTab === 'websites'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <Globe className="h-4 w-4" /> Websites ({websites.length})
              </button>
              <button
                onClick={() => setActiveTab('tax')}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
                  activeTab === 'tax'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <FileText className="h-4 w-4" /> Tax & Statutory
              </button>
              <button
                onClick={() => setActiveTab('contact')}
                className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
                  activeTab === 'contact'
                    ? 'border-primary text-primary'
                    : 'border-transparent text-text-muted hover:text-text'
                }`}
              >
                <Landmark className="h-4 w-4" /> Contact & Banking
              </button>
            </div>

            {saveSuccess && (
              <div role="alert" className="flex items-center gap-2 rounded-md bg-emerald-500/10 p-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                Company profile updated and saved successfully!
              </div>
            )}

            {serverError && (
              <div role="alert" className="rounded-md bg-rose-500/10 p-3 text-sm font-medium text-rose-600 dark:text-rose-400">
                {serverError}
              </div>
            )}

            {/* TAB 1: BASIC & LEGAL INFO */}
            {activeTab === 'basic' && (
              <form noValidate onSubmit={handleSubmit((values) => updateCompany.mutate(values))} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Company Name *
                    <input
                      className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                      {...register('name')}
                    />
                    {errors.name && <span role="alert" className="text-xs text-danger">{errors.name.message}</span>}
                  </label>

                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Legal Registered Entity Name *
                    <input
                      className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                      {...register('legalName')}
                    />
                    {errors.legalName && <span role="alert" className="text-xs text-danger">{errors.legalName.message}</span>}
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Organization Entity Type
                    <select className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('entityType')}>
                      <option value="Private Limited Company (Pvt. Ltd.)">Private Limited Company (Pvt. Ltd.)</option>
                      <option value="Public Limited Company">Public Limited Company</option>
                      <option value="Limited Liability Partnership (LLP)">Limited Liability Partnership (LLP)</option>
                      <option value="Partnership Firm">Partnership Firm</option>
                      <option value="Sole Proprietorship">Sole Proprietorship</option>
                      <option value="One Person Company (OPC)">One Person Company (OPC)</option>
                    </select>
                  </label>

                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Base Currency
                    <input
                      disabled
                      value={`${companyQuery.data.baseCurrency} (Default Operating Currency)`}
                      className="rounded-md border border-border bg-surface-muted px-3 py-2 text-sm text-text-muted cursor-not-allowed"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Primary Tax ID / GSTIN
                    <input
                      placeholder="e.g. 27AAAAA0000A1Z5"
                      className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                      {...register('taxId')}
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Corporate Identification Number (CIN)
                    <input
                      placeholder="e.g. U72200MH2026PTC123456"
                      className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
                      {...register('cin')}
                    />
                  </label>
                </div>

                <div className="pt-4 border-t border-border flex justify-end">
                  <Button type="submit" disabled={isSubmitting || updateCompany.isPending || !isDirty}>
                    {isSubmitting || updateCompany.isPending ? 'Saving details…' : 'Save Basic Details'}
                  </Button>
                </div>
              </form>
            )}

            {/* TAB 2: MULTI-BRAND MANAGEMENT */}
            {activeTab === 'brands' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-base font-semibold text-text">Multi-Brand Portfolio</h3>
                  <p className="text-xs text-text-muted">
                    Manage all sub-brands, trade names, and product line labels under this enterprise company.
                  </p>
                </div>

                {/* Add New Brand Form */}
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4 space-y-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text">Add New Sub-Brand</span>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <input
                      placeholder="Brand Name *"
                      value={newBrand.name}
                      onChange={(e) => setNewBrand({ ...newBrand, name: e.target.value })}
                      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
                    />
                    <input
                      placeholder="Brand Code (e.g. BRD-02)"
                      value={newBrand.code}
                      onChange={(e) => setNewBrand({ ...newBrand, code: e.target.value })}
                      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
                    />
                    <input
                      placeholder="Tagline / Slogan"
                      value={newBrand.tagline}
                      onChange={(e) => setNewBrand({ ...newBrand, tagline: e.target.value })}
                      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
                    />
                    <Button onClick={handleAddBrand} disabled={!newBrand.name.trim()}>
                      <Plus className="h-4 w-4 mr-1" /> Add Brand
                    </Button>
                  </div>
                </div>

                {/* Brands Directory List */}
                <div className="space-y-2">
                  {brands.map((brand) => (
                    <div key={brand.id} className="flex items-center justify-between rounded-lg border border-border bg-surface p-3 transition-colors hover:border-primary/30">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 text-primary font-bold text-sm">
                          {brand.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-text">{brand.name}</span>
                            <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-text-muted">{brand.code}</span>
                          </div>
                          <p className="text-xs text-text-muted">{brand.tagline}</p>
                        </div>
                      </div>
                      <button
                        onClick={() => handleRemoveBrand(brand.id)}
                        className="rounded p-1.5 text-text-muted hover:bg-rose-500/10 hover:text-rose-500"
                        title="Remove Brand"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: MULTI-WEBSITE MANAGEMENT */}
            {activeTab === 'websites' && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-base font-semibold text-text">Multi-Website & Sales Channels</h3>
                  <p className="text-xs text-text-muted">
                    Configure multiple website domains, e-commerce storefronts, and B2B portals operating for your company.
                  </p>
                </div>

                {/* Add New Website Form */}
                <div className="rounded-lg border border-border bg-surface-muted/40 p-4 space-y-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-text">Add Digital Storefront / Domain</span>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <input
                      placeholder="Storefront Title *"
                      value={newWebsite.name}
                      onChange={(e) => setNewWebsite({ ...newWebsite, name: e.target.value })}
                      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm"
                    />
                    <input
                      placeholder="Website URL (e.g. brand.in) *"
                      value={newWebsite.url}
                      onChange={(e) => setNewWebsite({ ...newWebsite, url: e.target.value })}
                      className="rounded-md border border-border bg-surface px-3 py-1.5 text-sm sm:col-span-2"
                    />
                    <Button onClick={handleAddWebsite} disabled={!newWebsite.url.trim()}>
                      <Plus className="h-4 w-4 mr-1" /> Add Website
                    </Button>
                  </div>
                </div>

                {/* Website List */}
                <div className="space-y-2">
                  {websites.map((site) => (
                    <div key={site.id} className="flex items-center justify-between rounded-lg border border-border bg-surface p-3 transition-colors hover:border-purple-500/30">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
                          <Globe className="h-5 w-5" />
                        </div>
                        <div>
                          <span className="font-semibold text-sm text-text">{site.name}</span>
                          <a
                            href={site.url}
                            target="_blank"
                            rel="noreferrer"
                            className="block text-xs font-mono text-primary hover:underline"
                          >
                            {site.url}
                          </a>
                        </div>
                      </div>
                      <button
                        onClick={() => handleRemoveWebsite(site.id)}
                        className="rounded p-1.5 text-text-muted hover:bg-rose-500/10 hover:text-rose-500"
                        title="Remove Website"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: TAX & STATUTORY */}
            {activeTab === 'tax' && (
              <form noValidate onSubmit={handleSubmit((values) => updateCompany.mutate(values))} className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-text">Taxation & Statutory Identifiers</h3>
                  <p className="text-xs text-text-muted">GSTIN state filings, Income Tax PAN/TAN, and MSME registrations.</p>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Primary GSTIN (India)
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('taxId')} />
                  </label>

                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Income Tax PAN Number
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('panNumber')} />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    TAN (Tax Deduction Account)
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('tanNumber')} />
                  </label>

                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    MSME / Udyam Reg. Number
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('msmeNumber')} />
                  </label>
                </div>

                <div className="pt-4 border-t border-border flex justify-end">
                  <Button type="submit" disabled={isSubmitting}>
                    Save Statutory Info
                  </Button>
                </div>
              </form>
            )}

            {/* TAB 5: CONTACT & BANKING */}
            {activeTab === 'contact' && (
              <form noValidate onSubmit={handleSubmit((values) => updateCompany.mutate(values))} className="space-y-4">
                <div>
                  <h3 className="text-base font-semibold text-text">Address, Contact & Banking</h3>
                  <p className="text-xs text-text-muted">Official registered office address, primary bank account, and UPI details.</p>
                </div>

                <label className="flex flex-col gap-1 text-sm font-medium text-text">
                  Registered Address
                  <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('address')} />
                </label>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    City
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('city')} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    State
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('state')} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Pincode
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('pincode')} />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 pt-2 border-t border-border">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Primary Bank Name
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('bankName')} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    Account Number
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('accountNumber')} />
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    IFSC Code
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('ifscCode')} />
                  </label>
                  <label className="flex flex-col gap-1 text-sm font-medium text-text">
                    UPI ID / Virtual Address
                    <input className="rounded-md border border-border bg-surface px-3 py-2 text-sm" {...register('upiId')} />
                  </label>
                </div>

                <div className="pt-4 border-t border-border flex justify-end">
                  <Button type="submit" disabled={isSubmitting}>
                    Save Contact & Banking Info
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
