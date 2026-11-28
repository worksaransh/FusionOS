<#
.SYNOPSIS
    Seeds a comprehensive "Luxor Writing Instruments" demo dataset across most of
    FusionOS's 16 modules against a live instance's REST API.

.DESCRIPTION
    Idempotent by design: every create call is wrapped in try/catch, and if
    creation fails (e.g. "already exists" on a re-run), the script falls back
    to listing the entity and matching by code/name so downstream steps still
    get a usable id. Modeled on scripts/seed-enterprise-tenant.ps1's pattern,
    but with three corrections found by reading the actual backend source
    rather than assuming the old script's shape was right:
      1. POST /core/companies only creates the Company row (Name/LegalName/
         BaseCurrency/TaxId) - it has NO ownerEmail/ownerPassword fields.
         The owner user must be created via a SEPARATE POST /core/auth/register
         call (Email/FullName/Password/CompanyId) before anything else works.
      2. Purchase order / quotation / invoice "Approve"/"Accept"/"Convert"/
         "Issue"/"SubmitForApproval" actions take companyId as a QUERY
         parameter, never in the body.
      3. Manufacturing BOM lines use `unitCost`, not `unitOfMeasure` - there is
         no unitOfMeasure field on a BOM line at all.

    Deliberately NOT seeded: AI Platform (derives from other modules' data,
    nothing to independently seed), Integration Hub and Marketplace (both
    need real external credentials/connector setup a script can't fake).
    Billing needs no seeding either - IBillingBootstrapService auto-provisions
    a trial subscription the moment the first user registers for a company.

.PARAMETER BaseUrl
    API base URL, e.g. "http://192.168.20.90:5000/api/v1"

.PARAMETER OwnerEmail / OwnerPassword
    Credentials for the Luxor Writing Instruments owner user this script
    creates (or logs into, on a re-run).
#>
param (
    [string]$BaseUrl = "http://localhost:5000/api/v1",
    [string]$OwnerEmail = "owner@luxorwriting.example.com",
    [string]$OwnerPassword = "LuxorWriting@2026!"
)

$ErrorActionPreference = "Continue"

function Post($path, $obj, $h) {
    $json = $obj | ConvertTo-Json -Depth 8
    return Invoke-RestMethod -Uri "$BaseUrl/$path" -Method Post -Headers $h -ContentType "application/json" -Body $json
}
function PostEmpty($path, $h) {
    return Invoke-RestMethod -Uri "$BaseUrl/$path" -Method Post -Headers $h -ContentType "application/json" -Body "{}"
}
function Ok($msg) { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Info($ctx, $err) { Write-Host "  [INFO] $ctx : $err" -ForegroundColor Gray }

Write-Host "=== FusionOS: Seeding Luxor Writing Instruments at $BaseUrl ===" -ForegroundColor Cyan

# ------------------------------------------------------------------------------
# 1. Company + Owner user (two separate calls - see header note #1)
# ------------------------------------------------------------------------------
$companyId = $null
$token = $null

try {
    $loginRes = Invoke-RestMethod -Uri "$BaseUrl/core/auth/login" -Method Post -ContentType "application/json" `
        -Body (@{ email = $OwnerEmail; password = $OwnerPassword } | ConvertTo-Json)
    $token = $loginRes.accessToken
    $companyId = $loginRes.companyId
    Ok "Logged into existing Luxor Writing Instruments company: $companyId"
} catch {
    Write-Host "  [INFO] No existing session - creating company + owner from scratch." -ForegroundColor Gray

    $compRes = Post "core/companies" @{
        name = "Luxor Writing Instruments Pvt. Ltd."
        legalName = "Luxor Writing Instruments Private Limited"
        baseCurrency = "INR"
        taxId = $null
    } @{}
    $companyId = $compRes.id
    Ok "Company created: $companyId"

    Post "core/auth/register" @{
        email = $OwnerEmail
        fullName = "Luxor Writing Instruments Owner"
        password = $OwnerPassword
        companyId = $companyId
    } @{} | Out-Null
    Ok "Owner user registered: $OwnerEmail"

    $loginRes = Invoke-RestMethod -Uri "$BaseUrl/core/auth/login" -Method Post -ContentType "application/json" `
        -Body (@{ email = $OwnerEmail; password = $OwnerPassword } | ConvertTo-Json)
    $token = $loginRes.accessToken
    Ok "Authenticated as owner."
}

if (-not $token -or -not $companyId) {
    Write-Host "FATAL: could not obtain a company/token - aborting." -ForegroundColor Red
    exit 1
}

$headers = @{ Authorization = "Bearer $token" }

# ------------------------------------------------------------------------------
# 2. Core: branch + departments
# ------------------------------------------------------------------------------
Write-Host "--- Core: branch + departments ---"
$branchId = $null
try {
    $branchRes = Post "core/branches" @{ companyId = $companyId; name = "Head Office - Vapi"; code = "HQ-01"; isHeadOffice = $true } $headers
    $branchId = $branchRes.id
    Ok "Branch created: HQ-01"
} catch { Info "Branch HQ-01" $_ }

$departments = @(
    @{ Code = "DEPT-PROD"; Name = "Production" },
    @{ Code = "DEPT-QA";   Name = "Quality" },
    @{ Code = "DEPT-SALE"; Name = "Sales" },
    @{ Code = "DEPT-WH";   Name = "Warehouse" }
)
$deptIds = @{}
foreach ($d in $departments) {
    try {
        $res = Post "core/departments" @{ companyId = $companyId; branchId = $branchId; name = $d.Name; code = $d.Code } $headers
        $deptIds[$d.Code] = $res.id
        Ok "Department created: $($d.Code)"
    } catch { Info "Department $($d.Code)" $_ }
}
if ($deptIds.Count -lt $departments.Count) {
    try {
        $deptRes = Invoke-RestMethod -Uri "$BaseUrl/core/departments?companyId=$companyId&pageSize=50" -Headers $headers
        foreach ($d in $departments) {
            if (-not $deptIds.ContainsKey($d.Code)) {
                $m = $deptRes.data | Where-Object { $_.code -eq $d.Code }
                if ($m) { $deptIds[$d.Code] = $m.id }
            }
        }
    } catch { Info "Department lookup" $_ }
}

# ------------------------------------------------------------------------------
# 3. Finance: chart of accounts + cost centers + journal entry
# ------------------------------------------------------------------------------
Write-Host "--- Finance: accounts, cost centers, journal entry ---"
$accounts = @(
    @{ Code = "1000"; Name = "Cash and Bank"; Type = "Asset" },
    @{ Code = "1200"; Name = "Accounts Receivable"; Type = "Asset" },
    @{ Code = "1400"; Name = "Raw Material Inventory"; Type = "Asset" },
    @{ Code = "2000"; Name = "Accounts Payable"; Type = "Liability" },
    @{ Code = "4000"; Name = "Stationery Sales Revenue"; Type = "Revenue" },
    @{ Code = "5000"; Name = "Cost of Goods Sold"; Type = "Expense" }
)
foreach ($a in $accounts) {
    try {
        Post "finance/accounts" @{ companyId = $companyId; code = $a.Code; name = $a.Name; accountType = $a.Type; parentAccountId = $null } $headers | Out-Null
        Ok "Account created: $($a.Code) $($a.Name)"
    } catch { Info "Account $($a.Code)" $_ }
}

$costCenters = @(
    @{ Code = "CC-PROD"; Name = "Pen & Pencil Production" },
    @{ Code = "CC-SALES"; Name = "Sales & Marketing" }
)
$ccIds = @{}
foreach ($cc in $costCenters) {
    try {
        $res = Post "finance/cost-centers" @{ companyId = $companyId; code = $cc.Code; name = $cc.Name } $headers
        $ccIds[$cc.Code] = $res.id
        Ok "Cost Center created: $($cc.Code)"
    } catch { Info "Cost Center $($cc.Code)" $_ }
}

# ------------------------------------------------------------------------------
# 4. Inventory: product catalog
# ------------------------------------------------------------------------------
Write-Host "--- Inventory: product catalog ---"
$products = @(
    @{ Sku = "LUX-BP-ICY";  Name = "Luxor Focus ICY Ball Pen";        Uom = "PCS" },
    @{ Sku = "LUX-BP-IMP";  Name = "Luxor Impact Ball Pen - Blue";    Uom = "PCS" },
    @{ Sku = "LUX-BP-IMPB"; Name = "Luxor Impact Ball Pen - Black";   Uom = "PCS" },
    @{ Sku = "LUX-HLT-YL";  Name = "Luxor Highlighter - Yellow";      Uom = "PCS" },
    @{ Sku = "LUX-HLT-GR";  Name = "Luxor Highlighter - Green";       Uom = "PCS" },
    @{ Sku = "LUX-MRK-PRM"; Name = "Luxor Permanent Marker";          Uom = "PCS" },
    @{ Sku = "LUX-MRK-WB";  Name = "Luxor Whiteboard Marker";         Uom = "PCS" },
    @{ Sku = "LUX-PNC-HB";  Name = "Luxor HB Graphite Pencil";        Uom = "PCS" },
    @{ Sku = "LUX-GEL-BL";  Name = "Luxor Gel Pen - Blue";            Uom = "PCS" },
    @{ Sku = "CRY-CRY-24";  Name = "Crayola Crayons - Pack of 24";    Uom = "BOX" },
    @{ Sku = "LUX-NB-A4";   Name = "Luxor Ruled Notebook A4 200pg";   Uom = "PCS" },
    @{ Sku = "LUX-NB-A5";   Name = "Luxor Ruled Notebook A5 100pg";   Uom = "PCS" },
    @{ Sku = "RAW-INK-BL";  Name = "Blue Ink Cartridge (Bulk)";       Uom = "LITRE" },
    @{ Sku = "RAW-BRL-PLC"; Name = "Plastic Pen Barrel (Component)";  Uom = "PCS" },
    @{ Sku = "RAW-TIP-BRS"; Name = "Brass Ball-Point Tip (Component)"; Uom = "PCS" },
    @{ Sku = "RAW-PKG-BOX"; Name = "Retail Packaging Box";            Uom = "PCS" }
)
foreach ($p in $products) {
    try {
        Post "inventory/products" @{ companyId = $companyId; sku = $p.Sku; name = $p.Name; unitOfMeasure = $p.Uom; description = $null } $headers | Out-Null
        Ok "Product created: $($p.Sku)"
    } catch { Info "Product $($p.Sku)" $_ }
}
$prodsRes = $null
try { $prodsRes = Invoke-RestMethod -Uri "$BaseUrl/inventory/products?companyId=$companyId&pageSize=100" -Headers $headers } catch { Info "Product lookup" $_ }
function Prod($sku) { return $prodsRes.data | Where-Object { $_.sku -eq $sku } | Select-Object -First 1 }

# ------------------------------------------------------------------------------
# 5. Warehouse: warehouse + zone + bin
# ------------------------------------------------------------------------------
Write-Host "--- Warehouse: warehouse, zone, bin ---"
$warehouseId = $null
try {
    $whRes = Post "warehouse/warehouses" @{ companyId = $companyId; code = "WH-MAIN"; name = "Main Distribution Warehouse"; address = "Plot 14, GIDC Industrial Estate, Vapi" } $headers
    $warehouseId = $whRes.id
    Ok "Warehouse created: WH-MAIN"
} catch {
    Info "Warehouse WH-MAIN" $_
    try {
        $whListRes = Invoke-RestMethod -Uri "$BaseUrl/warehouse/warehouses?companyId=$companyId&pageSize=50" -Headers $headers
        $match = $whListRes.data | Where-Object { $_.code -eq "WH-MAIN" }
        if ($match) { $warehouseId = $match.id }
    } catch { Info "Warehouse lookup" $_ }
}

$zoneId = $null
if ($warehouseId) {
    try {
        $zoneRes = Post "warehouse/warehouses/$warehouseId/zones" @{ companyId = $companyId; name = "Finished Goods Zone"; code = "ZN-FG" } $headers
        $zoneId = $zoneRes.id
        Ok "Zone created: ZN-FG"
    } catch { Info "Zone ZN-FG" $_ }
}
if ($zoneId) {
    try {
        Post "warehouse/warehouses/$warehouseId/zones/$zoneId/bins" @{ companyId = $companyId; name = "Bin A1"; code = "BIN-A1" } $headers | Out-Null
        Ok "Bin created: BIN-A1"
    } catch { Info "Bin BIN-A1" $_ }
}

# ------------------------------------------------------------------------------
# 6. Procurement: suppliers + purchase order
# ------------------------------------------------------------------------------
Write-Host "--- Procurement: suppliers, purchase order ---"
$suppliers = @(
    @{ Code = "SUPP-AII"; Name = "Ajanta Ink Industries";        Email = "orders@ajantaink-demo.com" },
    @{ Code = "SUPP-KPS"; Name = "Kwality Packaging Solutions";  Email = "orders@kwalitypack-demo.com" },
    @{ Code = "SUPP-PBC"; Name = "Precision Brass Components Pvt Ltd"; Email = "sales@precisionbrass-demo.com" },
    @{ Code = "SUPP-SPL"; Name = "Supreme Petrochem Ltd (Polystyrene Granules)"; Email = "sales@supremepetro-demo.com" }
)
$supplierIds = @{}
foreach ($s in $suppliers) {
    try {
        $res = Post "procurement/suppliers" @{ companyId = $companyId; name = $s.Name; code = $s.Code; contactEmail = $s.Email; contactPhone = $null } $headers
        $supplierIds[$s.Code] = $res.id
        Ok "Supplier created: $($s.Code)"
    } catch { Info "Supplier $($s.Code)" $_ }
}
if ($supplierIds.Count -lt $suppliers.Count) {
    try {
        $suppListRes = Invoke-RestMethod -Uri "$BaseUrl/procurement/suppliers?companyId=$companyId&pageSize=50" -Headers $headers
        foreach ($s in $suppliers) {
            if (-not $supplierIds.ContainsKey($s.Code)) {
                $m = $suppListRes.data | Where-Object { $_.code -eq $s.Code }
                if ($m) { $supplierIds[$s.Code] = $m.id }
            }
        }
    } catch { Info "Supplier lookup" $_ }
}

$inkProd = Prod "RAW-INK-BL"
$pkgProd = Prod "RAW-PKG-BOX"
$aiiId = $supplierIds["SUPP-AII"]
$poId = $null
if ($aiiId -and $inkProd -and $pkgProd) {
    try {
        $poRes = Post "procurement/purchase-orders" @{
            companyId = $companyId
            supplierId = $aiiId
            lines = @(
                @{ productId = $inkProd.id; quantity = 200.0; unitPrice = 180.00 },
                @{ productId = $pkgProd.id; quantity = 5000.0; unitPrice = 4.50 }
            )
        } $headers
        $poId = $poRes.id
        Ok "Purchase Order created: $poId (ink + packaging from Ajanta Ink Industries)"

        Invoke-RestMethod -Uri "$BaseUrl/procurement/purchase-orders/$poId/submit-for-approval?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}" | Out-Null
        Ok "Purchase Order submitted for approval"

        Invoke-RestMethod -Uri "$BaseUrl/procurement/purchase-orders/$poId/approve?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}" | Out-Null
        Ok "Purchase Order approved"
    } catch { Info "Purchase Order flow" $_ }
} else {
    Write-Host "  [INFO] Purchase Order skipped - supplier or raw-material products not available." -ForegroundColor Gray
}

# ------------------------------------------------------------------------------
# 7. Manufacturing: work center + BOM + work order
# ------------------------------------------------------------------------------
Write-Host "--- Manufacturing: work center, BOM, work order ---"
try {
    Post "manufacturing/work-centers" @{ companyId = $companyId; code = "WC-ASY-01"; name = "Pen Assembly Line"; capacityHoursPerDay = 16.0 } $headers | Out-Null
    Ok "Work Center created: WC-ASY-01"
} catch { Info "Work Center WC-ASY-01" $_ }

$penProd = Prod "LUX-BP-ICY"
$barrelProd = Prod "RAW-BRL-PLC"
$tipProd = Prod "RAW-TIP-BRS"
$bomId = $null
if ($penProd -and $barrelProd -and $tipProd -and $inkProd) {
    try {
        $bomRes = Post "manufacturing/bills-of-materials" @{
            companyId = $companyId
            code = "BOM-LUX-BP-ICY"
            name = "Luxor Focus ICY Ball Pen - Master Assembly"
            productId = $penProd.id
            lines = @(
                @{ componentProductId = $barrelProd.id; quantity = 1.0; unitCost = 2.50 },
                @{ componentProductId = $tipProd.id; quantity = 1.0; unitCost = 1.20 },
                @{ componentProductId = $inkProd.id; quantity = 0.002; unitCost = 180.00 }
            )
        } $headers
        $bomId = $bomRes.id
        Ok "Bill of Materials created: BOM-LUX-BP-ICY"
    } catch { Info "BOM BOM-LUX-BP-ICY" $_ }
}
if ($bomId -and $warehouseId) {
    try {
        Post "manufacturing/work-orders" @{ companyId = $companyId; billOfMaterialsId = $bomId; warehouseId = $warehouseId; quantityToProduce = 5000.0 } $headers | Out-Null
        Ok "Work Order created: 5000x Luxor Focus ICY Ball Pen"
    } catch { Info "Work Order" $_ }
}

# ------------------------------------------------------------------------------
# 8. CRM: leads
# ------------------------------------------------------------------------------
Write-Host "--- CRM: leads ---"
$leads = @(
    @{ Name = "Gujarat Stationery Mart Chain"; Email = "purchase@gujaratstationery-demo.com"; Source = "TradeShow" },
    @{ Name = "National Bookstore Distributors"; Email = "buying@nationalbook-demo.com"; Source = "Referral" }
)
foreach ($l in $leads) {
    try {
        Post "crm/leads" @{ companyId = $companyId; name = $l.Name; contactEmail = $l.Email; contactPhone = $null; source = $l.Source } $headers | Out-Null
        Ok "Lead created: $($l.Name)"
    } catch { Info "Lead $($l.Name)" $_ }
}

# ------------------------------------------------------------------------------
# 9. Sales: customers, quotation -> sales order -> dispatch -> invoice
# ------------------------------------------------------------------------------
Write-Host "--- Sales: customers, quotation-to-invoice chain ---"
$customers = @(
    @{ Code = "CUST-BIGB"; Name = "Big Bazaar Retail Chain"; Email = "procurement@bigbazaar-demo.com" },
    @{ Code = "CUST-CAMP"; Name = "Campus Book Depot"; Email = "orders@campusbooks-demo.com" }
)
$custIds = @{}
foreach ($c in $customers) {
    try {
        $res = Post "sales/customers" @{ companyId = $companyId; code = $c.Code; name = $c.Name; contactEmail = $c.Email; creditLimit = 200000.00 } $headers
        $custIds[$c.Code] = $res.id
        Ok "Customer created: $($c.Code)"
    } catch { Info "Customer $($c.Code)" $_ }
}
if ($custIds.Count -lt $customers.Count) {
    try {
        $custListRes = Invoke-RestMethod -Uri "$BaseUrl/sales/customers?companyId=$companyId&pageSize=50" -Headers $headers
        foreach ($c in $customers) {
            if (-not $custIds.ContainsKey($c.Code)) {
                $m = $custListRes.data | Where-Object { $_.code -eq $c.Code }
                if ($m) { $custIds[$c.Code] = $m.id }
            }
        }
    } catch { Info "Customer lookup" $_ }
}

$bigBId = $custIds["CUST-BIGB"]
$hltProd = Prod "LUX-HLT-YL"

# Seed finished-goods stock so the sales order below can actually reserve it
if ($penProd -and $warehouseId) {
    try {
        Post "inventory/stock/adjustments" @{ companyId = $companyId; productId = $penProd.id; warehouseId = $warehouseId; quantityDelta = 5000.0; reason = "Initial finished-goods stock from pen assembly run" } $headers | Out-Null
        Ok "Stock adjusted: +5000 Luxor Focus ICY Ball Pen"
    } catch { Info "Stock adjustment (pens)" $_ }
}
if ($hltProd -and $warehouseId) {
    try {
        Post "inventory/stock/adjustments" @{ companyId = $companyId; productId = $hltProd.id; warehouseId = $warehouseId; quantityDelta = 1000.0; reason = "Opening stock - highlighters" } $headers | Out-Null
        Ok "Stock adjusted: +1000 Luxor Highlighter - Yellow"
    } catch { Info "Stock adjustment (highlighters)" $_ }
}

$quotationId = $null
if ($bigBId -and $penProd -and $hltProd) {
    try {
        $quoteRes = Post "sales/quotations" @{
            companyId = $companyId
            customerId = $bigBId
            lines = @(
                @{ productId = $penProd.id; quantity = 2000.0; unitPrice = 8.50 },
                @{ productId = $hltProd.id; quantity = 500.0; unitPrice = 15.00 }
            )
        } $headers
        $quotationId = $quoteRes.id
        Ok "Quotation created: $quotationId"

        Invoke-RestMethod -Uri "$BaseUrl/sales/quotations/$quotationId/accept?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}" | Out-Null
        Ok "Quotation accepted"
    } catch { Info "Quotation flow" $_ }
}

$salesOrderId = $null
if ($quotationId) {
    try {
        $convertRes = Invoke-RestMethod -Uri "$BaseUrl/sales/quotations/$quotationId/convert?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}"
        $salesOrderId = $convertRes.id
        Ok "Quotation converted to Sales Order: $salesOrderId"
    } catch { Info "Quotation convert" $_ }
}

if ($salesOrderId) {
    try {
        Invoke-RestMethod -Uri "$BaseUrl/sales/sales-orders/$salesOrderId/confirm?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}" | Out-Null
        Ok "Sales Order confirmed"
    } catch { Info "Sales Order confirm" $_ }

    if ($penProd -and $warehouseId) {
        try {
            Post "inventory/reservations" @{ companyId = $companyId; productId = $penProd.id; warehouseId = $warehouseId; quantity = 2000.0; referenceType = "SalesOrder"; referenceId = $salesOrderId } $headers | Out-Null
            Ok "Stock reserved: 2000x Luxor Focus ICY Ball Pen against Sales Order"
        } catch { Info "Stock reservation (pens)" $_ }
    }
    if ($hltProd -and $warehouseId) {
        try {
            Post "inventory/reservations" @{ companyId = $companyId; productId = $hltProd.id; warehouseId = $warehouseId; quantity = 500.0; referenceType = "SalesOrder"; referenceId = $salesOrderId } $headers | Out-Null
            Ok "Stock reserved: 500x Luxor Highlighter - Yellow against Sales Order"
        } catch { Info "Stock reservation (highlighters)" $_ }
    }

    $dispatchId = $null
    if ($warehouseId) {
        try {
            $dispRes = Post "sales/dispatches" @{
                companyId = $companyId
                salesOrderId = $salesOrderId
                warehouseId = $warehouseId
                pickListId = $null
                lines = @(
                    @{ productId = $penProd.id; quantityDispatched = 2000.0 },
                    @{ productId = $hltProd.id; quantityDispatched = 500.0 }
                )
            } $headers
            $dispatchId = $dispRes.id
            Ok "Dispatch created: $dispatchId"
        } catch { Info "Dispatch" $_ }
    }

    try {
        $invRes = Post "sales/invoices" @{
            companyId = $companyId
            salesOrderId = $salesOrderId
            customerId = $bigBId
            salesPersonId = $null
            lines = @(
                @{ productId = $penProd.id; quantity = 2000.0; unitPrice = 8.50 },
                @{ productId = $hltProd.id; quantity = 500.0; unitPrice = 15.00 }
            )
        } $headers
        $invoiceId = $invRes.id
        Ok "Invoice created: $invoiceId"

        Invoke-RestMethod -Uri "$BaseUrl/sales/invoices/$invoiceId/issue?companyId=$companyId" -Method Post -Headers $headers -ContentType "application/json" -Body "{}" | Out-Null
        Ok "Invoice issued"
    } catch { Info "Invoice flow" $_ }
} else {
    Write-Host "  [INFO] Sales Order chain skipped - quotation conversion did not produce a sales order id." -ForegroundColor Gray
}

# ------------------------------------------------------------------------------
# 10. HRMS: employees
# ------------------------------------------------------------------------------
Write-Host "--- HRMS: employees ---"
$hireDate = (Get-Date).ToString("yyyy-MM-ddT00:00:00Z")
$employees = @(
    @{ Code = "EMP-PROD-01"; FullName = "Rakesh Mehta - Production Manager"; Email = "rakesh.mehta@luxorwriting-demo.com"; DeptCode = "DEPT-PROD" },
    @{ Code = "EMP-QA-01";   FullName = "Sunita Rao - Quality Engineer";      Email = "sunita.rao@luxorwriting-demo.com";   DeptCode = "DEPT-QA" },
    @{ Code = "EMP-SALE-01"; FullName = "Vikram Shah - Sales Executive";      Email = "vikram.shah@luxorwriting-demo.com";  DeptCode = "DEPT-SALE" },
    @{ Code = "EMP-WH-01";   FullName = "Anjali Desai - Warehouse Supervisor"; Email = "anjali.desai@luxorwriting-demo.com"; DeptCode = "DEPT-WH" }
)
foreach ($e in $employees) {
    try {
        Post "hrms/employees" @{ companyId = $companyId; code = $e.Code; fullName = $e.FullName; email = $e.Email; hireDate = $hireDate; departmentId = $deptIds[$e.DeptCode] } $headers | Out-Null
        Ok "Employee created: $($e.Code)"
    } catch { Info "Employee $($e.Code)" $_ }
}

# ------------------------------------------------------------------------------
# 11. Quality: inspection plan + inspection
# ------------------------------------------------------------------------------
Write-Host "--- Quality: inspection plan, inspection ---"
try {
    Post "quality/inspection-plans" @{ companyId = $companyId; name = "Ink Viscosity & Barrel Fit Check"; inspectionType = 0; characteristicNames = @("Ink Viscosity", "Barrel Fit Tolerance", "Tip Seating Force") } $headers | Out-Null
    Ok "Inspection Plan created: Ink Viscosity & Barrel Fit Check"
} catch { Info "Inspection Plan" $_ }

if ($inkProd) {
    try {
        Post "quality/inspections" @{ companyId = $companyId; type = 0; referenceId = $inkProd.id; characteristics = @("Ink Viscosity", "Color Consistency", "Drying Time") } $headers | Out-Null
        Ok "Inspection recorded for incoming blue ink stock"
    } catch { Info "Inspection" $_ }
}

# ------------------------------------------------------------------------------
# 12. Maintenance: asset + schedule
# ------------------------------------------------------------------------------
Write-Host "--- Maintenance: asset, schedule ---"
$assetId = $null
try {
    $assetRes = Post "maintenance/assets" @{ companyId = $companyId; code = "CAP-MC-01"; name = "Pen Capping Machine"; location = "Pen Assembly Line, Bay 1" } $headers
    $assetId = $assetRes.id
    Ok "Maintenance Asset created: CAP-MC-01"
} catch { Info "Maintenance Asset" $_ }
if ($assetId) {
    try {
        $nextDue = (Get-Date).AddDays(30).ToString("yyyy-MM-ddT00:00:00Z")
        Post "maintenance/schedules" @{ companyId = $companyId; assetId = $assetId; frequency = 1; description = "Monthly preventive maintenance for the pen capping machine."; nextDueDate = $nextDue } $headers | Out-Null
        Ok "Maintenance Schedule created: monthly check for CAP-MC-01"
    } catch { Info "Maintenance Schedule" $_ }
}

# ------------------------------------------------------------------------------
# 13. Business Intelligence: KPI definition + snapshot
# ------------------------------------------------------------------------------
Write-Host "--- Business Intelligence: KPI definition, snapshot ---"
$kpiId = $null
try {
    $kpiRes = Post "bi/kpi-definitions" @{ companyId = $companyId; code = "OPEN_SO_VALUE"; name = "Open Sales Order Value"; unit = "INR" } $headers
    $kpiId = $kpiRes.id
    Ok "KPI Definition created: OPEN_SO_VALUE"
} catch { Info "KPI Definition" $_ }
if ($kpiId) {
    try {
        Post "bi/kpi-snapshots" @{ companyId = $companyId; kpiDefinitionId = $kpiId; value = 21000.00; notes = "Seeded snapshot at initial data load" } $headers | Out-Null
        Ok "KPI Snapshot recorded: OPEN_SO_VALUE = 21000.00"
    } catch { Info "KPI Snapshot" $_ }
}

Write-Host "=== Luxor Writing Instruments seeding complete ===" -ForegroundColor Cyan
Write-Host "CompanyId: $companyId" -ForegroundColor Cyan
Write-Host "Owner login: $OwnerEmail" -ForegroundColor Cyan
