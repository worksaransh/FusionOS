import { isValidElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import writeXlsxFile from 'write-excel-file/browser';

export type ExportFormat = 'csv' | 'xlsx';
export type ExportCell = string | number | null | undefined;

/** File-name-safe base from a screen title, e.g. "Stock ledger" -> "Stock-ledger-2026-11-30". */
export function exportFileBase(title?: string): string {
  const fromPage = typeof document !== 'undefined' ? document.querySelector('main h1')?.textContent : undefined;
  const base = (title || fromPage || 'FusionOS-export').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${base || 'FusionOS-export'}-${new Date().toISOString().slice(0, 10)}`;
}

function toCsvField(v: ExportCell): string {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download a table as CSV (UTF-8 with BOM so Excel shows ₹ etc.) or a real .xlsx workbook. */
export async function downloadTable(fileBase: string, headers: string[], rows: ExportCell[][], format: ExportFormat): Promise<void> {
  if (format === 'csv') {
    const text = [headers, ...rows].map((r) => r.map(toCsvField).join(',')).join('\r\n');
    triggerDownload(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }), `${fileBase}.csv`);
    return;
  }
  const data = [
    headers.map((h) => ({ value: h, fontWeight: 'bold' as const })),
    ...rows.map((r) => r.map((v) => (v == null || v === '' ? null : typeof v === 'number' ? v : String(v)))),
  ];
  const widths = headers.map((h, i) => ({
    width: Math.min(60, Math.max(h.length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2),
  }));
  await writeXlsxFile(data, { sheet: 'Data', columns: widths, stickyRowsCount: 1 }).toFile(`${fileBase}.xlsx`);
}

/** Plain text of whatever a table cell renders (badges, links, formatted numbers…). */
export function nodeToText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeToText).join('');
  if (isValidElement(node)) {
    try {
      const html = renderToStaticMarkup(node);
      return decodeEntities(html.replace(/<(br|\/p|\/div|\/li)[^>]*>/gi, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    } catch {
      // Components that need router/query context can't render standalone; fall back to their children.
      return nodeToText((node.props as { children?: ReactNode }).children);
    }
  }
  return '';
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'");
}

/** Keep numbers as numbers in Excel when the cell is purely numeric. */
export function toExportCell(text: string): ExportCell {
  const t = text.trim();
  // Plain numbers, grouped numbers ("2,000", "1,23,456.50") and currency amounts ("₹ 450.00").
  // Codes with leading zeros (SKU "000123") stay text.
  const n = t.replace(/^(₹|Rs\.?|INR|\$|€|£)\s*/i, '');
  if (/^-?(\d{1,3}(,\d{2,3})+|\d+)(\.\d+)?$/.test(n) && !/^-?0\d/.test(n) && n.replace(/\D/g, '').length < 16) {
    return Number(n.replace(/,/g, ''));
  }
  return t;
}
