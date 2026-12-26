import type { ReactNode } from 'react';
import { PageHeader } from './PageHeader';
import { Card } from './Card';
import { DataTable, type DataTableColumn } from './DataTable';

interface CrudListPageProps<T> {
  title: string;
  description?: string;
  /** Inline create form shown above the list. Leave out when the screen opens its form in a Sheet. */
  form?: ReactNode;
  /** Buttons in the page header, e.g. "New product". */
  actions?: ReactNode;
  /** Content between the header and the list, e.g. search and filters. */
  toolbar?: ReactNode;
  columns: DataTableColumn<T>[];
  rows: T[] | undefined;
  isLoading: boolean;
  isError: boolean;
  errorMessage: string;
  emptyMessage: string;
  rowKey: (row: T) => string;
  /** Turn off the table's own pager when the screen pages on the server. */
  enablePagination?: boolean;
  /** Turn off the table's own search when the screen searches on the server. */
  enableSearch?: boolean;
}

/**
 * Shared list+form layout used by every Phase 1 module's first slice
 * (Product, Warehouse, Supplier, Customer) — 06_UI_UX_DESIGN_SYSTEM.md §2.
 * Keeps the four near-identical CRUD screens from re-implementing the same
 * table/error/empty-state chrome four times. The table itself is DataTable
 * (shared/ui/DataTable.tsx), reused by every secondary "Panel" component too.
 */
export function CrudListPage<T>({
  title,
  description,
  form,
  actions,
  toolbar,
  columns,
  rows,
  isLoading,
  isError,
  errorMessage,
  emptyMessage,
  rowKey,
  enablePagination,
  enableSearch,
}: CrudListPageProps<T>) {
  return (
    <div>
      <PageHeader title={title} description={description} actions={actions} />

      {toolbar && <div className="mb-4">{toolbar}</div>}

      {form && <Card className="mb-6 animate-rise-in">{form}</Card>}

      <DataTable
          columns={columns}
          rows={rows}
          isLoading={isLoading}
          isError={isError}
          errorMessage={errorMessage}
          emptyMessage={emptyMessage}
          rowKey={rowKey}
          {...(enablePagination !== undefined ? { enablePagination } : {})}
          {...(enableSearch !== undefined ? { enableSearch } : {})}
        />
    </div>
  );
}
