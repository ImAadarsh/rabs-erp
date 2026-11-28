/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Spinner, StatusBadge, inputCls } from '@/components/rabs/ui';
import { rabs, errMsg } from '@/lib/rabs-api';
import { HEX, Notice, useAdminResource } from './kit';

const norm = (c: string) => String(c || '').trim().toUpperCase();

/** Relative luminance → readable text colour suggestion. */
function suggestText(bg: string) {
  if (!HEX.test(bg)) return '#FFFFFF';
  const n = parseInt(bg.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#111827' : '#FFFFFF';
}

export function StatusesPanel() {
  const { reload } = useRabs();
  const res = useAdminResource<any[]>('/admin/statuses');
  const { data, setData, error, reload: load } = res;
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<'all' | 'dupes'>('all');

  // Colours used by more than one status → group codes by colour.
  const dupes = useMemo(() => {
    const byColour = new Map<string, any[]>();
    (data || []).filter((s) => s.isActive !== false).forEach((s) => {
      const k = norm(s.color);
      byColour.set(k, [...(byColour.get(k) || []), s]);
    });
    const map = new Map<string, any[]>();
    byColour.forEach((list, k) => {
      if (list.length > 1) list.forEach((s) => map.set(s.code, list.filter((x) => x.code !== s.code)));
      void k;
    });
    return map;
  }, [data]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return <Spinner />;

  const upd = (code: string, patch: Record<string, any>) => setData(data.map((s) => (s.code === code ? { ...s, ...patch } : s)));
  const list = filter === 'dupes' ? data.filter((s) => dupes.has(s.code)) : data;
  const dupCount = new Set([...dupes.keys()]).size;

  const save = async () => {
    const bad = data.find((s) => !HEX.test(s.color) || !HEX.test(s.textColor));
    if (bad) {
      toast.error(`“${bad.label}” needs valid colours (#RRGGBB)`);
      return;
    }
    if (dupCount > 0 && !window.confirm(`${dupCount} statuses share a colour with another status, so they look the same on the board. Save anyway?`)) return;
    setSaving(true);
    try {
      await rabs.put('/admin/statuses', {
        statuses: data.map((s) => ({ code: s.code, label: s.label, color: s.color, textColor: s.textColor, nextActionLabel: s.nextActionLabel || null, isActive: s.isActive }))
      });
      toast.success('Statuses saved');
      await load();
      await reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {dupCount > 0 ? (
        <Notice tone="warn">
          <strong>{dupCount} statuses share a colour</strong> with another one, so they are hard to tell apart on the job board and diary. Give each its own colour.{' '}
          <button type="button" className="underline font-semibold" onClick={() => setFilter(filter === 'dupes' ? 'all' : 'dupes')}>
            {filter === 'dupes' ? 'Show all statuses' : 'Show only the clashes'}
          </button>
        </Notice>
      ) : (
        <Notice>Every active status has its own colour.</Notice>
      )}

      <Card title="Colour key">
        <div className="flex flex-wrap gap-2">
          {data
            .filter((s) => s.isActive !== false)
            .map((s) => (
              <span key={s.code} className={clsx('rounded-full ring-offset-2', dupes.has(s.code) && 'ring-2 ring-amber-500')} title={dupes.has(s.code) ? 'Same colour as another status' : undefined}>
                <StatusBadge size="sm" label={s.label} color={s.color} textColor={s.textColor} />
              </span>
            ))}
        </div>
      </Card>

      <Card pad={false}>
        <div className="divide-y divide-border/60">
          {list.map((s) => {
            const clash = dupes.get(s.code);
            return (
              <div key={s.code} className={clsx('grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,220px)_auto] gap-3 items-start lg:items-center px-4 py-3', clash && 'bg-amber-50/60 dark:bg-amber-500/5')}>
                <div className="min-w-0 space-y-1">
                  <StatusBadge label={s.label} color={s.color} textColor={s.textColor} />
                  <div className="text-[11px] text-muted-foreground font-mono truncate">{s.code}</div>
                  {clash && <div className="text-[11px] text-amber-700">Same colour as: {clash.map((x) => x.label).join(', ')}</div>}
                </div>
                <div className="flex flex-wrap gap-2 items-end min-w-0">
                  <label className="w-auto">
                    <span className="block text-[11px] text-muted-foreground mb-1">Background</span>
                    <input type="color" value={HEX.test(s.color) ? s.color : '#6B7280'} onChange={(e) => upd(s.code, { color: e.target.value.toUpperCase(), textColor: suggestText(e.target.value) })} className="h-10 w-12 rounded-lg border border-border cursor-pointer" aria-label={`${s.label} background colour`} />
                  </label>
                  <label className="w-auto">
                    <span className="block text-[11px] text-muted-foreground mb-1">Text</span>
                    <input type="color" value={HEX.test(s.textColor) ? s.textColor : '#FFFFFF'} onChange={(e) => upd(s.code, { textColor: e.target.value.toUpperCase() })} className="h-10 w-12 rounded-lg border border-border cursor-pointer" aria-label={`${s.label} text colour`} />
                  </label>
                  <label className="min-w-[8rem] flex-1">
                    <span className="block text-[11px] text-muted-foreground mb-1">Label</span>
                    <input className={clsx(inputCls, 'h-10')} value={s.label} onChange={(e) => upd(s.code, { label: e.target.value })} />
                  </label>
                </div>
                <label className="min-w-0">
                  <span className="block text-[11px] text-muted-foreground mb-1">Next-step button text</span>
                  <input className={clsx(inputCls, 'h-10')} value={s.nextActionLabel || ''} onChange={(e) => upd(s.code, { nextActionLabel: e.target.value })} placeholder="e.g. BOOK FITTING" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={s.isActive !== false} onChange={(e) => upd(s.code, { isActive: e.target.checked })} className="h-5 w-5 accent-[#A31F24]" /> Show
                </label>
              </div>
            );
          })}
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">Statuses are set automatically by the workflow; here you control their names, colours and the big “Next step” button text.</p>
      <Btn size="lg" className="w-full" loading={saving} onClick={save}>
        Save statuses
      </Btn>
    </div>
  );
}
