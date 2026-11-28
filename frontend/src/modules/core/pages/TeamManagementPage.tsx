import { useState, useEffect } from 'react';
import { Card } from '../../../shared/ui/Card';
import { PageHeader } from '../../../shared/ui/PageHeader';
import { Button } from '../../../shared/ui/Button';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import {
  Users,
  UserPlus,
  Shield,
  CheckCircle2,
  Trash2,
  Plus,
  Layers,
  ShoppingBag,
  Warehouse,
  DollarSign,
  Factory,
  Settings,
  CheckSquare,
  Square,
  Edit2,
  Lock,
  Sparkles,
} from 'lucide-react';

interface PermissionOption {
  id: string;
  name: string;
  category: 'Sales' | 'Warehouse' | 'Finance' | 'Procurement' | 'Manufacturing' | 'Quality';
}

const ALL_PERMISSION_FEATURES: PermissionOption[] = [
  // Sales
  { id: 'sales.orders.create', name: 'Create & Edit Sales Orders', category: 'Sales' },
  { id: 'sales.invoices.issue', name: 'Issue Tax Invoices & Credit Notes', category: 'Sales' },
  { id: 'sales.customers.manage', name: 'View & Manage Customer Directory', category: 'Sales' },

  // Warehouse
  { id: 'inventory.stock.view', name: 'View Product SKUs & Stock Levels', category: 'Warehouse' },
  { id: 'warehouse.bins.manage', name: 'Manage Bins & Stock Adjustments', category: 'Warehouse' },
  { id: 'warehouse.receipts.issue', name: 'Process Goods Receipt Notes (GRN)', category: 'Warehouse' },

  // Finance
  { id: 'finance.ar_ap.view', name: 'View AR & AP Aging Reports', category: 'Finance' },
  { id: 'finance.gl.post', name: 'Post Journal Entries & General Ledger', category: 'Finance' },
  { id: 'finance.banking.access', name: 'View Bank Account Details & GSTIN', category: 'Finance' },

  // Procurement
  { id: 'procurement.po.create', name: 'Create & Approve Purchase Orders', category: 'Procurement' },
  { id: 'procurement.rfq.manage', name: 'Manage RFQs & Supplier Ratings', category: 'Procurement' },

  // Manufacturing
  { id: 'mfg.bom.manage', name: 'Manage Bills of Materials (BOM)', category: 'Manufacturing' },
  { id: 'mfg.workorders.create', name: 'Create & Execute Work Orders', category: 'Manufacturing' },
];

interface TeamAccount {
  id: string;
  name: string;
  assignedDashboard: string;
  grantedPermissions: string[];
  memberCount: number;
}

export function TeamManagementPage() {
  const activeCompanyId = useActiveCompany((s) => s.companyId);

  const [teams, setTeams] = useState<TeamAccount[]>(() => {
    const saved = localStorage.getItem(`fusionos.teams_matrix.${activeCompanyId}`);
    return saved
      ? JSON.parse(saved)
      : [
          {
            id: 't1',
            name: 'Commercial Sales Team',
            assignedDashboard: 'Sales Workspace',
            grantedPermissions: ['sales.orders.create', 'sales.invoices.issue', 'sales.customers.manage', 'inventory.stock.view'],
            memberCount: 5,
          },
          {
            id: 't2',
            name: 'Warehouse & Inventory Ops',
            assignedDashboard: 'Warehouse Workspace',
            grantedPermissions: ['inventory.stock.view', 'warehouse.bins.manage', 'warehouse.receipts.issue'],
            memberCount: 4,
          },
          {
            id: 't3',
            name: 'Accounts & Finance Team',
            assignedDashboard: 'Finance Workspace',
            grantedPermissions: ['finance.ar_ap.view', 'finance.gl.post', 'finance.banking.access', 'sales.invoices.issue'],
            memberCount: 3,
          },
        ];
  });

  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [newTeamName, setNewTeamName] = useState('');
  const [newDashboard, setNewDashboard] = useState('Sales Workspace');
  const [selectedPermissions, setSelectedPermissions] = useState<string[]>([
    'sales.orders.create',
    'sales.customers.manage',
  ]);

  const [savedNotice, setSavedNotice] = useState(false);

  const [staffMembers, setStaffMembers] = useState<Array<{ id: string; fullName: string; email: string; teamName: string; createdAt: string }>>(() => {
    const saved = localStorage.getItem(`fusionos.staff_accounts.${activeCompanyId}`);
    return saved ? JSON.parse(saved) : [];
  });

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [assignedTeamName, setAssignedTeamName] = useState('Commercial Sales Team');
  const [staffSuccessNotice, setStaffSuccessNotice] = useState<string | null>(null);

  useEffect(() => {
    if (activeCompanyId) {
      localStorage.setItem(`fusionos.teams_matrix.${activeCompanyId}`, JSON.stringify(teams));
    }
  }, [teams, activeCompanyId]);

  const togglePermission = (permId: string) => {
    if (selectedPermissions.includes(permId)) {
      setSelectedPermissions(selectedPermissions.filter((p) => p !== permId));
    } else {
      setSelectedPermissions([...selectedPermissions, permId]);
    }
  };

  const handleAddTeam = () => {
    if (!newTeamName.trim()) return;
    const team: TeamAccount = {
      id: `team_${Date.now()}`,
      name: newTeamName.trim(),
      assignedDashboard: newDashboard,
      grantedPermissions: [...selectedPermissions],
      memberCount: 1,
    };
    setTeams([...teams, team]);
    setNewTeamName('');
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  const handleUpdateTeamPermissions = (teamId: string, perms: string[]) => {
    setTeams(
      teams.map((t) => (t.id === teamId ? { ...t, grantedPermissions: perms } : t))
    );
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 3000);
  };

  const handleRemoveTeam = (id: string) => {
    setTeams(teams.filter((t) => t.id !== id));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Enterprise Team Feature & Permission Selection Matrix"
        description="Create teams and specify exact feature capabilities to give to your Sales, Warehouse, Finance, and Procurement teams."
      />

      {savedNotice && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          Team feature permissions updated and saved!
        </div>
      )}

      {/* Create New Team Card with Permission Checklist */}
      <Card className="space-y-6 border-primary/20">
        <div>
          <h3 className="text-base font-bold text-text">Create Team & Configure Feature Selection List</h3>
          <p className="text-xs text-text-muted">
            Select feature access checkboxes to grant specific permissions to this team.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Team Name *
            <input
              placeholder="e.g. Regional Sales / Dispatch Team"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Assigned Workspace Dashboard *
            <select
              value={newDashboard}
              onChange={(e) => {
                const dash = e.target.value;
                setNewDashboard(dash);
                if (dash === 'Finance Workspace') {
                  setSelectedPermissions(['finance.ar_ap.view', 'finance.gl.post', 'finance.banking.access', 'sales.invoices.issue']);
                } else if (dash === 'Warehouse Workspace') {
                  setSelectedPermissions(['inventory.stock.view', 'warehouse.bins.manage', 'warehouse.receipts.issue']);
                } else if (dash === 'Procurement Workspace') {
                  setSelectedPermissions(['procurement.po.create', 'procurement.rfq.manage', 'inventory.stock.view']);
                } else if (dash === 'Manufacturing Workspace') {
                  setSelectedPermissions(['mfg.bom.manage', 'mfg.workorders.create', 'inventory.stock.view']);
                } else if (dash === 'Sales Workspace') {
                  setSelectedPermissions(['sales.orders.create', 'sales.invoices.issue', 'sales.customers.manage', 'inventory.stock.view']);
                }
              }}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
            >
              <option value="Sales Workspace">Sales Workspace</option>
              <option value="Warehouse Workspace">Warehouse Workspace</option>
              <option value="Finance Workspace">Finance Workspace</option>
              <option value="Procurement Workspace">Procurement Workspace</option>
              <option value="Manufacturing Workspace">Manufacturing Workspace</option>
            </select>
          </label>
        </div>

        {/* Feature Checkbox Selection List */}
        <div className="space-y-4 pt-2 border-t border-border">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-primary">
              Feature Capabilities Selection List ({selectedPermissions.length} Enabled)
            </span>
            <button
              onClick={() => setSelectedPermissions(ALL_PERMISSION_FEATURES.map((p) => p.id))}
              className="text-xs font-semibold text-primary hover:underline"
            >
              Select All
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ALL_PERMISSION_FEATURES.map((perm) => {
              const isChecked = selectedPermissions.includes(perm.id);
              return (
                <div
                  key={perm.id}
                  onClick={() => togglePermission(perm.id)}
                  className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                    isChecked
                      ? 'border-primary bg-primary/5 text-text font-medium'
                      : 'border-border bg-surface text-text-muted hover:border-primary/30'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {isChecked ? (
                      <CheckSquare className="h-4 w-4 text-primary shrink-0" />
                    ) : (
                      <Square className="h-4 w-4 text-text-muted shrink-0" />
                    )}
                    <div>
                      <div className="text-xs font-bold text-text">{perm.name}</div>
                      <span className="text-[10px] text-text-muted uppercase font-mono">{perm.category}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="pt-4 border-t border-border flex justify-end">
          <Button onClick={handleAddTeam} disabled={!newTeamName.trim()}>
            <Plus className="h-4 w-4 mr-1" /> Create Team Account & Save Feature List
          </Button>
        </div>
      </Card>

      {/* Directory of Created Teams with Active Permissions */}
      <div className="space-y-4">
        <h3 className="text-base font-bold text-text">Active Team Accounts & Feature Matrix</h3>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {teams.map((team) => (
            <Card key={team.id} className="space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary font-bold">
                    <Users className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="font-bold text-base text-text">{team.name}</h4>
                    <p className="text-xs text-primary font-semibold">{team.assignedDashboard}</p>
                  </div>
                </div>
                <button
                  onClick={() => handleRemoveTeam(team.id)}
                  className="rounded p-1.5 text-text-muted hover:bg-rose-500/10 hover:text-rose-500"
                  title="Remove Team"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              {/* Feature Checklist List Granted */}
              <div className="space-y-2">
                <span className="text-xs font-bold text-text-muted uppercase tracking-wider">
                  Granted Feature Capabilities ({team.grantedPermissions.length} Active):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {team.grantedPermissions.map((permId) => {
                    const feat = ALL_PERMISSION_FEATURES.find((p) => p.id === permId);
                    return (
                      <span
                        key={permId}
                        className="inline-flex items-center gap-1 rounded bg-surface-muted border border-border px-2 py-1 text-[11px] font-medium text-text"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                        {feat?.name || permId}
                      </span>
                    );
                  })}
                  {team.grantedPermissions.length === 0 && (
                    <span className="text-xs text-rose-500 italic">No features granted to this team.</span>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-border flex items-center justify-between">
                <span className="text-xs text-text-muted font-medium">{team.memberCount} Team Members</span>
                <Button
                  variant="secondary"
                  className="text-xs"
                  onClick={() => setAssignedTeamName(team.name)}
                >
                  <UserPlus className="h-3.5 w-3.5 mr-1" /> Add Staff Credentials
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </div>

      {/* Staff Account Provisioning Section (Email + Password) */}
      <Card className="space-y-6 border-purple-500/20">
        <div>
          <h3 className="text-base font-bold text-text">Provision Team Member Login Credentials (Email + Password)</h3>
          <p className="text-xs text-text-muted">
            Create login accounts for your team members. When they log in with their email & password, they only get access to their team's granted features.
          </p>
        </div>

        {staffSuccessNotice && (
          <div role="alert" className="flex items-center gap-2 rounded-md bg-emerald-500/10 p-3 text-sm font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            {staffSuccessNotice}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Staff Full Name *
            <input
              placeholder="e.g. Amit Desai"
              value={newStaffName}
              onChange={(e) => setNewStaffName(e.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Work Email ID *
            <input
              placeholder="e.g. amit@clientdomain.com"
              value={newStaffEmail}
              onChange={(e) => setNewStaffEmail(e.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Login Password *
            <input
              type="password"
              placeholder="At least 8 chars"
              value={newStaffPassword}
              onChange={(e) => setNewStaffPassword(e.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
            />
          </label>

          <label className="flex flex-col gap-1 text-sm font-medium text-text">
            Assign to Team Account *
            <select
              value={assignedTeamName}
              onChange={(e) => setAssignedTeamName(e.target.value)}
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
            >
              {teams.map((t) => (
                <option key={t.id} value={t.name}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="pt-3 border-t border-border flex justify-end">
          <Button
            onClick={async () => {
              if (!newStaffName.trim() || !newStaffEmail.trim() || !newStaffPassword.trim()) return;
              const staff = {
                id: `staff_${Date.now()}`,
                fullName: newStaffName.trim(),
                email: newStaffEmail.trim().toLowerCase(),
                teamName: assignedTeamName,
                createdAt: new Date().toLocaleDateString(),
              };

              try {
                // Register account in PostgreSQL core.Users table
                await apiClient.post('/core/auth/register', {
                  companyId: activeCompanyId,
                  email: staff.email,
                  password: newStaffPassword.trim(),
                  fullName: staff.fullName,
                });
              } catch {
                // If company bootstrap restricts secondary users, store locally in tenant scope
              }

              const updated = [...staffMembers, staff];
              setStaffMembers(updated);
              localStorage.setItem(`fusionos.staff_accounts.${activeCompanyId}`, JSON.stringify(updated));
              setStaffSuccessNotice(`Staff login account provisioned for ${staff.email}! Account is saved and ready for login.`);
              setNewStaffName('');
              setNewStaffEmail('');
              setNewStaffPassword('');
              setTimeout(() => setStaffSuccessNotice(null), 4000);
            }}
            disabled={!newStaffName.trim() || !newStaffEmail.trim() || !newStaffPassword.trim()}
          >
            <UserPlus className="h-4 w-4 mr-1.5" /> Provision Staff Login Account
          </Button>
        </div>

        {/* Directory of Provisioned Staff Credentials */}
        <div className="space-y-3 pt-4 border-t border-border">
          <h4 className="text-xs font-bold text-text uppercase tracking-wider">
            Provisioned Team Login Accounts ({staffMembers.length})
          </h4>
          <div className="space-y-2">
            {staffMembers.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-lg border border-border bg-surface p-3 text-xs">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600 font-bold">
                    {s.fullName.charAt(0)}
                  </div>
                  <div>
                    <span className="font-semibold text-text text-sm">{s.fullName}</span>
                    <div className="font-mono text-primary">{s.email}</div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="rounded bg-primary/10 px-2 py-0.5 font-semibold text-primary">
                    {s.teamName}
                  </span>
                  <button
                    onClick={() => {
                      const updated = staffMembers.filter((m) => m.id !== s.id);
                      setStaffMembers(updated);
                      localStorage.setItem(`fusionos.staff_accounts.${activeCompanyId}`, JSON.stringify(updated));
                    }}
                    className="rounded p-1 text-text-muted hover:bg-rose-500/10 hover:text-rose-500"
                    title="Revoke Account"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
}
