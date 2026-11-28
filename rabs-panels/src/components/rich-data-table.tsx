'use client';

import React, { useState } from 'react';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  flexRender,
  ColumnDef,
  SortingState,
  ColumnFiltersState,
  VisibilityState,
  PaginationState,
  FilterFn
} from '@tanstack/react-table';
import { usePathname } from 'next/navigation';
import {
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Search,
  Settings2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight
} from 'lucide-react';
import { SearchableSelect } from '@/components/searchable-select';

function filterText(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(filterText).join(' ');
  if (typeof value === 'object') {
    const o = value as Record<string, unknown>;
    return ['name', 'sku', 'code', 'filename', 'email', 'variantSku', 'title']
      .map((k) => o[k])
      .filter((v) => v != null)
      .map(String)
      .join(' ');
  }
  return String(value);
}

const fuzzyFilter: FilterFn<any> = (row, columnId, value) => {
  const needle = String(value).toLowerCase().trim();
  if (!needle) return true;
  const direct = filterText(row.getValue(columnId)).toLowerCase();
  if (direct.includes(needle)) return true;
  const original = row.original as Record<string, unknown> | undefined;
  if (!original) return false;
  return filterText(original[columnId]).toLowerCase().includes(needle) || filterText(original.catalogItem).toLowerCase().includes(needle);
};

function DebouncedInput({
  value: initialValue,
  onChange,
  debounce = 300,
  ...props
}: {
  value: string | number;
  onChange: (value: string | number) => void;
  debounce?: number;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'>) {
  const [value, setValue] = useState(initialValue);

  React.useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  React.useEffect(() => {
    if (value === initialValue) return;
    const timeout = setTimeout(() => {
      onChange(value);
    }, debounce);

    return () => clearTimeout(timeout);
  }, [value, initialValue, debounce, onChange]);

  return <input {...props} value={value} onChange={(e) => setValue(e.target.value)} />;
}

const pagerBtn = 'btn btn-outline !h-8 !w-8 !p-0 !rounded-lg shrink-0 disabled:opacity-30';

function pageWindow(current: number, count: number): number[] {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const pages = new Set<number>([0, count - 1, current - 1, current, current + 1]);
  const sorted = Array.from(pages).filter((p) => p >= 0 && p < count).sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push(-1);
    out.push(p);
  });
  return out;
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

type PersistedTableState = {
  pagination: PaginationState;
  sorting: SortingState;
  columnFilters: ColumnFiltersState;
  globalFilter: string;
  columnVisibility: VisibilityState;
};

function readTableState(key: string): Partial<PersistedTableState> | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as Partial<PersistedTableState>) : null;
  } catch {
    return null;
  }
}

function writeTableState(key: string, state: PersistedTableState) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify(state));
  } catch {}
}

function columnIdOf(c: any): string {
  if (c.id) return String(c.id);
  if (c.accessorKey) return String(c.accessorKey).replace(/\./g, '_');
  return typeof c.header === 'string' ? c.header : '';
}

function columnSignature(columns: ColumnDef<any, any>[]): string {
  return columns.map(columnIdOf).join('|');
}

function detectDefaultSortField(rows: unknown[]): string | null {
  const sample = rows.find((r) => r && typeof r === 'object') as Record<string, unknown> | undefined;
  if (!sample) return null;
  if ('position' in sample || 'sortOrder' in sample) return null;
  for (const f of ['createdAt', 'created_at', 'id']) if (f in sample) return f;
  return Object.keys(sample).find((k) => /(Date|date|At|_at)$/.test(k) && typeof sortValue(sample[k]) === 'number') ?? null;
}

function sortValue(v: unknown): number | string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v;
  if (v instanceof Date) return v.getTime();
  const s = String(v);
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const t = Date.parse(s);
    if (!Number.isNaN(t)) return t;
  }
  return s;
}

function compareDesc(a: unknown, b: unknown): number {
  const va = sortValue(a);
  const vb = sortValue(b);
  if (va === null && vb === null) return 0;
  if (va === null) return 1;
  if (vb === null) return -1;
  if (typeof va === 'number' && typeof vb === 'number') return vb - va;
  return String(vb).localeCompare(String(va), undefined, { numeric: true });
}

interface RichDataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  searchPlaceholder?: string;
  hideSearch?: boolean;
  initialSorting?: SortingState;
  defaultSort?: boolean;
  tableId?: string;
  initialColumnVisibility?: VisibilityState;
  emptyMessage?: string;
}

export function RichDataTable<TData, TValue>({
  columns,
  data,
  searchPlaceholder = 'Search...',
  hideSearch = false,
  initialSorting,
  defaultSort = true,
  tableId,
  initialColumnVisibility,
  emptyMessage = 'Nothing here yet.'
}: RichDataTableProps<TData, TValue>) {
  const pathname = usePathname();
  const [sorting, setSorting] = useState<SortingState>(initialSorting ?? []);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState('');
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() => initialColumnVisibility ?? {});
  const [pagination, setPagination] = useState<PaginationState>({ pageIndex: 0, pageSize: 10 });
  const [rowSelection, setRowSelection] = useState({});
  const [showColumnVisibility, setShowColumnVisibility] = useState(false);

  const storageKey = `rdt:${pathname ?? ''}:${tableId ?? columnSignature(columns as ColumnDef<any, any>[])}`;
  const [restoredKey, setRestoredKey] = useState<string | null>(null);
  const restored = restoredKey === storageKey;
  const prevFilterKey = React.useRef<string | null>(null);

  useIsomorphicLayoutEffect(() => {
    const saved = readTableState(storageKey);
    const fallbackVisibility = initialColumnVisibility ?? {};
    if (saved) {
      const ids = new Set((columns as ColumnDef<any, any>[]).map(columnIdOf));
      const known = <T extends { id: string }>(list: T[] | undefined) => (Array.isArray(list) ? list.filter((s) => ids.has(s.id)) : []);
      setPagination({
        pageIndex: Math.max(0, Number(saved.pagination?.pageIndex) || 0),
        pageSize: Number(saved.pagination?.pageSize) || 10
      });
      setSorting(saved.sorting ? known(saved.sorting) : initialSorting ?? []);
      setColumnFilters(known(saved.columnFilters));
      setGlobalFilter(typeof saved.globalFilter === 'string' ? saved.globalFilter : '');
      const savedVis = saved.columnVisibility && typeof saved.columnVisibility === 'object' ? (saved.columnVisibility as VisibilityState) : null;
      if (savedVis && Object.keys(savedVis).length > 0) {
        const merged: VisibilityState = { ...fallbackVisibility };
        for (const [id, visible] of Object.entries(savedVis)) {
          if (ids.has(id)) merged[id] = visible;
        }
        setColumnVisibility(merged);
      } else {
        setColumnVisibility(fallbackVisibility);
      }
    } else {
      setColumnVisibility(fallbackVisibility);
    }
    prevFilterKey.current = null;
    setRestoredKey(storageKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  React.useEffect(() => {
    if (!restored) return;
    writeTableState(storageKey, { pagination, sorting, columnFilters, globalFilter, columnVisibility });
  }, [restored, storageKey, pagination, sorting, columnFilters, globalFilter, columnVisibility]);

  const defaultSortField = React.useMemo(
    () => (initialSorting || !defaultSort ? null : detectDefaultSortField(data as unknown[])),
    [data, initialSorting, defaultSort]
  );
  const rows = React.useMemo(() => {
    if (!defaultSortField) return data;
    return [...data].sort((a: any, b: any) => compareDesc(a?.[defaultSortField], b?.[defaultSortField]));
  }, [data, defaultSortField]);

  const table = useReactTable({
    data: rows,
    columns,
    filterFns: { fuzzy: fuzzyFilter },
    defaultColumn: { filterFn: fuzzyFilter },
    state: { sorting, columnFilters, globalFilter, columnVisibility, pagination, rowSelection },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: setPagination,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: fuzzyFilter,
    autoResetPageIndex: false
  });

  const pageCount = table.getPageCount();
  const pageIndex = pagination.pageIndex;
  const totalRows = table.getFilteredRowModel().rows.length;
  const pageSize = pagination.pageSize;

  React.useEffect(() => {
    if (pageCount > 0 && pageIndex > pageCount - 1) table.setPageIndex(pageCount - 1);
  }, [pageCount, pageIndex, table]);

  const filterKey = JSON.stringify([globalFilter, columnFilters]);
  React.useEffect(() => {
    if (!restored) return;
    if (prevFilterKey.current !== null && prevFilterKey.current !== filterKey) table.setPageIndex(0);
    prevFilterKey.current = filterKey;
  }, [filterKey, restored, table]);

  return (
    <div className="space-y-4 w-full animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-1">
        {hideSearch ? (
          <div />
        ) : (
          <div className="relative w-full sm:w-72 group">
            <div className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-muted-foreground group-focus-within:text-primary transition-colors">
              <Search className="h-4 w-4" />
            </div>
            <DebouncedInput
              value={globalFilter ?? ''}
              onChange={(value) => setGlobalFilter(String(value))}
              className="input !pl-10 bg-card border-border/70 focus:bg-card transition-all"
              placeholder={searchPlaceholder}
            />
          </div>
        )}

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <div className="relative">
            <button
              onClick={() => setShowColumnVisibility(!showColumnVisibility)}
              className="btn btn-outline gap-2 w-full sm:w-auto bg-card border-border/70 hover:bg-card hover:border-border transition-all"
            >
              <Settings2 className="h-4 w-4" />
              <span className="hidden sm:inline">View</span>
            </button>
            {showColumnVisibility && (
              <div className="absolute right-0 mt-2 w-56 rounded-xl border border-border bg-card shadow-elev-3 z-50 p-2 animate-scale-in">
                <div className="text-xs font-medium text-muted-foreground mb-2 px-2 uppercase tracking-wider">Toggle Columns</div>
                <div className="max-h-64 overflow-y-auto space-y-1">
                  {table
                    .getAllLeafColumns()
                    .filter((column) => column.getCanHide())
                    .map((column) => {
                      const def = column.columnDef as ColumnDef<any, any>;
                      const label = typeof def.header === 'string' ? def.header : column.id;
                      return (
                        <div key={column.id} className="flex items-center px-2 py-1.5 hover:bg-muted rounded-lg cursor-pointer transition-colors" onClick={column.getToggleVisibilityHandler()}>
                          <div className={`w-4 h-4 mr-2 rounded border flex items-center justify-center transition-colors ${column.getIsVisible() ? 'bg-primary border-primary' : 'border-muted-foreground'}`}>
                            {column.getIsVisible() && <div className="w-2 h-2 bg-white rounded-sm" />}
                          </div>
                          <span className="text-sm">{label}</span>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}
            {showColumnVisibility && <div className="fixed inset-0 z-40" onClick={() => setShowColumnVisibility(false)} />}
          </div>
        </div>
      </div>

      <div className="table-shell overflow-hidden border border-border transition-colors shadow-card bg-card">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="table-head text-xs uppercase bg-muted/40 sticky top-0 z-10">
              {table.getHeaderGroups().map((headerGroup) => (
                <tr key={headerGroup.id} className="border-b border-border/70">
                  {headerGroup.headers.map((header) => (
                    <th key={header.id} className="px-4 py-3 font-medium text-muted-foreground select-none whitespace-nowrap">
                      {header.isPlaceholder ? null : (
                        <div className="space-y-2">
                          <div
                            className={`flex items-center gap-2 ${header.column.getCanSort() ? 'cursor-pointer hover:text-foreground transition-colors' : ''}`}
                            onClick={header.column.getToggleSortingHandler()}
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            {{
                              asc: <ChevronUp className="h-3 w-3 text-primary" />,
                              desc: <ChevronDown className="h-3 w-3 text-primary" />
                            }[header.column.getIsSorted() as string] ??
                              (header.column.getCanSort() ? <ChevronsUpDown className="h-3 w-3 opacity-30 hover:opacity-100 transition-opacity" /> : null)}
                          </div>
                          {header.column.getCanFilter() ? (
                            <div onClick={(e) => e.stopPropagation()}>
                              <DebouncedInput
                                value={(header.column.getFilterValue() ?? '') as string}
                                onChange={(value) => header.column.setFilterValue(value)}
                                placeholder="Filter..."
                                className="h-7 text-xs w-full min-w-[100px] px-2 py-1 rounded-md border border-border/70 bg-background/60 focus:bg-background focus:border-primary/50 transition-all placeholder:text-muted-foreground/50"
                              />
                            </div>
                          ) : null}
                        </div>
                      )}
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-border/50">
              {table.getRowModel().rows?.length ? (
                table.getRowModel().rows.map((row) => (
                  <tr key={row.id} data-state={row.getIsSelected() && 'selected'} className="table-row group hover:bg-muted/35 transition-colors">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={columns.length} className="h-32 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2 px-4">
                      <Search className="h-8 w-8 opacity-20" />
                      <p className="max-w-md text-sm">
                        {data.length === 0 && !String(globalFilter || '').trim() && columnFilters.length === 0 ? emptyMessage : 'No results found.'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground px-1">
        <div className="flex-1 text-xs text-muted-foreground">
          Showing {totalRows === 0 ? 0 : pageIndex * pageSize + 1} to {Math.min((pageIndex + 1) * pageSize, totalRows)} of {totalRows} entries
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="text-xs hidden sm:inline">Rows per page</span>
            <SearchableSelect
              value={table.getState().pagination.pageSize == null ? '' : String(table.getState().pagination.pageSize)}
              onChange={(v: string) => table.setPageSize(Number(v) || 10)}
              options={[10, 20, 30, 40, 50].map((s) => ({ value: String(s), label: `${s}` }))}
              className="w-16"
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-xs mr-2 whitespace-nowrap">{pageCount === 0 ? 'Page —' : `Page ${pageIndex + 1} of ${pageCount}`}</span>
            <button type="button" aria-label="First page" className={pagerBtn} onClick={() => table.setPageIndex(0)} disabled={!table.getCanPreviousPage()}>
              <ChevronsLeft className="h-4 w-4 shrink-0" />
            </button>
            <button type="button" aria-label="Previous page" className={pagerBtn} onClick={() => table.previousPage()} disabled={!table.getCanPreviousPage()}>
              <ChevronLeft className="h-4 w-4 shrink-0" />
            </button>
            {pageWindow(pageIndex, pageCount).map((p, i) =>
              p === -1 ? (
                <span key={`gap-${i}`} className="px-1 text-xs">
                  …
                </span>
              ) : (
                <button
                  type="button"
                  key={p}
                  aria-label={`Page ${p + 1}`}
                  aria-current={p === pageIndex ? 'page' : undefined}
                  className={`${pagerBtn} !w-auto min-w-[2rem] !px-2 text-xs ${p === pageIndex ? '!bg-primary !text-primary-foreground !border-primary' : ''}`}
                  onClick={() => table.setPageIndex(p)}
                >
                  {p + 1}
                </button>
              )
            )}
            <button type="button" aria-label="Next page" className={pagerBtn} onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
            <button type="button" aria-label="Last page" className={pagerBtn} onClick={() => table.setPageIndex(pageCount - 1)} disabled={!table.getCanNextPage()}>
              <ChevronsRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
