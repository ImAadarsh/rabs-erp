/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Briefcase,
  FileText,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  UserPlus,
  Users,
} from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, inputCls, textareaCls } from '@/components/rabs/ui';
import { CustomerModal } from '@/components/rabs/job-modals';
import { rabs, errMsg, fmtDate, gbp } from '@/lib/rabs-api';

type NewCust = {
  name: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  postcode: string;
  source: string;
  notes: string;
};

const emptyNew = (): NewCust => ({
  name: '',
  phone: '',
  email: '',
  addressLine1: '',
  addressLine2: '',
  city: 'Stoke-on-Trent',
  postcode: '',
  source: '',
  notes: '',
});

export default function RabsCustomersPage() {
  const { meta, can } = useRabs();
  const [q, setQ] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [hasJobs, setHasJobs] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const limit = 25;
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [prevQuotes, setPrevQuotes] = useState<any[]>([]);
  const [editCust, setEditCust] = useState<any | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [f, setF] = useState<NewCust>(emptyNew);
  const [dups, setDups] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (query = q) => {
    setLoading(true);
    try {
      const res = await rabs.get<any>('/customers', {
        q: query.trim() || undefined,
        source: sourceFilter || undefined,
        hasJobs: hasJobs || undefined,
        sort,
        page,
        limit,
      });
      if (Array.isArray(res)) {
        setItems(res);
        setTotal(res.length);
      } else {
        setItems(Array.isArray(res?.data) ? res.data : []);
        setTotal(Number(res?.total ?? 0));
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [q, sourceFilter, hasJobs, sort, page]);

  useEffect(() => {
    const t = setTimeout(() => {
      void load(q);
    }, 250);
    return () => clearTimeout(t);
  }, [q, load]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setSelected({ id });
    setPrevQuotes([]);
    try {
      const [cust, quotes] = await Promise.all([
        rabs.get(`/customers/${id}`),
        can('quotes') ? rabs.get(`/customers/${id}/previous-quotes`).catch(() => []) : Promise.resolve([]),
      ]);
      setSelected(cust);
      setPrevQuotes(Array.isArray(quotes) ? quotes : []);
    } catch (e) {
      toast.error(errMsg(e));
      setSelected(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const checkDuplicates = async () => {
    const phone = f.phone.trim();
    const email = f.email.trim();
    if (phone.replace(/\D/g, '').length < 7 && !email.includes('@')) return;
    try {
      const r = await rabs.get<any[]>('/customers/duplicates', {
        phone: phone || undefined,
        email: email || undefined,
      });
      setDups(Array.isArray(r) ? r : []);
    } catch {
      /* ignore */
    }
  };

  const createCustomer = async () => {
    if (f.name.trim().length < 2) return toast.error('Customer name is required');
    if (!f.phone.trim() && !f.email.trim()) return toast.error('Enter a phone number or email');
    setSaving(true);
    try {
      const created = await rabs.post('/customers', {
        name: f.name.trim(),
        phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        addressLine1: f.addressLine1.trim() || null,
        addressLine2: f.addressLine2.trim() || null,
        city: f.city.trim() || null,
        postcode: f.postcode.trim().toUpperCase() || null,
        source: f.source || null,
        notes: f.notes.trim() || null,
      });
      toast.success(`Customer ${created.name} created`);
      setShowNew(false);
      setF(emptyNew());
      setDups([]);
      await load(q);
      void openDetail(created.id);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  if (!can('customers')) {
    return (
      <Card>
        <Empty>You do not have permission to view RABS customers.</Empty>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight flex items-center gap-2">
            <Users size={22} className="text-brand" /> RABS Customers
          </h1>
          <p className="text-sm text-muted-foreground">Search customers, review past jobs &amp; quotes, or start a new enquiry.</p>
        </div>
        <Btn
          icon={<Plus size={16} />}
          onClick={() => {
            setF(emptyNew());
            setDups([]);
            setShowNew(true);
          }}
        >
          New customer
        </Btn>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search name, phone, email, address or postcode…"
            className="w-full h-12 rounded-2xl border border-border bg-card pl-10 pr-4 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            className={inputCls}
            aria-label="Filter by lead source"
          >
            <option value="">All sources</option>
            {(meta?.leadSources || []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={hasJobs}
            onChange={(e) => {
              setHasJobs(e.target.value);
              setPage(1);
            }}
            className={inputCls}
            aria-label="Filter by jobs"
          >
            <option value="">All customers</option>
            <option value="1">With jobs</option>
            <option value="0">No jobs yet</option>
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value);
              setPage(1);
            }}
            className={inputCls}
            aria-label="Sort customers"
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name_asc">Name (A–Z)</option>
            <option value="name_desc">Name (Z–A)</option>
            <option value="jobs_desc">Most jobs</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{total} customer{total === 1 ? '' : 's'} found</span>
        {Math.ceil(total / limit) > 1 && <span>Page {page} of {Math.ceil(total / limit)}</span>}
      </div>

      <Card pad={false}>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <Empty>No RABS customers found.</Empty>
        ) : (
          <div className="divide-y divide-border/60">
            {items.map((c) => (
              <div
                key={c.id}
                onClick={() => openDetail(c.id)}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 hover:bg-muted/50 cursor-pointer transition"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-base truncate">{c.name}</div>
                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                    {c.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={11} /> {c.phone}
                      </span>
                    )}
                    {c.email && (
                      <span className="inline-flex items-center gap-1">
                        <Mail size={11} /> {c.email}
                      </span>
                    )}
                    {c.address && (
                      <span className="inline-flex items-center gap-1 truncate max-w-xs">
                        <MapPin size={11} /> {c.address}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-muted text-foreground">
                    {c.jobCount || 0} job{c.jobCount === 1 ? '' : 's'}
                  </span>
                  {c.lastJobId && (
                    <Link
                      href={`/rabs/jobs/${c.lastJobId}`}
                      className="h-9 px-3 rounded-xl border border-border text-xs font-semibold inline-flex items-center hover:bg-muted"
                    >
                      Last job
                    </Link>
                  )}
                  <Link
                    href={`/rabs/new?customer=${c.id}`}
                    className="h-9 px-3 rounded-xl bg-brand text-white text-xs font-semibold inline-flex items-center gap-1 hover:bg-brand-600"
                  >
                    <Plus size={13} /> New job
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {Math.ceil(total / limit) > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Btn variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Btn>
          <span className="text-sm text-muted-foreground">
            Page {page} of {Math.ceil(total / limit)}
          </span>
          <Btn variant="secondary" disabled={page >= Math.ceil(total / limit)} onClick={() => setPage((p) => p + 1)}>
            Next
          </Btn>
        </div>
      )}

      {/* Customer Detail Modal */}
      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name || 'Customer'}
        wide
        footer={
          selected?.name ? (
            <>
              <Btn variant="secondary" icon={<Pencil size={15} />} onClick={() => setEditCust(selected)}>
                Edit details
              </Btn>
              <Link
                href={`/rabs/new?customer=${selected.id}`}
                className="inline-flex items-center gap-2 h-11 px-4 rounded-xl text-sm font-semibold bg-brand text-white hover:bg-brand-600"
              >
                <UserPlus size={16} /> Start new job
              </Link>
            </>
          ) : null
        }
      >
        {detailLoading || !selected?.name ? (
          <Spinner />
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl border border-border bg-muted/30 p-3.5 space-y-1.5 text-sm">
              <div className="flex flex-wrap gap-4">
                {selected.phone && (
                  <a href={`tel:${selected.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 font-semibold text-brand">
                    <Phone size={14} /> {selected.phone}
                  </a>
                )}
                {selected.email && (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Mail size={14} /> {selected.email}
                  </span>
                )}
              </div>
              {selected.address && (
                <div className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <MapPin size={14} /> {selected.address}
                </div>
              )}
              {selected.source && <div className="text-xs text-muted-foreground">Source: {selected.source}</div>}
              {selected.notes && <div className="text-xs text-muted-foreground pt-1 border-t border-border/60">{selected.notes}</div>}
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                <Briefcase size={13} /> Jobs ({selected.jobs?.length || 0})
              </h4>
              {!selected.jobs?.length ? (
                <p className="text-sm text-muted-foreground">No jobs yet.</p>
              ) : (
                <div className="divide-y divide-border/60 rounded-xl border border-border">
                  {selected.jobs.map((j: any) => (
                    <Link
                      key={j.id}
                      href={`/rabs/jobs/${j.id}`}
                      onClick={() => setSelected(null)}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 hover:bg-muted/50 text-sm"
                    >
                      <div>
                        <span className="font-bold">{j.jobNumber}</span>
                        {j.title ? <span className="text-muted-foreground"> · {j.title}</span> : null}
                        <div className="text-xs text-muted-foreground">{fmtDate(j.createdAt)} · {j.status}</div>
                      </div>
                      {j.totalAmount > 0 && <span className="font-bold">{gbp(j.totalAmount)}</span>}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {prevQuotes.length > 0 && (
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                  <FileText size={13} /> Previous quotes ({prevQuotes.length})
                </h4>
                <div className="divide-y divide-border/60 rounded-xl border border-border">
                  {prevQuotes.map((pq: any) => (
                    <Link
                      key={pq.id}
                      href={`/rabs/jobs/${pq.jobId}/quote`}
                      onClick={() => setSelected(null)}
                      className="flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted/50 text-sm"
                    >
                      <div>
                        <span className="font-semibold">{pq.quoteNumber}</span> <span className="text-xs text-muted-foreground">v{pq.version} · {pq.status}</span>
                        <div className="text-xs text-muted-foreground">{pq.jobNumber} · {pq.lineCount} lines · {fmtDate(pq.createdAt)}</div>
                      </div>
                      {pq.total !== undefined && <span className="font-bold">{gbp(pq.total)}</span>}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Edit existing customer */}
      {editCust && (
        <CustomerModal
          open
          onClose={() => setEditCust(null)}
          customer={editCust}
          onDone={() => {
            void load(q);
            void openDetail(editCust.id);
          }}
        />
      )}

      {/* New customer modal */}
      <Modal
        open={showNew}
        onClose={() => setShowNew(false)}
        title="New RABS customer"
        wide
        footer={
          <Btn loading={saving} onClick={createCustomer}>
            Save customer
          </Btn>
        }
      >
        <Field label="Customer name *">
          <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. Mrs Sarah Jones" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone">
            <input className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} onBlur={checkDuplicates} inputMode="tel" placeholder="07…" />
          </Field>
          <Field label="Email">
            <input className={inputCls} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} onBlur={checkDuplicates} type="email" />
          </Field>
        </div>
        {dups.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs space-y-1.5">
            <div className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <AlertTriangle size={14} /> Matching existing customer(s) found
            </div>
            {dups.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  {d.name} · {[d.phone, d.email, d.postcode].filter(Boolean).join(' · ')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowNew(false);
                    void openDetail(d.id);
                  }}
                  className="font-semibold text-brand underline"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        )}
        <Field label="Address line 1">
          <input className={inputCls} value={f.addressLine1} onChange={(e) => setF({ ...f, addressLine1: e.target.value })} />
        </Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Address line 2">
            <input className={inputCls} value={f.addressLine2} onChange={(e) => setF({ ...f, addressLine2: e.target.value })} />
          </Field>
          <Field label="Town / city">
            <input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          </Field>
          <Field label="Postcode">
            <input className={inputCls} value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value.toUpperCase() })} placeholder="ST6 3HF" />
          </Field>
        </div>
        <Field label="Lead source">
          <select className={inputCls} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            <option value="">Choose…</option>
            {(meta?.leadSources || []).map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Notes">
          <textarea className={textareaCls} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </Modal>
    </div>
  );
}
