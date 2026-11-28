/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { Btn, Card, Spinner, inputCls } from '@/components/rabs/ui';
import { rabs, errMsg } from '@/lib/rabs-api';
import { Check, Notice, UnavailableNotice, useAdminResource } from './kit';

type JobType = 'fitting' | 'delivery' | 'both';
type Rule = { enabled: boolean; required: boolean; minCount: number; photoKinds?: string[]; jobTypes?: JobType[] };
type Policy = Record<string, Rule>;

/** Stage keys and wording follow the API contract (§4 Required-Media Policy). */
const STAGES: Array<{ key: string; label: string; help: string; kinds?: string[]; required?: boolean }> = [
  { key: 'measurement', label: 'Measurement', help: 'Photos needed before a quotation can be created from a measurement.', kinds: ['room', 'issue', 'other'] },
  { key: 'fitting_before', label: 'Fitting — before', help: 'Photos of the room before fitting starts.', kinds: ['before'] },
  { key: 'fitting_after', label: 'Fitting — after', help: 'Photos of the finished work, needed to complete a fitting.', kinds: ['after'], required: true },
  { key: 'delivery_before', label: 'Delivery — before', help: 'Photos of goods / site before delivery.', kinds: ['before'] },
  { key: 'delivery_after', label: 'Delivery — after', help: 'Proof of delivery photos, needed to complete a delivery.', kinds: ['after'], required: true },
  { key: 'completion', label: 'Any booking completion', help: 'General check when any fitting or delivery visit is completed.' },
  { key: 'job_close', label: 'Closing a job', help: 'Photos that must exist on the job before it can be closed (admins can force-close).' }
];

const DEFAULT_RULE = (required = false): Rule => ({ enabled: required, required, minCount: required ? 1 : 0 });

function normalise(raw: any): Policy {
  const out: Policy = {};
  STAGES.forEach((s) => {
    const r = raw?.[s.key];
    out[s.key] = r
      ? { enabled: r.enabled !== false, required: !!r.required, minCount: Number(r.minCount ?? (r.required ? 1 : 0)), photoKinds: r.photoKinds, jobTypes: r.jobTypes }
      : DEFAULT_RULE(!!s.required);
  });
  return out;
}

export function MediaPolicyPanel() {
  const res = useAdminResource<any>('/admin/media-policy');
  const [p, setP] = useState<Policy | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (res.loading) return;
    setP(normalise(res.data?.mediaPolicy ?? res.data));
  }, [res.loading, res.data]);

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (!p) return <Spinner />;

  const upd = (key: string, patch: Partial<Rule>) => setP((x) => (x ? { ...x, [key]: { ...x[key], ...patch } } : x));

  const save = async () => {
    setSaving(true);
    try {
      const body: Policy = {};
      Object.entries(p).forEach(([k, r]) => {
        const count = Math.max(0, Math.min(20, Math.round(Number(r.minCount) || 0)));
        body[k] = { ...r, minCount: count };
        if (!body[k].jobTypes?.length) delete body[k].jobTypes;
        if (!body[k].photoKinds?.length) delete body[k].photoKinds;
      });
      const saved = await rabs.put('/admin/media-policy', { mediaPolicy: body });
      setP(normalise(saved?.mediaPolicy ?? body));
      toast.success('Photo requirements saved');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {res.unavailable && <UnavailableNotice what="Photo requirements" />}
      <Notice>
        Choose where staff <strong>must</strong> attach photos before they can move on. “Required” blocks the step until the minimum number is uploaded; “Optional” only reminds them.
      </Notice>

      <div className="grid gap-3">
        {STAGES.map((s) => {
          const r = p[s.key];
          const off = !r.enabled;
          return (
            <Card key={s.key} className={clsx(off && 'opacity-80')}>
              <div className="flex flex-col md:flex-row md:items-start gap-4">
                <div className="md:w-64 shrink-0 min-w-0">
                  <div className="font-bold">{s.label}</div>
                  <p className="text-xs text-muted-foreground mt-0.5">{s.help}</p>
                </div>
                <div className="flex-1 min-w-0 grid sm:grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 items-center">
                  <Check checked={r.enabled} onChange={(v) => upd(s.key, { enabled: v })} label="Check photos at this step" disabled={res.unavailable} />
                  <div className={clsx('flex flex-wrap items-end gap-3', off && 'pointer-events-none opacity-50')}>
                    <div className="inline-flex rounded-xl border border-border overflow-hidden" role="group" aria-label={`${s.label}: required or optional`}>
                      {[
                        [true, 'Required'],
                        [false, 'Optional']
                      ].map(([v, label]) => (
                        <button
                          key={String(label)}
                          type="button"
                          onClick={() => upd(s.key, { required: v as boolean })}
                          className={clsx('h-10 px-3.5 text-sm font-semibold transition', r.required === v ? 'bg-brand text-white' : 'bg-background text-foreground hover:bg-muted')}
                        >
                          {label as string}
                        </button>
                      ))}
                    </div>
                    <label className="w-28">
                      <span className="block text-[11px] text-muted-foreground mb-1">Minimum photos</span>
                      <input className={clsx(inputCls, 'h-10')} inputMode="numeric" value={r.minCount} onChange={(e) => upd(s.key, { minCount: e.target.value === '' ? 0 : Number(e.target.value.replace(/\D/g, '')) })} />
                    </label>
                  </div>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <Btn size="lg" className="w-full" loading={saving} disabled={res.unavailable} onClick={save}>
        Save photo requirements
      </Btn>
    </div>
  );
}
