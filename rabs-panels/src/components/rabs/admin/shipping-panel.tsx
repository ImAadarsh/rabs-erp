/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, StatusBadge, inputCls, textareaCls } from '@/components/rabs/ui';
import { rabs, errMsg, fmtDate, gbp } from '@/lib/rabs-api';
import { Notice, ScrollTable, UnavailableNotice, isMissingEndpoint, useAdminResource } from './kit';

export const SHIPPING_STATUSES: Array<[string, string, string]> = [
  ['not_required', 'Not required', '#6B7280'],
  ['pending', 'Pending', '#F59E0B'],
  ['packed', 'Packed', '#7C3AED'],
  ['dispatched', 'Dispatched', '#2563EB'],
  ['in_transit', 'In transit', '#0D9488'],
  ['out_for_delivery', 'Out for delivery', '#EA580C'],
  ['delivered', 'Delivered', '#16A34A'],
  ['failed', 'Failed', '#DC2626']
];
const statusInfo = (s?: string) => SHIPPING_STATUSES.find((x) => x[0] === s);

export function ShippingPanel() {
  return (
    <div className="space-y-4">
      <ShippingOptionsCard />
      <ShippingOrders />
    </div>
  );
}

// ---- Shipping methods (settings.shippingOptions) ---------------------------------------

type Option = { code: string; label: string; cost: number | string; description?: string };

function ShippingOptionsCard() {
  const { meta } = useRabs();
  const res = useAdminResource<any>('/admin/settings');
  const [opts, setOpts] = useState<Option[]>([]);
  const [saving, setSaving] = useState(false);
  const supported = res.data ? res.data.shippingOptions !== undefined : true;

  useEffect(() => {
    if (!res.data) return;
    const saved = Array.isArray(res.data.shippingOptions) && res.data.shippingOptions.length ? res.data.shippingOptions : meta?.settings?.shippingOptions || [];
    setOpts(saved.map((o: any) => ({ ...o, cost: o.cost ?? 0 })));
  }, [res.data, meta]);

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (res.loading && !res.data) return <Spinner />;

  const upd = (i: number, patch: Partial<Option>) => setOpts((l) => l.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const save = async () => {
    const codes = new Set<string>();
    for (const o of opts) {
      if (!o.label.trim()) return toast.error('Every shipping method needs a name');
      const code = (o.code || o.label).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      if (codes.has(code)) return toast.error(`Two methods share the code “${code}”`);
      codes.add(code);
      if (Number.isNaN(Number(o.cost)) || Number(o.cost) < 0) return toast.error(`Check the price for “${o.label}”`);
    }
    setSaving(true);
    try {
      await rabs.put('/admin/settings', {
        shippingOptions: opts.map((o) => ({
          code: (o.code || o.label).trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
          label: o.label.trim(),
          cost: Number(o.cost || 0),
          ...(o.description ? { description: o.description } : {})
        }))
      });
      toast.success('Shipping methods saved');
      await res.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card
      title="Shipping methods"
      actions={
        <Btn size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setOpts((l) => [...l, { code: '', label: '', cost: 0 }])}>
          Add
        </Btn>
      }
    >
      <div className="space-y-3">
        {!supported && <UnavailableNotice what="Shipping methods" />}
        {opts.length === 0 && <p className="text-sm text-muted-foreground">No shipping methods yet. Customers can pick from these when ordering.</p>}
        {opts.map((o, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_6rem_auto] sm:grid-cols-[minmax(0,1fr)_8rem_auto] gap-2 items-end rounded-xl border border-border p-2.5">
            <Field label="Method name">
              <input className={inputCls} value={o.label} onChange={(e) => upd(i, { label: e.target.value })} placeholder="e.g. Standard delivery" />
            </Field>
            <Field label="Price (£)">
              <input className={inputCls} inputMode="decimal" value={o.cost} onChange={(e) => upd(i, { cost: e.target.value })} />
            </Field>
            <button type="button" className="h-12 w-10 flex items-center justify-center rounded-xl text-red-600 hover:bg-red-50" onClick={() => setOpts((l) => l.filter((_, j) => j !== i))} aria-label={`Remove ${o.label || 'method'}`}>
              <Trash2 size={16} />
            </button>
            <Field label="Description (optional)" className="col-span-3">
              <input className={inputCls} value={o.description || ''} onChange={(e) => upd(i, { description: e.target.value })} placeholder="e.g. 3–5 working days" />
            </Field>
          </div>
        ))}
        <Btn loading={saving} disabled={!supported} onClick={save}>
          Save shipping methods
        </Btn>
      </div>
    </Card>
  );
}

// ---- Orders list -----------------------------------------------------------------------

function ShippingOrders() {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ data: any[]; total: number; limit: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<any | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await rabs.get('/jobs', { q: q.trim() || undefined, open: '1', sort: 'recent', page: status ? 1 : page, limit: status ? 100 : 25 }));
    } catch (e) {
      setError(errMsg(e));
    }
  }, [q, status, page]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const rows = data?.data || [];
  // The jobs list has no shipping filter yet, so when one is chosen we pull up to 100 recent open jobs and narrow them here.
  const shown = status ? rows.filter((j) => (j.shippingStatus || 'not_required') === status) : rows;
  const pages = status || !data ? 1 : Math.max(1, Math.ceil(data.total / data.limit));

  return (
    <Card title="Orders & shipping">
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <input className={inputCls} value={q} onChange={(e) => (setQ(e.target.value), setPage(1))} placeholder="Search customer, job number, postcode" />
          <select className={clsx(inputCls, 'sm:w-56')} value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} aria-label="Shipping status">
            <option value="">All shipping statuses</option>
            {SHIPPING_STATUSES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {!data ? (
          <Spinner />
        ) : shown.length === 0 ? (
          <Empty>No orders match.</Empty>
        ) : (
          <ScrollTable>
            <table className="w-full text-sm min-w-[30rem]">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="py-2 pr-2">Order</th>
                  <th className="py-2 px-2">Job status</th>
                  <th className="py-2 px-2">Shipping</th>
                  <th className="py-2 pl-2" />
                </tr>
              </thead>
              <tbody>
                {shown.map((j) => {
                  const si = statusInfo(j.shippingStatus);
                  return (
                    <tr key={j.id} className="border-b border-border/60 align-top">
                      <td className="py-2.5 pr-2">
                        <Link href={`/rabs/jobs/${j.id}`} className="font-semibold hover:underline">
                          {j.customerName}
                        </Link>
                        <div className="text-xs text-muted-foreground">{j.jobNumber}</div>
                      </td>
                      <td className="py-2.5 px-2">
                        <StatusBadge size="sm" label={j.statusLabel} color={j.statusColor} textColor={j.statusTextColor} />
                      </td>
                      <td className="py-2.5 px-2">
                        {si ? <StatusBadge size="sm" label={si[1]} color={si[2]} /> : <span className="text-xs text-muted-foreground">—</span>}
                        <div className="text-xs text-muted-foreground mt-0.5">{[j.requiresDelivery ? 'Delivery' : null, j.shippingCost ? gbp(j.shippingCost) : null].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="py-2.5 pl-2 whitespace-nowrap text-right">
                        <button onClick={() => setEdit(j)} className="p-2 rounded-lg hover:bg-muted" aria-label={`Edit shipping for ${j.customerName}`}>
                          <Pencil size={15} />
                        </button>
                        <Link href={`/rabs/jobs/${j.id}`} className="inline-flex p-2 rounded-lg hover:bg-muted" aria-label="Open job">
                          <ExternalLink size={15} />
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollTable>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-center gap-3">
            <Btn size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Btn>
            <span className="text-xs text-muted-foreground">
              Page {page} of {pages}
            </span>
            <Btn size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Btn>
          </div>
        )}
      </div>
      {edit && (
        <ShippingModal
          job={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            setEdit(null);
            load();
          }}
        />
      )}
    </Card>
  );
}

function ShippingModal({ job, onClose, onSaved }: { job: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const s = await rabs.get(`/jobs/${job.id}/shipping`);
        setF({ shippingStatus: 'not_required', ...(s?.shipping ?? s) });
      } catch (e) {
        if (isMissingEndpoint(e)) setMissing(true);
        else toast.error(errMsg(e));
        setF({ shippingStatus: job.shippingStatus || 'not_required', shippingMethod: job.shippingMethod, shippingCost: job.shippingCost });
      }
    })();
  }, [job]);

  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const options: Option[] = Array.isArray(f?.options) ? f.options : [];

  const save = async () => {
    setBusy(true);
    try {
      await rabs.patch(`/jobs/${job.id}/shipping`, {
        shippingMethod: f.shippingMethod || null,
        shippingAddress: f.shippingAddress || null,
        shippingCost: f.shippingCost === '' || f.shippingCost === null || f.shippingCost === undefined ? undefined : Number(f.shippingCost),
        shippingCarrier: f.shippingCarrier || null,
        shippingTrackingNumber: f.shippingTrackingNumber || null,
        shippingStatus: f.shippingStatus,
        shippingNotes: f.shippingNotes || null
      });
      toast.success('Shipping updated');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`Shipping — ${job.customerName}`}
      footer={
        <Btn loading={busy} disabled={missing || !f} onClick={save}>
          Save shipping
        </Btn>
      }
    >
      {!f ? (
        <Spinner />
      ) : (
        <>
          {missing && <UnavailableNotice what="Shipping updates" />}
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Shipping status">
              <select className={inputCls} value={f.shippingStatus || 'not_required'} onChange={(e) => set('shippingStatus', e.target.value)}>
                {SHIPPING_STATUSES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Method">
              <input list="rabs-ship-methods" className={inputCls} value={f.shippingMethod || ''} onChange={(e) => set('shippingMethod', e.target.value)} />
              <datalist id="rabs-ship-methods">
                {options.map((o) => (
                  <option key={o.code} value={o.code}>
                    {o.label}
                  </option>
                ))}
              </datalist>
            </Field>
            <Field label="Carrier">
              <input className={inputCls} value={f.shippingCarrier || ''} onChange={(e) => set('shippingCarrier', e.target.value)} />
            </Field>
            <Field label="Tracking number">
              <input className={inputCls} value={f.shippingTrackingNumber || ''} onChange={(e) => set('shippingTrackingNumber', e.target.value)} />
            </Field>
            <Field label="Shipping cost (£)">
              <input className={inputCls} inputMode="decimal" value={f.shippingCost ?? ''} onChange={(e) => set('shippingCost', e.target.value)} />
            </Field>
            <div className="text-xs text-muted-foreground self-end pb-3">
              {f.shippedAt && <div>Shipped {fmtDate(f.shippedAt)}</div>}
              {f.deliveredAt && <div>Delivered {fmtDate(f.deliveredAt)}</div>}
            </div>
            <Field label="Delivery address" className="sm:col-span-2">
              <textarea className={textareaCls} rows={2} value={f.shippingAddress || ''} onChange={(e) => set('shippingAddress', e.target.value)} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <textarea className={textareaCls} rows={2} value={f.shippingNotes || ''} onChange={(e) => set('shippingNotes', e.target.value)} />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">Changing the cost updates the quote or invoice totals automatically.</p>
        </>
      )}
    </Modal>
  );
}
