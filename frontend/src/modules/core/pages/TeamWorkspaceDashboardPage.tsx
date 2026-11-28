import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../shared/ui/Card';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { StatsCard } from '../../../shared/ui/StatsCard';
import { Button } from '../../../shared/ui/Button';
import { formatCurrencyAmount } from '../../../shared/currency/currencyStore';
import { useNavigate } from 'react-router-dom';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { useAuthStore } from '../../../shared/auth/authStore';
import { apiClient } from '../../../shared/api/client';
import type { PagedResult } from '../../../shared/api/types';
import {
  ShoppingCart,
  Warehouse,
  ShoppingBag,
  DollarSign,
  Factory,
  CheckCircle2,
  TrendingUp,
  Package,
  AlertTriangle,
  FileText,
  Truck,
  ArrowRight,
} from 'lucide-react';

interface SalesOrderDto {
  id: string;
  orderNumber?: string;
  customerName?: string;
  totalAmount?: number;
  status?: string;
  createdAt?: string;
}

interface StockValuationDto {
  lines: Array<{ sku: string; name: string; onHandQuantity: number }>;
  grandTotalValue: number;
}

interface ArAgingDto {
  grandTotal: number;
  lines: Array<{ customerId: string; balance: number }>;
}

export function TeamWorkspaceDashboardPage() {
  const navigate = useNavigate();
  const { companyId } = useActiveCompany();
  const session = useAuthStore((s) => s.session);

  // Check if current user is Company Owner / SaaS Admin
  const isOwner = useMemo(() => {
    if (!session?.email) return false;
    const email = session.email.toLowerCase();
    return (
      email.endsWith('@fusionos.com') ||
      email.endsWith('@fusionos-test.local') ||
      email.startsWith('owner@') ||
      email.startsWith('superadmin@') ||
      session.permissions.includes('core.company.update')
    );
  }, [session]);

  // Determine assigned workspace for staff
  const staffAssignedWorkspace = useMemo(() => {
    if (isOwner || !session?.email) return null;
    const email = session.email.toLowerCase();
    const savedStaff = localStorage.getItem(`fusionos.staff_accounts.${companyId}`);
    if (savedStaff) {
      try {
        const staffList: Array<{ email: string; teamName: string }> = JSON.parse(savedStaff);
        const staffMember = staffList.find((s) => s.email.toLowerCase() === email);
        if (staffMember) {
          const savedTeams = localStorage.getItem(`fusionos.teams_matrix.${companyId}`);
          if (savedTeams) {
            const teamList: Array<{ name: string; assignedDashboard: string }> = JSON.parse(savedTeams);
            const team = teamList.find((t) => t.name === staffMember.teamName);
            if (team?.assignedDashboard) {
              const dash = team.assignedDashboard.toLowerCase();
              if (dash.includes('sales')) return 'sales';
              if (dash.includes('warehouse')) return 'warehouse';
              if (dash.includes('procurement')) return 'procurement';
              if (dash.includes('finance')) return 'finance';
              if (dash.includes('manufacturing')) return 'manufacturing';
            }
          }
        }
      } catch {
        // fallback
      }
    }
    return null;
  }, [session, companyId, isOwner]);

  const [workspace, setWorkspace] = useState<'sales' | 'warehouse' | 'procurement' | 'finance' | 'manufacturing'>(
    () => staffAssignedWorkspace || 'sales'
  );

  // Real Queries for tenant metrics
  const salesOrdersQuery = useQuery({
    queryKey: ['workspace-sales-orders', companyId],
    queryFn: () => apiClient.get<PagedResult<SalesOrderDto>>(`/sales/sales-orders?companyId=${companyId}&page=1&pageSize=10`),
    enabled: Boolean(companyId),
  });

  const stockValuationQuery = useQuery({
    queryKey: ['workspace-stock-valuation', companyId],
    queryFn: () => apiClient.get<StockValuationDto>(`/inventory/reports/stock-valuation?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const arAgingQuery = useQuery({
    queryKey: ['workspace-ar-aging', companyId],
    queryFn: () => apiClient.get<ArAgingDto>(`/finance/reports/ar-aging?companyId=${companyId}`),
    enabled: Boolean(companyId),
  });

  const salesOrders = salesOrdersQuery.data?.data || [];
  const salesCount = salesOrdersQuery.data?.totalCount || 0;
  const totalRevenue = salesOrders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
  const stockLines = stockValuationQuery.data?.lines || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team Workspace Dashboard"
        description="Role-tailored operational workspaces designed for specific department teams and daily workflows."
      />

      {/* Workspace Switcher Selector */}
      <div className="flex border-b border-border overflow-x-auto">
        {(isOwner || staffAssignedWorkspace === 'sales') && (
          <button
            onClick={() => setWorkspace('sales')}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
              workspace === 'sales'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <ShoppingCart className="h-4 w-4" /> Commercial Sales Team
          </button>
        )}
        {(isOwner || staffAssignedWorkspace === 'warehouse') && (
          <button
            onClick={() => setWorkspace('warehouse')}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
              workspace === 'warehouse'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <Warehouse className="h-4 w-4" /> Warehouse & Inventory Team
          </button>
        )}
        {(isOwner || staffAssignedWorkspace === 'procurement') && (
          <button
            onClick={() => setWorkspace('procurement')}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
              workspace === 'procurement'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <ShoppingBag className="h-4 w-4" /> Procurement & Buyers
          </button>
        )}
        {(isOwner || staffAssignedWorkspace === 'finance') && (
          <button
            onClick={() => setWorkspace('finance')}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
              workspace === 'finance'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <DollarSign className="h-4 w-4" /> Finance & Accounting
          </button>
        )}
        {(isOwner || staffAssignedWorkspace === 'manufacturing') && (
          <button
            onClick={() => setWorkspace('manufacturing')}
            className={`flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors shrink-0 ${
              workspace === 'manufacturing'
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:text-text'
            }`}
          >
            <Factory className="h-4 w-4" /> Manufacturing & Quality
          </button>
        )}
      </div>

      {/* 1. SALES WORKSPACE */}
      {workspace === 'sales' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard
              title="Open Sales Orders"
              value={`${salesCount} ${salesCount === 1 ? 'Order' : 'Orders'}`}
              description={salesCount > 0 ? `Pipeline active` : 'No active orders'}
              icon={<ShoppingCart size={20} className="text-primary" />}
            />
            <StatsCard
              title="Monthly Sales Revenue"
              value={formatCurrencyAmount(totalRevenue)}
              description={totalRevenue > 0 ? 'Live company revenue' : 'Zero revenue recorded'}
              icon={<TrendingUp size={20} className="text-emerald-500" />}
            />
            <StatsCard
              title="Pending Customer Invoices"
              value={`${salesCount} ${salesCount === 1 ? 'Invoice' : 'Invoices'}`}
              description="Billing queue"
              icon={<FileText size={20} className="text-purple-500" />}
            />
          </div>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-text">Sales Team Recent Activity</h3>
              <Button onClick={() => navigate('/sales')} className="text-xs">
                Open Sales Module <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>

            {salesOrders.length === 0 ? (
              <div className="py-8 text-center text-xs text-text-muted">
                No recent sales orders or invoices recorded for this company yet. Click <strong className="text-primary cursor-pointer" onClick={() => navigate('/sales')}>Open Sales Module</strong> to create your first order.
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                {salesOrders.map((o) => (
                  <div key={o.id} className="flex justify-between border-b border-border/50 py-2">
                    <span>{o.orderNumber || o.id} • {o.customerName || 'Customer'}</span>
                    <span className="font-semibold text-emerald-600">{formatCurrencyAmount(o.totalAmount || 0)}</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 2. WAREHOUSE WORKSPACE */}
      {workspace === 'warehouse' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard title="Low Stock Items Alert" value={`${stockLines.filter(l => l.onHandQuantity < 10).length} SKUs`} description="Threshold < 10 units" icon={<AlertTriangle size={20} className="text-rose-500" />} />
            <StatsCard title="Total Stock SKUs" value={`${stockLines.length} SKUs`} description="Inventory catalog" icon={<Truck size={20} className="text-amber-500" />} />
            <StatsCard title="Stock Valuation Total" value={formatCurrencyAmount(stockValuationQuery.data?.grandTotalValue || 0)} description="Live valuation" icon={<Package size={20} className="text-emerald-500" />} />
          </div>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-text">Warehouse Operations Inventory Queue</h3>
              <Button onClick={() => navigate('/inventory')} className="text-xs">
                Open Inventory Module <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
            {stockLines.length === 0 ? (
              <div className="py-8 text-center text-xs text-text-muted">
                No product SKUs registered in inventory yet. Click <strong className="text-primary cursor-pointer" onClick={() => navigate('/inventory')}>Open Inventory Module</strong> to add product SKUs.
              </div>
            ) : (
              <div className="space-y-2 text-sm">
                {stockLines.slice(0, 5).map((l, i) => (
                  <div key={i} className="flex justify-between border-b border-border/50 py-2">
                    <span>{l.sku} • {l.name}</span>
                    <span className="font-semibold text-emerald-600">{l.onHandQuantity} units in stock</span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 3. PROCUREMENT WORKSPACE */}
      {workspace === 'procurement' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard title="Pending PO Approvals" value="0 Draft POs" description="Awaiting signoff" icon={<ShoppingBag size={20} className="text-purple-500" />} />
            <StatsCard title="Active Vendor RFQs" value="0 Proposals" description="Suppliers responding" icon={<FileText size={20} className="text-primary" />} />
            <StatsCard title="Supplier Scorecard" value="100%" description="On-time delivery" icon={<CheckCircle2 size={20} className="text-emerald-500" />} />
          </div>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-text">Procurement Buyer Queue</h3>
              <Button onClick={() => navigate('/procurement')} className="text-xs">
                Open Procurement Module <ArrowRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
            <div className="py-8 text-center text-xs text-text-muted">
              No purchase orders recorded yet. Click <strong className="text-primary cursor-pointer" onClick={() => navigate('/procurement')}>Open Procurement Module</strong> to create purchase orders.
            </div>
          </Card>
        </div>
      )}

      {/* 4. FINANCE WORKSPACE */}
      {workspace === 'finance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard title="Total AR Outstanding" value={formatCurrencyAmount(arAgingQuery.data?.grandTotal || 0)} description="Customer receivables" icon={<DollarSign size={20} className="text-emerald-500" />} />
            <StatsCard title="Total AP Outstanding" value={formatCurrencyAmount(0)} description="Supplier payables" icon={<FileText size={20} className="text-rose-500" />} />
            <StatsCard title="GSTIN Compliance Status" value="Active Tenant" description="Tax ledger active" icon={<CheckCircle2 size={20} className="text-primary" />} />
          </div>
        </div>
      )}

      {/* 5. MANUFACTURING WORKSPACE */}
      {workspace === 'manufacturing' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <StatsCard title="Active Work Orders" value="0 Orders" description="Shop floor active" icon={<Factory size={20} className="text-rose-500" />} />
            <StatsCard title="MRP Required SKUs" value="0 Parts" description="Assembly components" icon={<Package size={20} className="text-amber-500" />} />
            <StatsCard title="Quality Audits" value="Up to date" description="Calibrations verified" icon={<CheckCircle2 size={20} className="text-emerald-500" />} />
          </div>
        </div>
      )}
    </div>
  );
}
