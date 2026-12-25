import React, { useState, useMemo, type ReactNode } from 'react';
import { ArrowUpDown, ArrowUp, ArrowDown, Eye, Search, ChevronLeft, ChevronRight, AlertCircle } from 'lucide-react';
import { EmptyState } from './EmptyState';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { TableSkeleton } from './Skeleton';
import { Button } from './Button';
import { ExportMenu } from '../export/ExportMenu';
import { downloadTable, exportFileBase, nodeToText, toExportCell, type ExportFormat } from '../export/exportTable';

export interface DataTableColumn<T> {
  header: string;
  accessorKey?: keyof T;
  render: (row: T) => ReactNode;
  sortable?: boolean;
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[] | undefined;
  isLoading: boolean;
  isError?: boolean;
  errorMessage?: string;
  emptyMessage: string;
  rowKey: (row: T) => string;
  enableSearch?: boolean;
  enableExport?: boolean;
  enablePagination?: boolean;
  pageSizeDefault?: number;
  bulkActions?: (selectedRows: T[]) => ReactNode;
  /** Export file name; defaults to the screen title. */
  exportTitle?: string;
}

export function DataTable<T>({
  columns,
  rows = [],
  isLoading,
  isError,
  errorMessage = 'Could not load data.',
  emptyMessage,
  rowKey,
  enableSearch = true,
  enableExport = true,
  enablePagination = true,
  pageSizeDefault = 10,
  bulkActions,
  exportTitle,
}: DataTableProps<T>) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(pageSizeDefault);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());
  const [showColMenu, setShowColMenu] = useState(false);
  // Phones get a card list instead of a sideways-scrolling table.
  const isPhone = useMediaQuery('(max-width: 639px)');

  // Filtered rows
  const filteredRows = useMemo(() => {
    if (!rows) return [];
    if (!searchTerm.trim()) return rows;
    const term = searchTerm.toLowerCase();
    return rows.filter((row) =>
      Object.values(row as Record<string, any>).some((val) =>
        val !== null && val !== undefined && String(val).toLowerCase().includes(term)
      )
    );
  }, [rows, searchTerm]);

  // Sorted rows
  const sortedRows = useMemo(() => {
    if (!sortCol) return filteredRows;
    const colObj = columns.find((c) => c.header === sortCol);
    if (!colObj || !colObj.accessorKey) return filteredRows;

    return [...filteredRows].sort((a, b) => {
      const valA = (a as any)[colObj.accessorKey!];
      const valB = (b as any)[colObj.accessorKey!];
      if (valA === valB) return 0;
      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;
      const res = valA < valB ? -1 : 1;
      return sortDir === 'asc' ? res : -res;
    });
  }, [filteredRows, sortCol, sortDir, columns]);

  // Paginated rows
  const paginatedRows = useMemo(() => {
    if (!enablePagination) return sortedRows;
    const start = (currentPage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, enablePagination, currentPage, pageSize]);

  const totalPages = Math.ceil(sortedRows.length / pageSize) || 1;

  const handleSort = (colHeader: string) => {
    if (sortCol === colHeader) {
      if (sortDir === 'asc') setSortDir('desc');
      else {
        setSortCol(null);
        setSortDir('asc');
      }
    } else {
      setSortCol(colHeader);
      setSortDir('asc');
    }
  };

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedKeys(new Set(paginatedRows.map(rowKey)));
    } else {
      setSelectedKeys(new Set());
    }
  };

  const handleSelectRow = (key: string) => {
    const next = new Set(selectedKeys);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelectedKeys(next);
  };

  const toggleCol = (header: string) => {
    const next = new Set(hiddenCols);
    if (next.has(header)) next.delete(header);
    else next.add(header);
    setHiddenCols(next);
  };

  // Exports every filtered/sorted row (not just the current page) using what
  // each cell actually shows: the raw accessorKey value when there is one,
  // otherwise the text of the cell's rendered output. Action columns (empty
  // header or "Actions") are left out.
  const exportRows = async (format: ExportFormat) => {
    if (!sortedRows.length) return;
    const cols = columns.filter((c) => !hiddenCols.has(c.header) && c.header.trim() !== '' && !/^actions?$/i.test(c.header.trim()));
    const data = sortedRows.map((row) =>
      cols.map((c) => {
        if (c.accessorKey) {
          const raw = (row as Record<string, unknown>)[c.accessorKey as string];
          if (typeof raw === 'number') return raw;
          if (raw != null && typeof raw !== 'object') return String(raw);
        }
        return toExportCell(nodeToText(c.render(row)));
      }),
    );
    await downloadTable(exportFileBase(exportTitle), cols.map((c) => c.header), data, format);
  };

  const visibleColumns = columns.filter((c) => !hiddenCols.has(c.header));
  const selectedRowsList = sortedRows.filter((r) => selectedKeys.has(rowKey(r)));

  return (
    <div className="space-y-3">
      {/* Table Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {enableSearch && (
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              type="text"
              aria-label="Search table"
              placeholder="Search table…"
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="h-9 w-full rounded-control border border-border bg-surface pl-9 pr-3 text-sm focus:border-primary"
            />
          </div>
        )}

        <div className="flex items-center gap-2 ml-auto">
          {/* Column Visibility Menu */}
          <div className="relative">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              aria-expanded={showColMenu}
              onClick={() => setShowColMenu(!showColMenu)}
            >
              <Eye size={14} /> Columns
            </Button>
            {showColMenu && (
              <div className="absolute right-0 top-full z-20 mt-1 w-56 animate-fade-in rounded-card border border-border bg-surface-elevated p-2 shadow-overlay">
                <p className="px-2 py-1 text-xs font-semibold uppercase text-text-muted">Toggle Columns</p>
                <div className="mt-1 space-y-1">
                  {columns.map((col) => (
                    <label key={col.header} className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-surface-muted">
                      <input
                        type="checkbox"
                        checked={!hiddenCols.has(col.header)}
                        onChange={() => toggleCol(col.header)}
                        className="rounded border-border"
                      />
                      {col.header}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {enableExport && <ExportMenu onExport={exportRows} disabled={!sortedRows.length} />}
        </div>
      </div>

      {/* Bulk Action Bar */}
      {selectedKeys.size > 0 && (
        <div className="flex animate-fade-in flex-wrap items-center justify-between gap-2 rounded-control bg-primary/10 px-4 py-2 text-sm text-primary">
          <span>{selectedKeys.size} item(s) selected</span>
          {bulkActions && <div>{bulkActions(selectedRowsList)}</div>}
        </div>
      )}

      {/* Main Table Content */}
      {isLoading && <TableSkeleton rows={pageSize} cols={columns.length} />}

      {isError && (
        <div className="flex items-center justify-center gap-2 rounded-card border border-danger/30 bg-danger/10 p-4 text-center text-sm text-danger" role="alert">
          <AlertCircle size={16} aria-hidden="true" /> {errorMessage}
        </div>
      )}

      {!isLoading && !isError && isPhone && paginatedRows.length === 0 && (
        <div className="rounded-card border border-border bg-surface">
          <EmptyState compact title={searchTerm ? 'No matching rows' : emptyMessage} description={searchTerm ? `Nothing matches "${searchTerm}". Try a different search.` : undefined} />
        </div>
      )}

      {/* Phones: each row becomes a card (first column is the title, the rest are label/value pairs). */}
      {!isLoading && !isError && isPhone && paginatedRows.length > 0 && (
        <ul className="space-y-2.5" aria-label="Results">
          {paginatedRows.map((row) => {
            const key = rowKey(row);
            const [first, ...rest] = visibleColumns;
            const actionCols = rest.filter((c) => c.header.trim() === '' || /^actions?$/i.test(c.header.trim()));
            const dataCols = rest.filter((c) => !actionCols.includes(c));
            return (
              <li key={key} className={`animate-fade-in rounded-card border border-border bg-surface p-3.5 shadow-card ${selectedKeys.has(key) ? 'ring-2 ring-primary/40' : ''}`}>
                <div className="flex items-start gap-3">
                  {bulkActions && (
                    <input type="checkbox" aria-label="Select row" checked={selectedKeys.has(key)} onChange={() => handleSelectRow(key)} className="mt-0.5 rounded border-border" />
                  )}
                  <div className="min-w-0 flex-1 break-words text-sm font-semibold text-text">{first ? first.render(row) : null}</div>
                </div>
                {dataCols.length > 0 && (
                  <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
                    {dataCols.map((col) => (
                      <div key={col.header} className="min-w-0">
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-text-muted">{col.header}</dt>
                        <dd className="mt-0.5 break-words text-text">{col.render(row)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {actionCols.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-border-subtle pt-3">
                    {actionCols.map((col) => (
                      <div key={col.header || 'actions'}>{col.render(row)}</div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!isLoading && !isError && !isPhone && (
        <div className="overflow-x-auto rounded-card border border-border bg-surface shadow-card">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-muted/60 text-xs font-medium uppercase tracking-wider text-text-muted">
                {bulkActions && (
                  <th scope="col" className="p-3 w-10 text-center">
                    <input
                      type="checkbox"
                      aria-label="Select all rows on this page"
                      onChange={handleSelectAll}
                      checked={paginatedRows.length > 0 && paginatedRows.every((r) => selectedKeys.has(rowKey(r)))}
                      className="rounded border-border"
                    />
                  </th>
                )}
                {visibleColumns.map((col) => {
                  const sortable = col.sortable !== false && Boolean(col.accessorKey);
                  const active = sortCol === col.header;
                  return (
                    <th
                      key={col.header}
                      scope="col"
                      aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : undefined}
                      className="whitespace-nowrap px-4 py-3"
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => handleSort(col.header)}
                          className="-mx-1 inline-flex items-center gap-1.5 rounded px-1 uppercase tracking-wider hover:text-text"
                        >
                          <span>{col.header}</span>
                          {active ? (
                            sortDir === 'asc' ? <ArrowUp size={14} aria-hidden="true" /> : <ArrowDown size={14} aria-hidden="true" />
                          ) : (
                            <ArrowUpDown size={12} className="opacity-40" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        <span>{col.header}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {paginatedRows.map((row) => {
                const key = rowKey(row);
                const isSelected = selectedKeys.has(key);
                return (
                  <tr
                    key={key}
                    className={`transition-colors hover:bg-surface-muted/70 ${isSelected ? 'bg-primary/5' : ''}`}
                  >
                    {bulkActions && (
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          aria-label="Select row"
                          checked={isSelected}
                          onChange={() => handleSelectRow(key)}
                          className="rounded border-border"
                        />
                      </td>
                    )}
                    {visibleColumns.map((col) => (
                      <td key={col.header} className="px-4 py-3 whitespace-nowrap text-text">
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                );
              })}

              {paginatedRows.length === 0 && (
                <tr>
                  <td colSpan={visibleColumns.length + (bulkActions ? 1 : 0)}>
                    <EmptyState compact title={searchTerm ? 'No matching rows' : emptyMessage} description={searchTerm ? `Nothing matches "${searchTerm}". Try a different search.` : undefined} />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Footer */}
      {enablePagination && !isLoading && sortedRows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted pt-1">
          <div>
            Showing <span className="font-semibold text-text">{(currentPage - 1) * pageSize + 1}</span> to{' '}
            <span className="font-semibold text-text">{Math.min(currentPage * pageSize, sortedRows.length)}</span> of{' '}
            <span className="font-semibold text-text">{sortedRows.length}</span> results
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <span>Per page:</span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-text"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Previous page"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => p - 1)}
              >
                <ChevronLeft size={14} />
              </Button>
              <span className="px-2">
                Page {currentPage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Next page"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
