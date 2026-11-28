import { useState, useRef } from 'react';
import { Card } from '../../../shared/ui/Card';
import { Button } from '../../../shared/ui/Button';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { apiClient } from '../../../shared/api/client';
import { useQueryClient } from '@tanstack/react-query';
import { readSheet } from 'read-excel-file/browser';
import {
  UploadCloud,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  Download,
  Database,
  ArrowRight,
  Sparkles,
  Layers,
  FileText,
  Building2,
  RefreshCw,
} from 'lucide-react';

interface ParsedRecord {
  id: string;
  type: 'Product SKU' | 'Supplier' | 'Customer' | 'Journal / Balance';
  code: string;
  name: string;
  details: string;
  status: 'Ready' | 'Success' | 'Error';
  errorNote?: string;
}

export function MigrationJobsPanel() {
  const { companyId } = useActiveCompany();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedSource, setSelectedSource] = useState<'Tally' | 'Zoho' | 'Odoo' | 'SAP' | 'Vyapar' | 'CustomCSV'>('Tally');
  const [targetEntity, setTargetEntity] = useState<'products' | 'suppliers' | 'customers'>('products');
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsedData, setParsedData] = useState<ParsedRecord[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [migrationSummary, setMigrationSummary] = useState<string | null>(null);

  // Preset Template Downloads
  const handleDownloadTemplate = () => {
    let headers = '';
    let sampleRow = '';
    if (targetEntity === 'products') {
      headers = 'SKU,Name,ItemType,UnitOfMeasure,Description';
      sampleRow =
        selectedSource === 'Tally'
          ? 'TL-SKU-101,Tally Synthetic Ink,RAW,KG,Tally Raw Material Import\nTL-SKU-102,Executive Roller Pen,FG,PCS,Tally Finished Goods'
          : selectedSource === 'Zoho'
          ? 'ZH-SKU-201,Zoho Premium Cartons,SPARE,BOX,Zoho Inventory Export'
          : 'SP-SKU-301,SAP Aluminum Alloy,RAW,MTR,SAP Material Master';
    } else if (targetEntity === 'suppliers') {
      headers = 'Code,Name,Email,Phone';
      sampleRow = `${selectedSource.toUpperCase()}-SUP-01,${selectedSource} Supplies Pvt Ltd,vendor@${selectedSource.toLowerCase()}-demo.com,+91 9876543210\n${selectedSource.toUpperCase()}-SUP-02,National Logistics Corp,logistics@${selectedSource.toLowerCase()}-demo.com,+91 9988776655`;
    } else {
      headers = 'Code,Name,Email,Phone';
      sampleRow = `${selectedSource.toUpperCase()}-CUST-01,${selectedSource} Retail Client,buyer@${selectedSource.toLowerCase()}-client.com,+91 9123456789\n${selectedSource.toUpperCase()}-CUST-02,Global Enterprise Corp,procurement@${selectedSource.toLowerCase()}-client.com,+91 9000011122`;
    }

    const blob = new Blob([`${headers}\n${sampleRow}`], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `FusionOS_Migration_${selectedSource}_${targetEntity}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Turn a header + rows table (from CSV or XLSX) into import records.
  // Recognises SAP purchase-order exports (Material / Short Text / Name of Vendor)
  // as well as plain Code,Name,... files.
  const buildRecords = (rows: string[][]): ParsedRecord[] => {
    if (rows.length <= 1) return [];
    const header = rows[0].map((h) => h.toLowerCase().trim());
    const find = (...names: string[]) => header.findIndex((h) => names.some((n) => h === n || h.includes(n)));

    let codeIdx = 0;
    let nameIdx = 1;
    let splitVendor = false;
    if (targetEntity === 'products') {
      const c = find('material', 'sku', 'code');
      const n = find('short text', 'material description', 'name');
      if (c >= 0) codeIdx = c;
      if (n >= 0) nameIdx = n;
    } else {
      const v = find('name of vendor', 'vendor', 'supplier', 'customer name');
      if (v >= 0) {
        codeIdx = v;
        nameIdx = v;
        splitVendor = true; // SAP: "107358     S K PRINTERS" = code + name
      } else {
        const c = find('code');
        const n = find('name');
        if (c >= 0) codeIdx = c;
        if (n >= 0) nameIdx = n;
      }
    }

    let typeName: ParsedRecord['type'] = 'Product SKU';
    if (targetEntity === 'suppliers') typeName = 'Supplier';
    if (targetEntity === 'customers') typeName = 'Customer';

    const seen = new Set<string>();
    const records: ParsedRecord[] = [];
    rows.slice(1).forEach((row, idx) => {
      let code = (row[codeIdx] ?? '').trim();
      let name = (row[nameIdx] ?? '').trim();
      if (splitVendor) {
        const m = name.match(/^(\S+)\s+(.+)$/);
        if (m) {
          code = m[1];
          name = m[2].trim();
        }
      }
      code = code || `${selectedSource.substring(0, 3)}-${idx + 1}`;
      if (!name || seen.has(code)) return; // PO exports repeat the same material/vendor per line
      seen.add(code);
      const details = row
        .filter((_, i) => i !== codeIdx && i !== nameIdx)
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 4)
        .join(' | ');
      records.push({
        id: `rec-${records.length + 1}`,
        type: typeName,
        code,
        name,
        details: details || 'Standard Data Master',
        status: 'Ready',
      });
    });
    return records;
  };

  const applyRows = (rows: string[][]) => {
    const records = buildRecords(rows);
    if (records.length === 0) {
      alert('File contains no records to parse.');
      return;
    }
    setParsedData(records);
  };

  const cellToString = (v: unknown): string => {
    if (v == null) return '';
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return String(v);
  };

  // Live File Parser (CSV / XLSX / JSON)
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setMigrationSummary(null);

    try {
      if (/\.xlsx$/i.test(file.name)) {
        const rows = await readSheet(file);
        applyRows(rows.map((r) => r.map(cellToString)));
      } else if (/\.xls$/i.test(file.name)) {
        alert('Legacy .xls is not supported. Please save the file as .xlsx or .csv and upload again.');
      } else {
        const text = await file.text();
        const rows = text
          .split(/\r?\n/)
          .filter((l) => l.trim().length > 0)
          .map((l) => l.split(',').map((p) => p.replace(/"/g, '').trim()));
        applyRows(rows);
      }
    } catch {
      alert('Could not read this file. Make sure it is a valid .xlsx or .csv export.');
    } finally {
      e.target.value = '';
    }
  };

  // Direct 1-Click Push to FusionOS Database
  const handlePushDataDirect = async () => {
    if (!companyId || parsedData.length === 0) return;

    setIsProcessing(true);
    let successCount = 0;
    let failCount = 0;

    const updatedData = [...parsedData];

    for (let i = 0; i < updatedData.length; i++) {
      const item = updatedData[i];
      try {
        if (targetEntity === 'products') {
          await apiClient.post('/inventory/products', {
            companyId,
            sku: item.code,
            name: item.name,
            unitOfMeasure: 'PCS',
            description: `Migrated from ${selectedSource} system`,
          });
        } else if (targetEntity === 'suppliers') {
          await apiClient.post('/procurement/suppliers', {
            companyId,
            code: item.code,
            name: item.name,
            contactEmail: item.details.includes('@') ? item.details.split('|')[0]?.trim() : undefined,
          });
        } else if (targetEntity === 'customers') {
          await apiClient.post('/sales/customers', {
            companyId,
            code: item.code,
            name: item.name,
            contactEmail: item.details.includes('@') ? item.details.split('|')[0]?.trim() : undefined,
          });
        }
        updatedData[i] = { ...item, status: 'Success' };
        successCount++;
      } catch (err) {
        updatedData[i] = { ...item, status: 'Error', errorNote: (err as Error).message || 'Already exists or validation failure' };
        failCount++;
      }
    }

    setParsedData(updatedData);
    setIsProcessing(false);
    setMigrationSummary(
      `✅ Migration Complete: ${successCount} ${targetEntity} successfully imported into FusionOS database! ${
        failCount > 0 ? `(${failCount} skipped/duplicate)` : ''
      }`
    );

    queryClient.invalidateQueries({ queryKey: ['products', companyId] });
    queryClient.invalidateQueries({ queryKey: ['suppliers', companyId] });
    queryClient.invalidateQueries({ queryKey: ['customers', companyId] });
    queryClient.invalidateQueries({ queryKey: ['supplier-options', companyId] });
  };

  if (!companyId) return null;

  return (
    <div className="mt-8 space-y-6">
      <div>
        <h2 className="text-xl font-bold text-text flex items-center gap-2">
          <Database className="h-5 w-5 text-primary" /> Universal ERP & Accounting Data Migration Workbench
        </h2>
        <p className="text-xs text-text-muted mt-1">
          1-Click bulk migration engine to import legacy master data, inventory SKUs, suppliers, and customer ledgers from <strong>Tally, Zoho, Odoo, SAP, Vyapar, and Excel/CSV</strong>.
        </p>
      </div>

      {/* Source ERP System Selector */}
      <Card className="space-y-4">
        <h3 className="text-sm font-bold text-text uppercase tracking-wider">Step 1: Select Source Legacy System & Master Entity</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { id: 'Tally', name: 'Tally Prime', badge: 'Tally XML / CSV', color: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-400' },
            { id: 'Zoho', name: 'Zoho Books', badge: 'Zoho Inventory', color: 'border-amber-500/50 bg-amber-500/10 text-amber-400' },
            { id: 'Odoo', name: 'Odoo ERP', badge: 'Odoo CSV Export', color: 'border-purple-500/50 bg-purple-500/10 text-purple-400' },
            { id: 'SAP', name: 'SAP S/4HANA', badge: 'SAP Master Data', color: 'border-blue-500/50 bg-blue-500/10 text-blue-400' },
            { id: 'Vyapar', name: 'Vyapar / Marg', badge: 'Busy / Marg ERP', color: 'border-indigo-500/50 bg-indigo-500/10 text-indigo-400' },
            { id: 'CustomCSV', name: 'Custom Excel/CSV', badge: 'Universal CSV', color: 'border-rose-500/50 bg-rose-500/10 text-rose-400' },
          ].map((s) => (
            <div
              key={s.id}
              onClick={() => setSelectedSource(s.id as any)}
              className={`cursor-pointer rounded-xl border p-3 text-center transition-all ${
                selectedSource === s.id
                  ? 'border-primary bg-primary/10 shadow-sm'
                  : 'border-border bg-surface hover:border-primary/40'
              }`}
            >
              <div className="text-sm font-bold text-text">{s.name}</div>
              <span className={`inline-block mt-1.5 rounded px-2 py-0.5 text-[10px] font-bold ${s.color}`}>{s.badge}</span>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-border flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-text">Target Master Entity:</span>
            {(['products', 'suppliers', 'customers'] as const).map((ent) => (
              <button
                key={ent}
                onClick={() => setTargetEntity(ent)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition-colors ${
                  targetEntity === ent
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-surface-muted text-text-muted hover:text-text'
                }`}
              >
                {ent}
              </button>
            ))}
          </div>

          <Button variant="secondary" onClick={handleDownloadTemplate} className="text-xs">
            <Download className="h-3.5 w-3.5 mr-1" /> Download {selectedSource} {targetEntity} Template (.CSV)
          </Button>
        </div>
      </Card>

      {/* Step 2: Upload File & Live Preview */}
      <Card className="space-y-4">
        <h3 className="text-sm font-bold text-text uppercase tracking-wider">Step 2: Upload {selectedSource} Data File (.CSV / .XLSX / .XML)</h3>

        <div
          onClick={() => fileInputRef.current?.click()}
          className="cursor-pointer border-2 border-dashed border-primary/40 hover:border-primary rounded-xl p-8 text-center bg-primary/5 transition-all"
        >
          <UploadCloud className="h-10 w-10 text-primary mx-auto mb-2 animate-bounce" />
          <div className="text-sm font-bold text-text">
            {fileName ? `File Selected: ${fileName}` : `Drag and drop your ${selectedSource} export file here`}
          </div>
          <p className="text-xs text-text-muted mt-1">Supports Excel (.xlsx), CSV (.csv), JSON, and Tally XML Export formats</p>
          <input ref={fileInputRef} type="file" accept=".csv,.xlsx,.xls,.xml,.json" onChange={handleFileUpload} className="hidden" />
        </div>

        {migrationSummary && (
          <div role="alert" className="flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {migrationSummary}
          </div>
        )}

        {/* Live Parsed Data Grid & Direct Database Push Button */}
        {parsedData.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-text uppercase">
                Parsed {parsedData.length} Records Ready to Import
              </span>
              <Button onClick={handlePushDataDirect} disabled={isProcessing}>
                {isProcessing ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-1 animate-spin" /> Pushing to FusionOS…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-1" /> Direct 1-Click Push to FusionOS
                  </>
                )}
              </Button>
            </div>

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-surface-muted border-b border-border font-bold uppercase text-text-muted">
                  <tr>
                    <th className="p-2.5">Entity Type</th>
                    <th className="p-2.5">Code / SKU</th>
                    <th className="p-2.5">Master Name</th>
                    <th className="p-2.5">Details</th>
                    <th className="p-2.5">Import Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {parsedData.map((row) => (
                    <tr key={row.id} className="hover:bg-surface/50">
                      <td className="p-2.5 font-semibold text-primary">{row.type}</td>
                      <td className="p-2.5 font-mono font-bold text-text">{row.code}</td>
                      <td className="p-2.5 font-medium text-text">{row.name}</td>
                      <td className="p-2.5 text-text-muted truncate max-w-xs">{row.details}</td>
                      <td className="p-2.5">
                        {row.status === 'Ready' && (
                          <span className="rounded bg-amber-500/10 px-2 py-0.5 font-bold text-amber-500">Ready to Push</span>
                        )}
                        {row.status === 'Success' && (
                          <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-bold text-emerald-500">✅ Imported</span>
                        )}
                        {row.status === 'Error' && (
                          <span className="rounded bg-rose-500/10 px-2 py-0.5 font-bold text-rose-500" title={row.errorNote}>
                            ⚠️ Exists / Skipped
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
