/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Spinner, StatusBadge, Tabs, inputCls } from '@/components/rabs/ui';
import { JobRow } from '@/components/rabs/job-row';
import { rabs, errMsg, gbp, num, fmtDate, isoDay, addDays, UNIT_LABEL } from '@/lib/rabs-api';

type Tab = 'pipeline' | 'sales' | 'outstanding' | 'schedule' | 'purchasing';

export default function ReportsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Reports />
    </Suspense>
  );
}

function Reports() {
  const sp = useSearchParams();
  const [tab, setTab] = useState<Tab>((sp.get('tab') as Tab) || 'pipeline');
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold tracking-tight">Reports</h1>
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'pipeline', label: 'Pipeline' },
          { key: 'sales', label: 'Sales' },
          { key: 'outstanding', label: 'Outstanding' },
          { key: 'schedule', label: 'Fitter schedule' },
          { key: 'purchasing', label: 'To order' }
        ]}
      />
      {tab === 'pipeline' && <Pipeline />}
      {tab === 'sales' && <Sales />}
      {tab === 'outstanding' && <Outstanding />}
      {tab === 'schedule' && <Schedule />}
      {tab === 'purchasing' && <Purchasing />}
    </div>
  );
}

function useReport<T = any>(path: string, params?: Record<string, unknown>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(params || {});
  useEffect(() => {
    setData(null);
    rabs
      .get<T>(path, params)
      .then(setData)
      .catch((e) => setError(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key]);
  return { data, error };
}

function Err({ e }: { e: string | null }) {
  return e ? <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{e}</div> : null;
}

function Pipeline() {
  const { data, error } = useReport<any[]>('/reports/pipeline');
  if (error) return <Err e={error} />;
  if (!data) return <Spinner />;
  const max = Math.max(1, ...data.map((s) => s.count));
  const open = data.filter((s) => s.code !== 'CLOSED');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi label="Open jobs" value={open.reduce((a, s) => a + s.count, 0)} />
        <Kpi label="Open value" value={gbp(open.reduce((a, s) => a + (s.value || 0), 0))} />
        <Kpi label="Quotes out" value={data.filter((s) => ['QUOTE_DRAFT', 'QUOTE_SENT'].includes(s.code)).reduce((a, s) => a + s.count, 0)} />
        <Kpi label="Closed" value={data.find((s) => s.code === 'CLOSED')?.count ?? 0} />
      </div>
      <Card title="Jobs by status">
        <div className="space-y-2">
          {data.map((s) => (
            <Link key={s.code} href={`/rabs/jobs?status=${s.code}`} className="flex items-center gap-3 group">
              <span className="w-40 shrink-0 text-sm truncate group-hover:underline">{s.label}</span>
              <div className="flex-1 h-7 rounded-lg bg-muted overflow-hidden">
                <div className="h-full rounded-lg flex items-center px-2 text-xs font-bold" style={{ width: `${Math.max(s.count ? 8 : 0, (s.count / max) * 100)}%`, backgroundColor: s.color, color: s.textColor }}>
                  {s.count || ''}
                </div>
              </div>
              <span className="w-24 text-right text-sm text-muted-foreground">{s.value !== undefined ? gbp(s.value) : ''}</span>
            </Link>
          ))}
        </div>
      </Card>
    </div>
  );
}

function Sales() {
  const { can } = useRabs();
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`);
  const [to, setTo] = useState(isoDay());
  const { data, error } = useReport<any>('/reports/sales', { from, to });
  const canCost = can('view_costs');
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <Field label="From">
          <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <Err e={error} />
      {!data ? (
        <Spinner />
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi label="Accepted quotes" value={data.totals.quotes} />
            <Kpi label="Sales inc VAT" value={gbp(data.totals.gross)} />
            <Kpi label="Sales ex VAT" value={gbp(data.totals.net)} />
            {canCost && data.totals.margin !== undefined ? (
              <Kpi label="Margin" value={gbp(data.totals.margin)} />
            ) : (
              <Kpi label="Conversion" value={data.conversion.quoted ? `${Math.round((data.conversion.accepted / data.conversion.quoted) * 100)}%` : '—'} />
            )}
          </div>
          <Card title={`Conversion: ${data.conversion.accepted} of ${data.conversion.quoted} quotes accepted`} pad={false}>
            <Table
              head={['Month', 'Quotes', 'Ex VAT', 'Inc VAT', ...(canCost ? ['Margin'] : [])]}
              rows={data.byMonth.map((m: any) => [m.month, m.quotes, gbp(m.net), gbp(m.gross), ...(canCost ? [gbp(m.margin)] : [])])}
              empty="No accepted quotes in this period."
            />
          </Card>
          <Card title="By salesperson" pad={false}>
            <Table
              head={['Staff', 'Quotes', 'Ex VAT', 'Inc VAT', ...(canCost ? ['Margin'] : [])]}
              rows={data.byStaff.map((m: any) => [m.name || '—', m.quotes, gbp(m.net), gbp(m.gross), ...(canCost ? [gbp(m.margin)] : [])])}
              empty="No data."
            />
          </Card>
        </>
      )}
    </div>
  );
}

function Outstanding() {
  const { data, error } = useReport<any>('/reports/outstanding');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'balance_desc' | 'balance_asc' | 'name_asc' | 'recent'>('balance_desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const rows = useMemo(() => {
    const raw: any[] = data?.data || [];
    const term = q.trim().toLowerCase();
    const filtered = term
      ? raw.filter((j) =>
          `${j.jobNumber || ''} ${j.customerName || ''} ${j.customerPhone || ''} ${j.address || j.siteAddress || ''}`
            .toLowerCase()
            .includes(term)
        )
      : [...raw];
    filtered.sort((a, b) => {
      if (sort === 'balance_asc') return (Number(a.balance) || 0) - (Number(b.balance) || 0);
      if (sort === 'name_asc') return String(a.customerName || '').localeCompare(String(b.customerName || ''));
      if (sort === 'recent') return Number(b.id || 0) - Number(a.id || 0);
      return (Number(b.balance) || 0) - (Number(a.balance) || 0);
    });
    return filtered;
  }, [data, q, sort]);

  if (error) return <Err e={error} />;
  if (!data) return <Spinner />;

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pages);
  const visible = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <Kpi label="Jobs with a balance" value={rows.length} />
        <Kpi label="Total outstanding" value={gbp(data.total)} />
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search job no, customer, phone, address…"
          className={inputCls}
        />
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as any);
            setPage(1);
          }}
          className={`${inputCls} sm:w-52`}
          aria-label="Sort outstanding jobs"
        >
          <option value="balance_desc">Highest balance</option>
          <option value="balance_asc">Lowest balance</option>
          <option value="name_asc">Customer (A–Z)</option>
          <option value="recent">Newest job</option>
        </select>
      </div>
      <Card pad={false}>{visible.length === 0 ? <Empty>Nothing outstanding.</Empty> : visible.map((j: any) => <JobRow key={j.id} j={j} />)}</Card>
      <Pager page={safePage} pages={pages} onPage={setPage} />
    </div>
  );
}

function Schedule() {
  const [from, setFrom] = useState(isoDay());
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const { data, error } = useReport<any>('/reports/schedule', { from, to: addDays(from, 13) });

  const byStaff = useMemo(() => {
    const map = new Map<string, any[]>();
    const term = q.trim().toLowerCase();
    (data?.data || []).forEach((r: any) => {
      if (typeFilter && r.type !== typeFilter) return;
      if (statusFilter && r.status !== statusFilter) return;
      if (term) {
        const hay = `${r.staffName || ''} ${r.customerName || ''} ${r.type || ''} ${r.jobNumber || ''}`.toLowerCase();
        if (!hay.includes(term)) return;
      }
      const k = r.staffName || 'Unassigned';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(r);
    });
    return map;
  }, [data, q, typeFilter, statusFilter]);

  if (error) return <Err e={error} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2 items-end">
        <Field label="Starting" className="w-full sm:w-44">
          <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Filter by staff, customer, job…"
          className={`${inputCls} flex-1`}
        />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className={`${inputCls} sm:w-36`} aria-label="Filter by visit type">
          <option value="">All types</option>
          <option value="fitting">Fitting</option>
          <option value="delivery">Delivery</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} sm:w-40`} aria-label="Filter by status">
          <option value="">All statuses</option>
          <option value="scheduled">Scheduled</option>
          <option value="in_progress">In progress</option>
          <option value="completed">Completed</option>
        </select>
      </div>
      {!data ? (
        <Spinner />
      ) : byStaff.size === 0 ? (
        <Card>
          <Empty>Nothing booked in the next 14 days matching these filters.</Empty>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {[...byStaff.entries()].map(([name, rows]) => (
            <Card key={name} title={`${name} (${rows.length})`} pad={false}>
              {rows.map((r) => (
                <Link key={r.id} href={`/rabs/jobs/${r.jobId}`} className="flex items-center gap-3 px-4 py-2.5 border-t border-border/60 hover:bg-muted/60 text-sm">
                  <span className="w-28 shrink-0 font-semibold">
                    {fmtDate(r.scheduledDate).replace(/ \d{4}$/, '')} {r.slot}
                  </span>
                  <span className="flex-1 min-w-0 truncate">
                    {r.customerName} · <span className="capitalize text-muted-foreground">{r.type}</span>
                  </span>
                  <span className="text-xs text-muted-foreground capitalize">{String(r.status).replace('_', ' ')}</span>
                </Link>
              ))}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function Purchasing() {
  const { data, error } = useReport<any[]>('/reports/purchasing');
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sort, setSort] = useState<'needed' | 'short_desc' | 'job'>('needed');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const rows = useMemo(() => {
    const raw = Array.isArray(data) ? data : [];
    const term = q.trim().toLowerCase();
    const filtered = raw.filter((r) => {
      if (statusFilter && r.status !== statusFilter) return false;
      if (term) {
        const hay = `${r.jobNumber || ''} ${r.description || ''} ${r.supplier || ''} ${r.customerName || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
    filtered.sort((a, b) => {
      if (sort === 'short_desc') return (Number(b.qtyShort) || 0) - (Number(a.qtyShort) || 0);
      if (sort === 'job') return String(a.jobNumber || '').localeCompare(String(b.jobNumber || ''));
      const da = a.neededBy ? String(a.neededBy) : '9999-12-31';
      const db = b.neededBy ? String(b.neededBy) : '9999-12-31';
      return da.localeCompare(db);
    });
    return filtered;
  }, [data, q, statusFilter, sort]);

  if (error) return <Err e={error} />;
  if (!data) return <Spinner />;

  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const safePage = Math.min(page, pages);
  const visible = rows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          placeholder="Search job, item, supplier, customer…"
          className={inputCls}
        />
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className={`${inputCls} sm:w-40`}
          aria-label="Filter by order status"
        >
          <option value="">All statuses</option>
          <option value="to_order">To order</option>
          <option value="ordered">Ordered</option>
        </select>
        <select
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as any);
            setPage(1);
          }}
          className={`${inputCls} sm:w-44`}
          aria-label="Sort materials"
        >
          <option value="needed">Needed soonest</option>
          <option value="short_desc">Largest shortfall</option>
          <option value="job">Job number</option>
        </select>
      </div>
      <Card title={`Materials to order / on order (${rows.length})`} pad={false}>
        <Table
          head={['Job', 'Item', 'Supplier', 'Short', 'Status', 'Needed by']}
          rows={visible.map((r) => [
            <Link key="j" href={`/rabs/jobs/${r.jobId}`} className="font-semibold text-brand">
              {r.jobNumber}
            </Link>,
            <span key="i">
              {r.description}
              <span className="block text-xs text-muted-foreground">{r.customerName}</span>
            </span>,
            r.supplier || '—',
            `${num(r.qtyShort)} ${UNIT_LABEL[r.unit] || r.unit}`,
            <StatusBadge key="s" size="sm" label={String(r.status).replace('_', ' ')} color={r.status === 'ordered' ? '#F59E0B' : '#DC2626'} />,
            r.neededBy ? fmtDate(r.neededBy) : 'Not booked'
          ])}
          empty="Nothing to order."
        />
      </Card>
      <Pager page={safePage} pages={pages} onPage={setPage} />
    </div>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="flex items-center justify-center gap-3">
      <Btn variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </Btn>
      <span className="text-sm text-muted-foreground">
        Page {page} of {pages}
      </span>
      <Btn variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </Btn>
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
      <div className="text-2xl font-extrabold mt-1">{value}</div>
    </div>
  );
}

function Table({ head, rows, empty }: { head: string[]; rows: React.ReactNode[][]; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground border-b border-border">
            {head.map((h, i) => (
              <th key={h} className={`px-4 py-2 font-semibold ${i > 0 ? 'text-right' : ''}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-border/60 last:border-0">
              {r.map((c, j) => (
                <td key={j} className={`px-4 py-2.5 ${j > 0 ? 'text-right' : ''}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
