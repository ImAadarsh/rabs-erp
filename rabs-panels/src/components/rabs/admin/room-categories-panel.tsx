/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, Toggle, inputCls } from '@/components/rabs/ui';
import { rabs, errMsg } from '@/lib/rabs-api';
import { Notice, UnavailableNotice, asList, useAdminResource } from './kit';

type Cat = { id: string; name: string; sortOrder: number; isActive: boolean };

export function RoomCategoriesPanel() {
  const { reload: reloadMeta } = useRabs();
  const res = useAdminResource<any>('/admin/room-categories');
  const [edit, setEdit] = useState<Partial<Cat> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const list: Cat[] = useMemo(
    () =>
      asList<Cat>(res.data, 'categories')
        .map((c: any) => ({ id: String(c.id), name: c.name, sortOrder: Number(c.sortOrder ?? 0), isActive: c.isActive !== false }))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [res.data]
  );

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (res.loading && !res.data) return <Spinner />;

  const refresh = async () => {
    await Promise.all([res.reload(), reloadMeta()]);
  };

  const run = async (key: string, fn: () => Promise<any>, ok?: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast.success(ok);
      await refresh();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  /** Swap with the neighbour, re-numbering the whole list 10, 20, 30… so duplicate sort values can't stall reordering. */
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    run(`move-${list[i].id}`, async () => {
      for (let k = 0; k < next.length; k++) {
        const want = (k + 1) * 10;
        if (next[k].sortOrder !== want) await rabs.patch(`/admin/room-categories/${next[k].id}`, { sortOrder: want });
      }
    });
  };

  const remove = (c: Cat) => {
    if (!window.confirm(`Delete “${c.name}”? Rooms already measured keep their name. Consider disabling instead.`)) return;
    run(`del-${c.id}`, () => rabs.del(`/admin/room-categories/${c.id}`), 'Category deleted');
  };

  return (
    <div className="space-y-4 max-w-3xl">
      {res.unavailable && <UnavailableNotice what="Rooms & area categories" />}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-col sm:flex-row">
        <p className="text-sm text-muted-foreground">These appear when staff add a room to a measurement. Disabled categories are hidden from new rooms but stay on existing ones.</p>
        <Btn icon={<Plus size={16} />} disabled={res.unavailable} onClick={() => setEdit({ name: '', isActive: true, sortOrder: (list.length + 1) * 10 })}>
          Add category
        </Btn>
      </div>
      <Card pad={false}>
        {list.length === 0 ? (
          <Empty>No categories yet.</Empty>
        ) : (
          <ul className="divide-y divide-border/60">
            {list.map((c, i) => (
              <li key={c.id} className={clsx('flex items-center gap-2 px-3 sm:px-4 py-2.5', !c.isActive && 'opacity-60')}>
                <div className="flex flex-col">
                  <button type="button" className="p-1 rounded hover:bg-muted disabled:opacity-30" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} aria-label={`Move ${c.name} up`}>
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" className="p-1 rounded hover:bg-muted disabled:opacity-30" disabled={i === list.length - 1 || !!busy} onClick={() => move(i, 1)} aria-label={`Move ${c.name} down`}>
                    <ArrowDown size={14} />
                  </button>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{c.name}</div>
                  {!c.isActive && <div className="text-xs text-muted-foreground">Disabled</div>}
                </div>
                <label className="flex items-center gap-2 text-sm shrink-0 cursor-pointer">
                  <input
                    type="checkbox"
                    className="h-5 w-5 accent-[#A31F24]"
                    checked={c.isActive}
                    disabled={busy === `act-${c.id}`}
                    onChange={(e) => run(`act-${c.id}`, () => rabs.patch(`/admin/room-categories/${c.id}`, { isActive: e.target.checked }))}
                  />
                  <span className="hidden sm:inline">Active</span>
                </label>
                <button type="button" onClick={() => setEdit(c)} className="p-2 rounded-lg hover:bg-muted" aria-label={`Rename ${c.name}`}>
                  <Pencil size={15} />
                </button>
                <button type="button" onClick={() => remove(c)} className="p-2 rounded-lg hover:bg-red-50 text-red-600" aria-label={`Delete ${c.name}`}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {edit && (
        <CategoryModal
          c={edit}
          existing={list}
          onClose={() => setEdit(null)}
          onSaved={async () => {
            setEdit(null);
            await refresh();
          }}
        />
      )}
    </div>
  );
}

function CategoryModal({ c, existing, onClose, onSaved }: { c: Partial<Cat>; existing: Cat[]; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(c.name || '');
  const [active, setActive] = useState(c.isActive !== false);
  const [busy, setBusy] = useState(false);
  const dupe = existing.some((x) => x.id !== c.id && x.name.trim().toLowerCase() === name.trim().toLowerCase());
  const save = async () => {
    if (!name.trim()) return toast.error('Enter a name');
    if (dupe) return toast.error('A category with that name already exists');
    setBusy(true);
    try {
      const body = { name: name.trim(), isActive: active, ...(c.id ? {} : { sortOrder: c.sortOrder }) };
      if (c.id) await rabs.patch(`/admin/room-categories/${c.id}`, body);
      else await rabs.post('/admin/room-categories', body);
      toast.success('Category saved');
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
      onClose={onClose}
      title={c.id ? `Edit ${c.name}` : 'New category'}
      footer={
        <Btn loading={busy} onClick={save}>
          Save
        </Btn>
      }
    >
      <Field label="Name" error={dupe ? 'Already exists' : undefined}>
        <input className={inputCls} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Living room, Stairs, Hallway" />
      </Field>
      <Toggle checked={active} onChange={setActive} label="Active (offered when adding rooms)" />
    </Modal>
  );
}
