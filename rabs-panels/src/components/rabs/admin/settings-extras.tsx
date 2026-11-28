/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Field, Spinner, inputCls } from '@/components/rabs/ui';
import { rabs, errMsg } from '@/lib/rabs-api';
import { Check, Notice, UnavailableNotice, useAdminResource } from './kit';

// ---- Appointment & fitting time slots -------------------------------------------------

type Slot = { key: string; label: string; startTime: string; endTime: string; isNew?: boolean };

const SUGGESTED_APPOINTMENT: Slot[] = [
  { key: 'morning', label: 'Morning', startTime: '09:00', endTime: '12:00' },
  { key: 'afternoon', label: 'Afternoon', startTime: '12:00', endTime: '17:00' },
  { key: 'evening', label: 'Evening', startTime: '17:00', endTime: '19:00' }
];
const SUGGESTED_FITTING: Slot[] = [
  { key: 'am', label: 'AM (8–12)', startTime: '08:00', endTime: '12:00' },
  { key: 'pm', label: 'PM (12–5)', startTime: '12:00', endTime: '17:00' },
  { key: 'all_day', label: 'All day', startTime: '08:00', endTime: '17:00' }
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 30);

function normSlots(v: any): Slot[] {
  return Array.isArray(v)
    ? v.map((s: any) => ({ key: String(s.key ?? slug(s.label || '')), label: String(s.label ?? ''), startTime: String(s.startTime ?? '09:00').slice(0, 5), endTime: String(s.endTime ?? '12:00').slice(0, 5) }))
    : [];
}

export function SlotsCard() {
  const { meta } = useRabs();
  const res = useAdminResource<any>('/admin/settings');
  const [appt, setAppt] = useState<Slot[]>([]);
  const [fit, setFit] = useState<Slot[]>([]);
  const [choice, setChoice] = useState(true);
  const [saving, setSaving] = useState(false);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    if (!res.data) return;
    setSupported(res.data.appointmentSlots !== undefined || res.data.fittingSlots !== undefined);
    // The saved value is null until an admin edits it; /meta carries the server's effective defaults.
    const cfg = res.data.appointmentSlots ?? meta?.settings?.appointmentSlots;
    // Contract: appointmentSlots is stored as `{ appointmentSlots, fittingSlots, allowCustomerSlotChoice }`; tolerate a plain array too.
    const a = Array.isArray(cfg) ? cfg : cfg?.appointmentSlots;
    const fl = Array.isArray(res.data.fittingSlots) ? res.data.fittingSlots : cfg?.fittingSlots;
    setAppt(normSlots(a));
    setFit(normSlots(fl));
    setChoice(cfg?.allowCustomerSlotChoice ?? res.data.allowCustomerSlotChoice ?? true);
  }, [res.data, meta]);

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (res.loading && !res.data) return <Spinner />;

  const problems = (list: Slot[]) => {
    const keys = new Set<string>();
    for (const s of list) {
      if (!s.label.trim()) return 'Every slot needs a name';
      if (!/^\d{2}:\d{2}$/.test(s.startTime) || !/^\d{2}:\d{2}$/.test(s.endTime)) return 'Enter start and end times';
      if (s.endTime <= s.startTime) return `“${s.label}” must end after it starts`;
      if (keys.has(s.key)) return `Two slots are both called “${s.label}”`;
      keys.add(s.key);
    }
    return null;
  };

  const save = async () => {
    const err = problems(appt) || problems(fit);
    if (err) return toast.error(err);
    setSaving(true);
    try {
      const clean = (l: Slot[]) => l.map((s) => ({ key: s.key || slug(s.label), label: s.label.trim(), startTime: s.startTime, endTime: s.endTime }));
      await rabs.put('/admin/settings', { appointmentSlots: { appointmentSlots: clean(appt), fittingSlots: clean(fit), allowCustomerSlotChoice: choice } });
      toast.success('Time slots saved');
      await res.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Appointment & fitting time slots">
      <div className="space-y-5">
        {!supported && <UnavailableNotice what="Time-slot settings" />}
        <SlotEditor title="Appointment slots (surveys & visits)" slots={appt} onChange={setAppt} suggestions={SUGGESTED_APPOINTMENT} />
        <SlotEditor title="Fitting / delivery slots" slots={fit} onChange={setFit} suggestions={SUGGESTED_FITTING} />
        <Check checked={choice} onChange={setChoice} label="Let customers choose a preferred day and slot when they request a visit" />
        <Btn loading={saving} onClick={save} disabled={!supported}>
          Save time slots
        </Btn>
      </div>
    </Card>
  );
}

function SlotEditor({ title, slots, onChange, suggestions }: { title: string; slots: Slot[]; onChange: (s: Slot[]) => void; suggestions: Slot[] }) {
  // New slots (placeholder key) get a key derived from their name; saved slots keep their key so existing bookings stay linked.
  const upd = (i: number, patch: Partial<Slot>) =>
    onChange(
      slots.map((s, j) => {
        if (j !== i) return s;
        const next = { ...s, ...patch };
        if (patch.label !== undefined && s.isNew) next.key = slug(patch.label) || `slot_${i + 1}`;
        return next;
      })
    );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-sm font-semibold">{title}</div>
        <div className="flex gap-2">
          {slots.length === 0 && (
            <Btn size="sm" variant="secondary" onClick={() => onChange(suggestions.map((x) => ({ ...x })))}>
              Use suggested slots
            </Btn>
          )}
          <Btn size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => onChange([...slots, { key: `slot_${slots.length + 1}`, label: '', startTime: '09:00', endTime: '12:00', isNew: true }])}>
            Add slot
          </Btn>
        </div>
      </div>
      {slots.length === 0 && <p className="text-xs text-muted-foreground">No slots defined — customers and staff will only pick a day.</p>}
      {slots.map((s, i) => (
        <div key={i} className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_auto] gap-2 items-end rounded-xl border border-border p-2.5">
          <Field label="Name" className="col-span-2 sm:col-span-1">
            <input className={inputCls} value={s.label} onChange={(e) => upd(i, { label: e.target.value })} placeholder="e.g. Morning" />
          </Field>
          <Field label="From">
            <input type="time" className={inputCls} value={s.startTime} onChange={(e) => upd(i, { startTime: e.target.value })} />
          </Field>
          <Field label="To">
            <input type="time" className={inputCls} value={s.endTime} onChange={(e) => upd(i, { endTime: e.target.value })} />
          </Field>
          <button type="button" className="col-span-2 sm:col-span-1 h-10 sm:h-12 sm:w-10 flex items-center justify-center gap-2 rounded-xl text-sm text-red-600 hover:bg-red-50" onClick={() => onChange(slots.filter((_, j) => j !== i))} aria-label={`Remove ${s.label || 'slot'}`}>
            <Trash2 size={16} /> <span className="sm:hidden">Remove slot</span>
          </button>
        </div>
      ))}
    </div>
  );
}

// ---- Reminder settings (lead times / channels / event types) ---------------------------

type Reminder = {
  enabled: boolean;
  leadHours: number[];
  notifyAdmin: boolean;
  notifyAssignee: boolean;
  notifyCustomer: boolean;
  adminEmails: string[];
  channels: { email: boolean; whatsapp: boolean; sms: boolean };
  types: { appointment: boolean; fitting: boolean; delivery: boolean; paymentDue: boolean };
};

const DEFAULT_REMINDER: Reminder = {
  enabled: true,
  leadHours: [24, 2],
  notifyAdmin: true,
  notifyAssignee: true,
  notifyCustomer: true,
  adminEmails: [],
  channels: { email: true, whatsapp: false, sms: false },
  types: { appointment: true, fitting: true, delivery: true, paymentDue: true }
};

const merge = (v: any): Reminder => ({
  ...DEFAULT_REMINDER,
  ...(v || {}),
  leadHours: Array.isArray(v?.leadHours) ? v.leadHours.map(Number) : DEFAULT_REMINDER.leadHours,
  adminEmails: Array.isArray(v?.adminEmails) ? v.adminEmails : [],
  channels: { ...DEFAULT_REMINDER.channels, ...(v?.channels || {}) },
  types: { ...DEFAULT_REMINDER.types, ...(v?.types || {}) }
});

const hoursLabel = (h: number) => (h % 24 === 0 && h >= 24 ? `${h / 24} day${h === 24 ? '' : 's'} before` : `${h} hour${h === 1 ? '' : 's'} before`);

/**
 * mode "lead": enable switch + lead times + who is reminded (Settings tab).
 * mode "channels": which channels and event types send reminders (Notifications tab).
 */
export function RemindersCard({ mode }: { mode: 'lead' | 'channels' }) {
  const res = useAdminResource<any>('/admin/reminders/settings');
  const [r, setR] = useState<Reminder>(DEFAULT_REMINDER);
  const [leadText, setLeadText] = useState('');
  const [emailsText, setEmailsText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (res.loading) return;
    const m = merge(res.data?.reminderSettings ?? res.data);
    setR(m);
    setLeadText(m.leadHours.join(', '));
    setEmailsText(m.adminEmails.join(', '));
  }, [res.loading, res.data]);

  if (res.error) return <Notice tone="error">{res.error}</Notice>;
  if (res.loading && !res.data && !res.unavailable) return <Spinner />;

  const save = async () => {
    const hours = leadText
      .split(/[,\s]+/)
      .filter(Boolean)
      .map(Number);
    if (hours.some((h) => !Number.isFinite(h) || h <= 0 || h > 24 * 30)) return toast.error('Lead times must be hours between 1 and 720, e.g. 24, 2');
    const emails = emailsText.split(/[,;\s]+/).filter(Boolean);
    if (emails.some((e) => !/^\S+@\S+\.\S+$/.test(e))) return toast.error('Check the admin email addresses');
    setSaving(true);
    try {
      const body = { ...r, leadHours: [...new Set(hours)].sort((a, b) => b - a), adminEmails: emails };
      const saved = await rabs.put('/admin/reminders/settings', body);
      const m = merge(saved?.reminderSettings ?? saved ?? body);
      setR(m);
      setLeadText(m.leadHours.join(', '));
      toast.success('Reminder settings saved');
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const setCh = (k: keyof Reminder['channels'], v: boolean) => setR((x) => ({ ...x, channels: { ...x.channels, [k]: v } }));
  const setTy = (k: keyof Reminder['types'], v: boolean) => setR((x) => ({ ...x, types: { ...x.types, [k]: v } }));
  const parsed = leadText
    .split(/[,\s]+/)
    .filter(Boolean)
    .map(Number)
    .filter((h) => Number.isFinite(h) && h > 0);

  return (
    <Card title={mode === 'lead' ? 'Reminders — lead times' : 'Automatic reminders'}>
      <div className="space-y-4">
        {res.unavailable && <UnavailableNotice what="Automatic reminders" />}
        {mode === 'lead' ? (
          <>
            <Check checked={r.enabled} onChange={(v) => setR({ ...r, enabled: v })} label="Send automatic reminders for appointments, fittings, deliveries and payments due" disabled={res.unavailable} />
            <Field label="Send reminders this many hours before" hint={parsed.length ? parsed.map(hoursLabel).join(' and ') : 'e.g. 24, 2'}>
              <input className={inputCls} value={leadText} onChange={(e) => setLeadText(e.target.value)} placeholder="24, 2" inputMode="numeric" />
            </Field>
            <div className="grid sm:grid-cols-3 gap-3">
              <Check checked={r.notifyCustomer} onChange={(v) => setR({ ...r, notifyCustomer: v })} label="Remind the customer" />
              <Check checked={r.notifyAssignee} onChange={(v) => setR({ ...r, notifyAssignee: v })} label="Remind the assigned fitter/surveyor" />
              <Check checked={r.notifyAdmin} onChange={(v) => setR({ ...r, notifyAdmin: v })} label="Copy admins" />
            </div>
            <Field label="Admin email addresses (optional)" hint="Comma separated. Leave blank to use all admin users.">
              <input className={inputCls} value={emailsText} onChange={(e) => setEmailsText(e.target.value)} placeholder="office@example.com, boss@example.com" />
            </Field>
          </>
        ) : (
          <>
            <div>
              <div className="text-sm font-semibold mb-2">Send reminders by</div>
              <div className="grid sm:grid-cols-3 gap-3">
                <Check checked={r.channels.email} onChange={(v) => setCh('email', v)} label="Email" />
                <Check checked={r.channels.whatsapp} onChange={(v) => setCh('whatsapp', v)} label="WhatsApp" />
                <Check checked={r.channels.sms} onChange={(v) => setCh('sms', v)} label="SMS" />
              </div>
            </div>
            <div>
              <div className="text-sm font-semibold mb-2">Remind about</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <Check checked={r.types.appointment} onChange={(v) => setTy('appointment', v)} label="Appointments & surveys" />
                <Check checked={r.types.fitting} onChange={(v) => setTy('fitting', v)} label="Fittings" />
                <Check checked={r.types.delivery} onChange={(v) => setTy('delivery', v)} label="Deliveries" />
                <Check checked={r.types.paymentDue} onChange={(v) => setTy('paymentDue', v)} label="Payments due" />
              </div>
            </div>
          </>
        )}
        <Btn loading={saving} disabled={res.unavailable} onClick={save}>
          Save reminder settings
        </Btn>
      </div>
    </Card>
  );
}
