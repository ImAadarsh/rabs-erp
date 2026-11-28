/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { Pencil, Plus } from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, Toggle, inputCls } from '@/components/rabs/ui';
import { rabs, errMsg, gbp, UNIT_LABEL } from '@/lib/rabs-api';
import { Check, Notice, ScrollTable, UnavailableNotice, asList, useAdminResource } from './kit';

const UNITS = ['item', 'm2', 'sqyd', 'linear_m', 'pack', 'roll'];
const BASES: Array<[string, string]> = [
  ['each', 'One per room'],
  ['area', 'Room area'],
  ['perimeter', 'Room perimeter'],
  ['door', 'Number of doors']
];

const money = (v: any) => (v === '' || v === null || v === undefined ? null : Number(v));

export function AccessoriesPanel() {
  const { reload: reloadMeta } = useRabs();
  const res = useAdminResource<any>('/admin/accessories');
  const [q, setQ] = useState('');
  const [showInactive, setShowInactive] = useState(true);
  const [edit, setEdit] = useState<any | null>(null);

  const list = useMemo(
    () =>
      asList<any>(res.data, 'accessories')
        .filter((a) => (showInactive || a.isActive !== false) && (!q || `${a.name} ${a.code || ''} ${a.supplier || ''}`.toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name))),
    [res.data, q, showInactive]
  );

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (res.loading && !res.data) return <Spinner />;

  return (
    <div className="space-y-4">
      {res.unavailable && <UnavailableNotice what="The accessories catalogue" />}
      <div className="flex flex-col sm:flex-row gap-2">
        <input className={inputCls} placeholder="Search accessories" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="flex items-center gap-2 text-sm whitespace-nowrap px-1 cursor-pointer">
          <input type="checkbox" className="h-5 w-5 accent-[#A31F24]" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Show inactive
        </label>
        <Btn icon={<Plus size={16} />} className="h-12" disabled={res.unavailable} onClick={() => setEdit({ unit: 'item', isActive: true, accessoryBasis: 'each', sellPrice: '', minSellPrice: '', costPrice: '' })}>
          Add accessory
        </Btn>
      </div>
      <Card pad={false}>
        {list.length === 0 ? (
          <Empty>No accessories found.</Empty>
        ) : (
          <ScrollTable>
            <table className="w-full text-sm min-w-[34rem]">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-4 py-2">Accessory</th>
                  <th className="px-2 py-2">Unit</th>
                  <th className="px-2 py-2 text-right">Default price</th>
                  <th className="px-2 py-2 text-right">Min sell</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} className={clsx('border-b border-border/60', a.isActive === false && 'opacity-50')}>
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">{a.name}</div>
                      <div className="text-xs text-muted-foreground">{[a.code, a.supplier].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="px-2 py-2.5">{UNIT_LABEL[a.unit] || a.unit}</td>
                    <td className="px-2 py-2.5 text-right font-semibold">{gbp(a.defaultPrice ?? a.sellPrice)}</td>
                    <td className="px-2 py-2.5 text-right">{a.minSellPrice === null || a.minSellPrice === undefined ? '—' : gbp(a.minSellPrice)}</td>
                    <td className="px-2 py-2.5">{a.isActive === false ? <span className="text-xs text-muted-foreground">Inactive</span> : <span className="text-xs text-emerald-700 font-semibold">Active</span>}</td>
                    <td className="px-2 py-2.5">
                      <button onClick={() => setEdit(a)} className="p-2 rounded-lg hover:bg-muted" aria-label={`Edit ${a.name}`}>
                        <Pencil size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </Card>
      {edit && (
        <AccessoryModal
          a={edit}
          onClose={() => setEdit(null)}
          onSaved={async () => {
            setEdit(null);
            await Promise.all([res.reload(), reloadMeta()]);
          }}
        />
      )}
    </div>
  );
}

function AccessoryModal({ a, onClose, onSaved }: { a: any; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<any>({ ...a, defaultPrice: a.defaultPrice ?? a.sellPrice ?? '', appliesToText: (a.appliesTo || []).join(', ') });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const price = money(f.defaultPrice);
  const min = money(f.minSellPrice);
  const cost = money(f.costPrice);
  const minErr = price !== null && min !== null && min > price ? 'Minimum cannot be higher than the default price' : undefined;
  const costWarn = cost !== null && min !== null && min < cost ? 'Minimum is below cost price' : undefined;

  const save = async () => {
    if (!String(f.name || '').trim()) return toast.error('Enter a name');
    if (price === null || Number.isNaN(price) || price < 0) return toast.error('Enter the default selling price');
    if (minErr) return toast.error(minErr);
    setBusy(true);
    try {
      const body = {
        name: f.name.trim(),
        code: f.code ? String(f.code).trim().toUpperCase() : undefined,
        unit: f.unit,
        defaultPrice: price,
        sellPrice: price,
        minSellPrice: min,
        costPrice: cost ?? undefined,
        accessoryBasis: f.accessoryBasis || 'each',
        accessoryFactor: money(f.accessoryFactor) ?? undefined,
        appliesTo: String(f.appliesToText || '').split(',').map((s: string) => s.trim()).filter(Boolean),
        defaultSelected: !!f.defaultSelected,
        wastagePercent: money(f.wastagePercent) ?? 0,
        supplier: f.supplier ? String(f.supplier).trim() : null,
        isActive: f.isActive !== false
      };
      if (a.id) await rabs.patch(`/admin/accessories/${a.id}`, body);
      else await rabs.post('/admin/accessories', body);
      toast.success('Accessory saved');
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
      title={a.id ? `Edit ${a.name}` : 'New accessory'}
      footer={
        <Btn loading={busy} onClick={save}>
          Save accessory
        </Btn>
      }
    >
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Name">
          <input className={inputCls} value={f.name || ''} onChange={(e) => set('name', e.target.value)} />
        </Field>
        <Field label="Code" hint="Optional; made up for you if blank">
          <input className={inputCls} value={f.code || ''} onChange={(e) => set('code', e.target.value.toUpperCase())} />
        </Field>
        <Field label="Sold per (unit)">
          <select className={inputCls} value={f.unit} onChange={(e) => set('unit', e.target.value)}>
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {UNIT_LABEL[u] || u}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Supplier">
          <input className={inputCls} value={f.supplier || ''} onChange={(e) => set('supplier', e.target.value)} />
        </Field>
        <Field label="Default price (£ ex VAT)">
          <input className={inputCls} inputMode="decimal" value={f.defaultPrice ?? ''} onChange={(e) => set('defaultPrice', e.target.value)} />
        </Field>
        <Field label="Minimum sell price (£)" error={minErr} hint={costWarn || 'Staff cannot quote below this'}>
          <input className={inputCls} inputMode="decimal" value={f.minSellPrice ?? ''} onChange={(e) => set('minSellPrice', e.target.value)} />
        </Field>
        <Field label="Cost price (£)">
          <input className={inputCls} inputMode="decimal" value={f.costPrice ?? ''} onChange={(e) => set('costPrice', e.target.value)} />
        </Field>
        <Field label="Wastage (%)">
          <input className={inputCls} inputMode="decimal" value={f.wastagePercent ?? 0} onChange={(e) => set('wastagePercent', e.target.value)} />
        </Field>
        <Field label="Quantity based on">
          <select className={inputCls} value={f.accessoryBasis || 'each'} onChange={(e) => set('accessoryBasis', e.target.value)}>
            {BASES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Multiplier" hint="e.g. 1.05 for 5% extra">
          <input className={inputCls} inputMode="decimal" value={f.accessoryFactor ?? ''} onChange={(e) => set('accessoryFactor', e.target.value)} />
        </Field>
        <Field label="Suggest for categories" hint="Comma separated, e.g. Carpet, Stairs. Blank = all flooring." className="sm:col-span-2">
          <input className={inputCls} value={f.appliesToText || ''} onChange={(e) => set('appliesToText', e.target.value)} />
        </Field>
        <div className="sm:col-span-2 space-y-3">
          <Check checked={!!f.defaultSelected} onChange={(v) => set('defaultSelected', v)} label="Ticked by default when measuring" />
          <Toggle checked={f.isActive !== false} onChange={(v) => set('isActive', v)} label="Active (available for new quotes)" />
        </div>
      </div>
      {a.id && <p className="text-xs text-muted-foreground">Price changes are recorded in the audit log. Existing quotes keep the price they were created with.</p>}
    </Modal>
  );
}
