/**
 * Screen registry: every sidebar sub-item is its own screen, in business-workflow
 * order. A screen is either an existing page (`to`) or a dedicated route
 * `/<module>/<slug>` that renders one existing panel (`panel`) inside the
 * workflow shell. The sidebar, the routes and the step bar are all generated
 * from this list, so adding a screen means adding one line here.
 */
export interface Screen {
  title: string;
  /** Workflow stage heading, e.g. "Master data". */
  stage: string;
  description: string;
  /** Existing page this screen opens (no generated route). */
  to?: string;
  /** Panel component (file + export name) rendered on `/<module>/<slug>`. */
  panel?: string;
  slug?: string;
  /** Permission for this screen when it differs from the module's (e.g. Payroll). */
  permission?: string;
}

export interface ModuleWorkflow {
  /** Permission needed to open the generated screens (same as the module's main page). */
  permission: string;
  screens: Screen[];
}

const p = (title: string, stage: string, description: string, panel: string, slug: string): Screen => ({ title, stage, description, panel, slug });
/** Same as p(), for a screen gated by its own permission instead of the module's. */
const pp = (title: string, stage: string, description: string, panel: string, slug: string, permission: string): Screen => ({ title, stage, description, panel, slug, permission });
const x = (title: string, stage: string, description: string, to: string): Screen => ({ title, stage, description, to });

export const WORKFLOWS: Record<string, ModuleWorkflow> = {
  inventory: {
    permission: 'inventory.product.read',
    screens: [
      x('Products', '1 · Master data', 'Create and maintain materials: SKU, unit of measure, classification.', '/inventory'),
      p('Attribute schema', '1 · Master data', 'Define custom attributes captured on products.', 'AttributeDefinitionsPanel', 'attributes'),
      x('Goods movement (MIGO)', '2 · Receive', 'Post goods receipts against approved purchase orders.', '/inventory/migo'),
      p('Batches', '3 · Track', 'Batch / lot numbers, expiry and quantities.', 'BatchesPanel', 'batches'),
      p('Serial numbers', '3 · Track', 'Serialised units and their status.', 'SerialUnitsPanel', 'serials'),
      p('Reservations', '4 · Allocate', 'Reserve stock for sales orders and production.', 'ReservationsPanel', 'reservations'),
      p('Stock transfers', '4 · Allocate', 'Move stock between locations.', 'TransfersPanel', 'transfers'),
      p('Stock ledger', '5 · Reports', 'Every stock movement with running balance.', 'StockLedgerPanel', 'stock-ledger'),
      p('Inventory valuation', '5 · Reports', 'Stock value by material and costing method.', 'InventoryValuationPanel', 'valuation'),
      p('Channel SKU mapping', '6 · Sales channels', 'Map Shopify, Amazon, Flipkart, Meesho and other channel SKUs to FusionOS products.', 'ChannelSkuMappingPanel', 'channel-mapping'),
      p('Marketplace listing upload', '6 · Sales channels', 'Download ready-to-upload listing, price and stock files for each channel.', 'ChannelListingExportPanel', 'channel-listings'),
    ],
  },
  warehouse: {
    permission: 'warehouse.warehouse.read',
    screens: [
      x('Warehouses', '1 · Layout', 'Plants and warehouses.', '/warehouse'),
      p('Zones', '1 · Layout', 'Storage zones inside a warehouse.', 'ZonesPanel', 'zones'),
      p('Racks', '1 · Layout', 'Racks within zones.', 'RacksPanel', 'racks'),
      p('Shelves', '1 · Layout', 'Shelves on racks.', 'ShelvesPanel', 'shelves'),
      p('Bins', '1 · Layout', 'Bin locations for put-away and picking.', 'BinsPanel', 'bins'),
      p('Goods receipts', '2 · Inbound', 'Receive stock and confirm put-away.', 'GoodsReceiptsPanel', 'goods-receipts'),
      p('Pick lists', '3 · Outbound', 'Pick stock for dispatch.', 'PickListsPanel', 'pick-lists'),
      p('Cycle counts', '4 · Control', 'Count stock and post variances.', 'CycleCountsPanel', 'cycle-counts'),
    ],
  },
  procurement: {
    permission: 'procurement.supplier.read',
    screens: [
      x('Suppliers', '1 · Vendors', 'Vendor master data.', '/procurement'),
      p('Supplier ratings', '1 · Vendors', 'Score vendors on quality, price and delivery.', 'SupplierRatingsPanel', 'ratings'),
      p('Supplier contracts', '1 · Vendors', 'Contracts and agreed terms.', 'SupplierContractsPanel', 'contracts'),
      p('Price history', '2 · Source', 'Past purchase prices by material and vendor.', 'PriceHistoryPanel', 'price-history'),
      p('Requests for quotation', '2 · Source', 'Ask vendors for quotes and compare.', 'RfqsPanel', 'rfqs'),
      x('Purchase orders (ME21N)', '3 · Order', 'Create, approve and track purchase orders.', '/procurement/orders'),
      p('PO register', '3 · Order', 'Purchase orders with per-line tax and approval actions.', 'PurchaseOrdersPanel', 'po-register'),
      x('Goods receipt (MIGO)', '4 · Receive', 'Receive ordered goods.', '/inventory/migo'),
      p('Vendor returns', '5 · After-sales', 'Return rejected goods to vendors.', 'VendorReturnsPanel', 'vendor-returns'),
    ],
  },
  sales: {
    permission: 'sales.customer.read',
    screens: [
      x('Customers', '1 · Customers & pricing', 'Customer master data and credit limits.', '/sales'),
      p('Price lists', '1 · Customers & pricing', 'Price lists assigned to customers.', 'PriceListsPanel', 'price-lists'),
      p('Discount rules', '1 · Customers & pricing', 'Automatic discount rules.', 'DiscountRulesPanel', 'discount-rules'),
      p('Quotations', '2 · Quote', 'Quote customers before an order.', 'QuotationsPanel', 'quotations'),
      x('Sales orders (VA01)', '3 · Order', 'Create and confirm sales orders.', '/sales/orders'),
      p('Marketplace orders', '3 · Order', 'Import Shopify, Amazon, Flipkart, Meesho and Unicommerce order reports as sales orders.', 'ChannelOrderImportPanel', 'channel-orders'),
      p('Order register', '3 · Order', 'Full order list with backorder handling and automatic discounts.', 'SalesOrdersPanel', 'order-register'),
      p('Dispatches', '4 · Deliver', 'Dispatch confirmed orders from a warehouse.', 'DispatchesPanel', 'dispatches'),
      x('Billing (VF01)', '5 · Bill', 'Create, issue and e-invoice billing documents.', '/sales/billing'),
      p('Invoice register', '5 · Bill', 'Invoices with per-line tax calculation.', 'InvoicesPanel', 'invoice-register'),
      p('Credit notes', '6 · After-sales', 'Credit customers against invoices.', 'CreditNotesPanel', 'credit-notes'),
      p('Sales returns', '6 · After-sales', 'Receive returned goods.', 'SalesReturnsPanel', 'returns'),
      p('Commissions', '7 · Incentives', 'Sales-person commissions.', 'CommissionsPanel', 'commissions'),
    ],
  },
  finance: {
    permission: 'finance.account.read',
    screens: [
      x('Chart of accounts', '1 · Setup', 'Ledger accounts, GL and statements overview.', '/finance'),
      p('Finance settings', '1 · Setup', 'Posting and compliance settings.', 'FinanceSettingsPanel', 'settings'),
      p('Accounting periods', '1 · Setup', 'Open and close periods.', 'AccountingPeriodsPanel', 'periods'),
      p('Cost centers', '1 · Setup', 'Cost centers for analysis.', 'CostCentersPanel', 'cost-centers'),
      p('Exchange rates', '1 · Setup', 'Currency rates.', 'ExchangeRatesPanel', 'exchange-rates'),
      p('Tax jurisdictions', '2 · Tax setup', 'Jurisdictions (e.g. GST states).', 'TaxJurisdictionsPanel', 'tax-jurisdictions'),
      p('Tax rates', '2 · Tax setup', 'Rates per jurisdiction.', 'TaxRatesPanel', 'tax-rates'),
      p('GST setup', '2 · Tax setup', 'Your GSTIN, GST slabs, customer/supplier GSTIN and product HSN — with a readiness check.', 'GstSetupPanel', 'gst-setup'),
      p('Journal entries', '3 · Post', 'Manual journal postings.', 'JournalEntriesPanel', 'journal-entries'),
      p('Recurring journals', '3 · Post', 'Journals that repeat on a schedule.', 'RecurringJournalEntriesPanel', 'recurring-journals'),
      p('Receivables', '4 · Subledgers', 'Customer invoices and receipts.', 'ReceivablesPanel', 'receivables'),
      p('Payables', '4 · Subledgers', 'Vendor bills and payments.', 'PayablesPanel', 'payables'),
      p('Bank accounts', '5 · Bank & assets', 'Bank accounts.', 'BankAccountsPanel', 'bank-accounts'),
      p('Bank statement lines', '5 · Bank & assets', 'Import and reconcile statements.', 'BankStatementLinesPanel', 'bank-statements'),
      p('Fixed assets', '5 · Bank & assets', 'Assets and depreciation.', 'FixedAssetsPanel', 'fixed-assets'),
      p('Budgets', '5 · Bank & assets', 'Budgets by account and period.', 'BudgetsPanel', 'budgets'),
      p('Financial statements', '6 · Reports', 'Balance sheet, P&L and trial balance.', 'FinancialStatementsPanel', 'statements'),
      p('Tax period summary', '6 · Reports', 'Tax collected and paid per period.', 'TaxPeriodSummaryPanel', 'tax-summary'),
      p('GST return summary', '6 · Reports', 'GST return figures.', 'GstReturnSummaryPanel', 'gst-returns'),
      p('GSTR-1 return', '6 · Reports', 'Outward supplies (B2B, B2CL, B2CS, HSN) as GSTN JSON and Excel.', 'Gstr1Panel', 'gstr1'),
      p('E-way bill', '6 · Reports', 'E-way bill JSON for bulk generation on the e-way bill portal.', 'EwayBillPanel', 'eway-bill'),
    ],
  },
  manufacturing: {
    permission: 'manufacturing.bill-of-materials.read',
    screens: [
      x('Bills of materials', '1 · Engineering', 'Product structures and components.', '/manufacturing'),
      p('Work centers', '1 · Engineering', 'Work centers and capacity.', 'WorkCentersPanel', 'work-centers'),
      p('Machines', '1 · Engineering', 'Machines per work center.', 'MachinesPanel', 'machines'),
      p('Routing operations', '1 · Engineering', 'Operation sequences.', 'RoutingOperationsPanel', 'routing'),
      p('MRP', '2 · Plan', 'Material requirements planning.', 'MrpPanel', 'mrp'),
      p('Work orders', '3 · Produce', 'Create and run production orders.', 'WorkOrdersPanel', 'work-orders'),
      p('WIP summary', '4 · Monitor', 'Work in progress.', 'WorkInProgressSummaryPanel', 'wip'),
    ],
  },
  crm: {
    permission: 'crm.lead.read',
    screens: [
      x('Leads', '1 · Capture', 'Capture and qualify leads.', '/crm'),
      p('Campaigns', '1 · Capture', 'Marketing campaigns.', 'CampaignsPanel', 'campaigns'),
      p('Tags', '1 · Capture', 'Tags for segmentation.', 'TagsPanel', 'tags'),
      p('Accounts', '2 · Relationships', 'Customer accounts.', 'CrmAccountsPanel', 'accounts'),
      p('Contacts', '2 · Relationships', 'People at accounts.', 'ContactsPanel', 'contacts'),
      p('Opportunities', '3 · Sell', 'Pipeline and deal stages.', 'OpportunitiesPanel', 'opportunities'),
      p('Activities', '4 · Engage', 'Calls, meetings and notes.', 'ActivitiesPanel', 'activities'),
      p('Follow-up tasks', '4 · Engage', 'Tasks and reminders.', 'FollowUpTasksPanel', 'follow-ups'),
      p('Dashboard', '5 · Reports', 'CRM performance.', 'CrmDashboardPanel', 'dashboard'),
    ],
  },
  hrms: {
    permission: 'hrms.employee.read',
    screens: [
      x('Employees', '1 · Hire', 'Employee master data.', '/hrms'),
      pp('Onboarding', '1 · Hire', 'Onboarding checklists.', 'OnboardingPanel', 'onboarding', 'hrms.onboarding.read'),
      pp('Attendance', '2 · Time', 'Daily attendance.', 'AttendancePanel', 'attendance', 'hrms.attendance.read'),
      pp('Leave requests', '2 · Time', 'Request and approve leave.', 'LeaveRequestsPanel', 'leave-requests', 'hrms.leave-request.read'),
      pp('Leave balances', '2 · Time', 'Leave entitlements.', 'LeaveBalancesPanel', 'leave-balances', 'hrms.leave-balance.read'),
      pp('Payroll', '3 · Pay', 'Run payroll.', 'PayrollPanel', 'payroll', 'hrms.payroll.read'),
      pp('Offboarding', '4 · Exit', 'Exit checklists.', 'OffboardingPanel', 'offboarding', 'hrms.offboarding.read'),
    ],
  },
  quality: {
    permission: 'quality.inspection.read',
    screens: [
      x('Inspections', '1 · Inspect', 'Record inspections.', '/quality'),
      p('Inspection plans', '1 · Inspect', 'Plans and characteristics.', 'InspectionPlansPanel', 'plans'),
      p('Non-conformance reports', '2 · Resolve', 'Record defects.', 'NonConformanceReportsPanel', 'ncr'),
      p('Corrective actions', '2 · Resolve', 'CAPA actions.', 'CorrectiveActionsPanel', 'capa'),
      p('Quality holds', '2 · Resolve', 'Hold stock pending decision.', 'QualityHoldsPanel', 'holds'),
      p('Deviation requests', '2 · Resolve', 'Approve deviations.', 'DeviationRequestsPanel', 'deviations'),
      p('Quality audits', '3 · Assure', 'Internal audits.', 'QualityAuditsPanel', 'audits'),
      p('Calibration records', '3 · Assure', 'Instrument calibration.', 'CalibrationRecordsPanel', 'calibration'),
      p('Certificates', '3 · Assure', 'Certificates of analysis.', 'CertificatesPanel', 'certificates'),
    ],
  },
  maintenance: {
    permission: 'maintenance.asset.read',
    screens: [
      x('Assets', '1 · Setup', 'Equipment register.', '/maintenance'),
      p('Checklist templates', '1 · Setup', 'Inspection checklists.', 'ChecklistTemplatesPanel', 'checklists'),
      p('Schedules', '2 · Plan', 'Preventive maintenance schedules.', 'MaintenanceSchedulesPanel', 'schedules'),
      p('Requests', '3 · Execute', 'Maintenance requests and work.', 'MaintenanceRequestsPanel', 'requests'),
      p('Meter readings', '3 · Execute', 'Usage readings.', 'MeterReadingsPanel', 'meters'),
      p('Downtime metrics', '4 · Monitor', 'Downtime and MTBF.', 'DowntimeMetricsPanel', 'downtime'),
      p('Dashboard', '4 · Monitor', 'Maintenance overview.', 'MaintenanceDashboardPanel', 'dashboard'),
    ],
  },
  bi: {
    permission: 'bi.kpi-definition.read',
    screens: [
      x('KPI definitions', '1 · Define', 'Define KPIs.', '/bi'),
      p('KPI snapshots', '2 · Track', 'Snapshots over time.', 'KpiSnapshotsPanel', 'snapshots'),
    ],
  },
  ai: {
    permission: 'ai.recommendation.read',
    screens: [
      x('Recommendations', '1 · Insights', 'AI recommendations.', '/ai'),
      p('Forecasts', '1 · Insights', 'Demand and sales forecasts.', 'ForecastsPanel', 'forecasts'),
      p('KPI narrative', '1 · Insights', 'Written KPI reports.', 'KpiNarrativeReportPanel', 'narrative'),
      p('Copilot', '2 · Assistants', 'Ask FusionOS.', 'CopilotPanel', 'copilot'),
      p('AI search', '2 · Assistants', 'Search across data.', 'AiSearchPanel', 'search'),
      p('OCR jobs', '3 · Automation', 'Document extraction.', 'OcrJobsPanel', 'ocr'),
    ],
  },
  marketplace: {
    permission: 'marketplace.plugin-listing.read',
    screens: [
      x('Plugin listings', '1 · Browse', 'Available plugins.', '/marketplace'),
      p('Installed plugins', '2 · Manage', 'Plugins installed for your company.', 'PluginInstallationsPanel', 'installations'),
      x('Channel SKU mapping', '3 · Sales channels', 'Map marketplace SKUs to FusionOS products.', '/inventory/channel-mapping'),
      x('Marketplace listing upload', '3 · Sales channels', 'Shopify / Amazon / Flipkart / Meesho upload files.', '/inventory/channel-listings'),
      x('Marketplace orders', '3 · Sales channels', 'Import channel order reports as sales orders.', '/sales/channel-orders'),
    ],
  },
  integration_hub: {
    permission: 'integration_hub.connector.read',
    screens: [
      x('Connectors', '1 · Connect', 'Available connectors.', '/integration_hub'),
      p('Connector library', '1 · Connect', 'Connect Shopify, marketplaces, couriers, payments, GST and more: encrypted credentials, scheduled sync, webhooks and sync log.', 'ConnectorLibraryPanel', 'library'),
      p('Connections', '1 · Connect', 'Configured connections.', 'ConnectorConnectionsPanel', 'connections'),
      p('SAP import (LSMW)', '2 · Migrate', 'Import SAP materials, vendors, customers, plants, G/L accounts, opening stock and open POs / sales orders.', 'SapImportPanel', 'sap-import'),
      p('Data migration', '2 · Migrate', 'Quick CSV import from Tally, Zoho, Odoo and others.', 'MigrationJobsPanel', 'migration'),
    ],
  },
  core: {
    permission: 'core.company.read',
    screens: [
      x('Companies', '1 · Organisation', 'Companies and tenants.', '/core'),
      p('Branches', '1 · Organisation', 'Branches and plants.', 'BranchesPanel', 'branches'),
      p('Departments', '1 · Organisation', 'Departments.', 'DepartmentsPanel', 'departments'),
      x('Roles & permissions', '2 · Access', 'Roles and permission grants.', '/core/roles'),
      x('Feature flags', '3 · Configure', 'Turn features on or off.', '/core/feature-flags'),
      x('Settings', '3 · Configure', 'Company settings.', '/core/settings'),
      x('Audit log', '4 · Monitor', 'Who did what and when.', '/core/audit-log'),
      x('My profile', '4 · Monitor', 'Your account.', '/core/profile'),
    ],
  },
};

export function screenPath(module: string, s: Screen): string {
  return s.to ?? `/${module}/${s.slug}`;
}

export function findScreen(module: string, slug: string): { screen: Screen; index: number } | undefined {
  const list = WORKFLOWS[module]?.screens ?? [];
  const index = list.findIndex((s) => s.slug === slug);
  return index >= 0 ? { screen: list[index], index } : undefined;
}
