/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Bell, Send } from 'lucide-react';
import { useRabs } from './shell';
import { Btn, Field, Modal, Spinner, Toggle, inputCls, textareaCls } from './ui';
import { rabs, errMsg, fmtDate, fmtDateTime, gbp, type AreaUnit } from '@/lib/rabs-api';

type OnAgg = (agg: any) => void;

export function DepositModal({ open, onClose, job, money, onDone }: { open: boolean; onClose: () => void; job: any; money: any; onDone: OnAgg }) {
  const [mode, setMode] = useState<'percent' | 'fixed' | 'none'>(money?.depositMode || job?.depositMode || 'percent');
  const [percent, setPercent] = useState(String(money?.depositPercent ?? job?.depositPercent ?? 50));
  const [fixed, setFixed] = useState(String(money?.depositFixedAmount ?? job?.depositFixedAmount ?? 0));
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const agg = await rabs.patch(`/jobs/${job.id}/deposit`, {
        depositMode: mode,
        depositPercent: mode === 'percent' ? Number(percent || 0) : null,
        depositFixedAmount: mode === 'fixed' ? Number(fixed || 0) : null,
      });
      toast.success('Deposit terms updated');
      onDone(agg);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Deposit rule"
      footer={
        <Btn loading={busy} onClick={save}>
          Save deposit rule
        </Btn>
      }
    >
      <Field label="Deposit calculation" group>
        <div className="grid grid-cols-3 gap-2">
          {[
            ['percent', '% of total'],
            ['fixed', 'Fixed £'],
            ['none', 'No deposit'],
          ].map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setMode(k as any)}
              className={`h-11 rounded-xl border text-sm font-semibold ${mode === k ? 'bg-brand text-white border-brand' : 'border-border'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </Field>
      {mode === 'percent' && (
        <Field label="Deposit percentage (%)" hint="Updates required deposit & job status automatically">
          <input className={inputCls} inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      )}
      {mode === 'fixed' && (
        <Field label="Fixed deposit (£)">
          <input className={inputCls} inputMode="decimal" value={fixed} onChange={(e) => setFixed(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      )}
    </Modal>
  );
}

const SHIPPING_STATUSES = [
  'not_required',
  'pending',
  'packed',
  'dispatched',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'failed',
];

export function ShippingModal({ open, onClose, job, shipping, onDone }: { open: boolean; onClose: () => void; job: any; shipping: any; onDone: OnAgg }) {
  const { meta } = useRabs();
  const options = meta?.settings?.shippingOptions || [];
  const [requiresDelivery, setRequiresDelivery] = useState(Boolean(shipping?.requiresDelivery ?? job?.requiresDelivery));
  const [method, setMethod] = useState(shipping?.shippingMethod || '');
  const [cost, setCost] = useState(String(shipping?.shippingCost ?? 0));
  const [status, setStatus] = useState(shipping?.shippingStatus || 'pending');
  const [carrier, setCarrier] = useState(shipping?.shippingCarrier || '');
  const [tracking, setTracking] = useState(shipping?.shippingTrackingNumber || '');
  const [address, setAddress] = useState(shipping?.shippingAddress || '');
  const [notes, setNotes] = useState(shipping?.shippingNotes || '');
  const [busy, setBusy] = useState(false);

  const pickOption = (codeOrLabel: string) => {
    setMethod(codeOrLabel);
    const match = options.find((o) => o.code === codeOrLabel || o.label === codeOrLabel);
    if (match && match.cost !== undefined) setCost(String(match.cost));
  };

  const save = async () => {
    setBusy(true);
    try {
      await rabs.patch(`/jobs/${job.id}/shipping`, {
        requiresDelivery,
        shippingMethod: method.trim() || null,
        shippingCost: Number(cost || 0),
        shippingStatus: status,
        shippingCarrier: carrier.trim() || null,
        shippingTrackingNumber: tracking.trim() || null,
        shippingAddress: address.trim() || null,
        shippingNotes: notes.trim() || null,
      });
      toast.success('Shipping & delivery updated');
      onDone(null);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Order shipping & delivery"
      wide
      footer={
        <Btn loading={busy} onClick={save}>
          Save shipping
        </Btn>
      }
    >
      <Toggle checked={requiresDelivery} onChange={setRequiresDelivery} label="Job requires delivery / shipping" />
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Shipping method">
          {options.length > 0 ? (
            <select className={inputCls} value={method} onChange={(e) => pickOption(e.target.value)}>
              <option value="">Custom / choose…</option>
              {options.map((o) => (
                <option key={o.code} value={o.label}>
                  {o.label} ({gbp(o.cost)})
                </option>
              ))}
            </select>
          ) : (
            <input className={inputCls} value={method} onChange={(e) => setMethod(e.target.value)} placeholder="e.g. RABS Van Delivery" />
          )}
        </Field>
        <Field label="Delivery / shipping cost (£)">
          <input className={inputCls} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
        <Field label="Status">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {SHIPPING_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Carrier">
          <input className={inputCls} value={carrier} onChange={(e) => setCarrier(e.target.value)} placeholder="e.g. RABS Fleet, DPD, DHL" />
        </Field>
        <Field label="Tracking number" className="sm:col-span-2">
          <input className={inputCls} value={tracking} onChange={(e) => setTracking(e.target.value)} />
        </Field>
        <Field label="Shipping address" className="sm:col-span-2">
          <input className={inputCls} value={address} onChange={(e) => setAddress(e.target.value)} />
        </Field>
        <Field label="Shipping notes" className="sm:col-span-2">
          <textarea className={textareaCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

export function JobDetailsModal({ open, onClose, job, onDone }: { open: boolean; onClose: () => void; job: any; onDone: OnAgg }) {
  const [title, setTitle] = useState(job.title || '');
  const [siteAddress, setSiteAddress] = useState(job.siteAddress || '');
  const [areaUnit, setAreaUnit] = useState<AreaUnit>(job.areaUnit === 'sqyd' ? 'sqyd' : 'm2');
  const [requiresFitting, setRequiresFitting] = useState(Boolean(job.requiresFitting));
  const [requiresDelivery, setRequiresDelivery] = useState(Boolean(job.requiresDelivery));
  const [paymentDueDate, setPaymentDueDate] = useState(job.paymentDueDate || '');
  const [availability, setAvailability] = useState(job.customerAvailability || '');
  const [estHours, setEstHours] = useState(job.estimatedFittingHours ? String(job.estimatedFittingHours) : '');
  const [notes, setNotes] = useState(job.notes || '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const agg = await rabs.patch(`/jobs/${job.id}`, {
        title: title.trim() || null,
        siteAddress: siteAddress.trim() || null,
        areaUnit,
        requiresFitting,
        requiresDelivery,
        paymentDueDate: paymentDueDate || null,
        customerAvailability: availability.trim() || null,
        estimatedFittingHours: estHours ? Number(estHours) : null,
        notes: notes.trim() || null,
      });
      toast.success('Job updated');
      onDone(agg);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Job details · ${job.jobNumber}`}
      wide
      footer={
        <Btn loading={busy} onClick={save}>
          Save details
        </Btn>
      }
    >
      <Field label="Job title / summary">
        <input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="Site address">
        <input className={inputCls} value={siteAddress} onChange={(e) => setSiteAddress(e.target.value)} />
      </Field>
      <div className="grid sm:grid-cols-2 gap-3">
        <Field label="Area display unit" group>
          <div className="grid grid-cols-2 gap-2">
            {(['m2', 'sqyd'] as const).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setAreaUnit(u)}
                className={`h-11 rounded-xl border text-sm font-semibold ${areaUnit === u ? 'bg-brand text-white border-brand' : 'border-border'}`}
              >
                {u === 'm2' ? 'm²' : 'sq yd'}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Payment due date">
          <input type="date" className={inputCls} value={paymentDueDate} onChange={(e) => setPaymentDueDate(e.target.value)} />
        </Field>
        <Field label="Customer availability">
          <input className={inputCls} value={availability} onChange={(e) => setAvailability(e.target.value)} placeholder="e.g. Mornings only" />
        </Field>
        <Field label="Estimated fitting hours">
          <input className={inputCls} inputMode="decimal" value={estHours} onChange={(e) => setEstHours(e.target.value.replace(/[^\d.]/g, ''))} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Toggle checked={requiresFitting} onChange={setRequiresFitting} label="Requires fitting" />
        <Toggle checked={requiresDelivery} onChange={setRequiresDelivery} label="Requires delivery" />
      </div>
      <Field label="Internal job notes">
        <textarea className={textareaCls} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </Modal>
  );
}

export function SendDocModal({
  open,
  onClose,
  kind,
  targetId,
  label,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  kind: 'quote' | 'invoice';
  targetId: string;
  label: string;
  onSent: (res: any) => void;
}) {
  const { meta } = useRabs();
  const waEnabled = Boolean(meta?.notifyChannels?.whatsapp);
  const [sendEmail, setSendEmail] = useState(true);
  const [sendWhatsapp, setSendWhatsapp] = useState(waEnabled);
  const [hideMeasurements, setHideMeasurements] = useState(Boolean(meta?.settings?.printDefaults?.hideMeasurements));
  const [hideCustomerDetails, setHideCustomerDetails] = useState(Boolean(meta?.settings?.printDefaults?.hideCustomerDetails));
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      const path = kind === 'quote' ? `/quotes/${targetId}/send` : `/jobs/${targetId}/invoice/send`;
      const res = await rabs.post(path, { sendEmail, sendWhatsapp: waEnabled && sendWhatsapp, hideMeasurements, hideCustomerDetails });
      toast.success(`${kind === 'quote' ? 'Quotation' : 'Invoice'} sent`);
      onSent(res);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Send ${label}`}
      footer={
        <Btn loading={busy} icon={<Send size={16} />} onClick={send}>
          Send {kind}
        </Btn>
      }
    >
      <div className="space-y-2.5">
        <Toggle checked={sendEmail} onChange={setSendEmail} label="Send via Email (with PDF attached)" />
        {waEnabled && <Toggle checked={sendWhatsapp} onChange={setSendWhatsapp} label="Send via WhatsApp" />}
        <div className="border-t border-border pt-2.5 space-y-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">PDF privacy options</div>
          <Toggle checked={hideMeasurements} onChange={setHideMeasurements} label="Hide individual room measurements on PDF" />
          <Toggle checked={hideCustomerDetails} onChange={setHideCustomerDetails} label="Hide customer phone/email on PDF" />
        </div>
      </div>
    </Modal>
  );
}

export function NotifyCustomerModal({ open, onClose, jobId, customer, onDone }: { open: boolean; onClose: () => void; jobId: string; customer: any; onDone: () => void }) {
  const { meta } = useRabs();
  const waEnabled = Boolean(meta?.notifyChannels?.whatsapp);
  const [channel, setChannel] = useState<'both' | 'email' | 'whatsapp'>(waEnabled ? 'both' : 'email');
  const [subject, setSubject] = useState(`Update on your RABS job`);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!message.trim()) return toast.error('Enter a message to send');
    setBusy(true);
    try {
      await rabs.post(`/jobs/${jobId}/notify`, { channel, subject: subject.trim() || undefined, message: message.trim() });
      toast.success('Notification sent');
      onDone();
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Notify ${customer?.name || 'customer'}`}
      footer={
        <Btn loading={busy} icon={<Send size={16} />} onClick={send}>
          Send message
        </Btn>
      }
    >
      {waEnabled && (
        <Field label="Channel" group>
          <div className="grid grid-cols-3 gap-2">
            {[
              ['both', 'Email + WhatsApp'],
              ['email', 'Email only'],
              ['whatsapp', 'WhatsApp only'],
            ].map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setChannel(k as any)}
                className={`h-11 rounded-xl border text-xs sm:text-sm font-semibold ${channel === k ? 'bg-brand text-white border-brand' : 'border-border'}`}
              >
                {l}
              </button>
            ))}
          </div>
        </Field>
      )}
      {channel !== 'whatsapp' && (
        <Field label="Email subject">
          <input className={inputCls} value={subject} onChange={(e) => setSubject(e.target.value)} />
        </Field>
      )}
      <Field label="Message">
        <textarea className={textareaCls} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Hi, just a quick update regarding your carpet & flooring order…" />
      </Field>
    </Modal>
  );
}

export function PaymentRemindersModal({ open, onClose, jobId, onDone }: { open: boolean; onClose: () => void; jobId: string; onDone: () => void }) {
  const { meta } = useRabs();
  const waEnabled = Boolean(meta?.notifyChannels?.whatsapp);
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState<'deposit' | 'balance' | 'overdue'>('balance');
  const [channel, setChannel] = useState<'whatsapp' | 'email' | 'sms' | 'call' | 'note'>(waEnabled ? 'whatsapp' : 'email');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [sendNow, setSendNow] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await rabs.get<any[]>(`/jobs/${jobId}/payment-reminders`);
      setItems(Array.isArray(r) ? r : []);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const submit = async () => {
    setBusy(true);
    try {
      await rabs.post(`/jobs/${jobId}/payment-reminders`, {
        kind,
        channel,
        dueDate: dueDate || null,
        notes: notes.trim() || null,
        send: sendNow,
      });
      toast.success(sendNow ? 'Payment reminder logged & sent' : 'Payment reminder logged');
      setNotes('');
      await load();
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Payment reminders" wide>
      <div className="space-y-3 rounded-xl border border-border p-3.5 bg-muted/20">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Field label="Reminder type">
            <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value as any)}>
              <option value="deposit">Deposit</option>
              <option value="balance">Balance</option>
              <option value="overdue">Overdue</option>
            </select>
          </Field>
          <Field label="Channel">
            <select className={inputCls} value={channel} onChange={(e) => setChannel(e.target.value as any)}>
              {waEnabled && <option value="whatsapp">WhatsApp</option>}
              <option value="email">Email</option>
              <option value="sms">SMS</option>
              <option value="call">Phone call</option>
              <option value="note">Internal note</option>
            </select>
          </Field>
          <Field label="Due date (optional)" className="col-span-2 sm:col-span-1">
            <input type="date" className={inputCls} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes">
          <input className={inputCls} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note or message" />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Toggle checked={sendNow} onChange={setSendNow} label="Send notification immediately" />
          <Btn loading={busy} icon={<Bell size={15} />} onClick={submit}>
            Send reminder
          </Btn>
        </div>
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">History ({items.length})</h4>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground py-3">No payment reminders recorded yet.</p>
        ) : (
          <div className="divide-y divide-border/60 rounded-xl border border-border">
            {items.map((r: any) => (
              <div key={r.id} className="p-3 text-sm flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold capitalize">
                    {r.kind} · {r.channel}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {fmtDateTime(r.createdAt)} {r.dueDate ? `· Due ${fmtDate(r.dueDate)}` : ''}
                  </div>
                  {r.notes && <div className="text-xs text-muted-foreground mt-0.5">{r.notes}</div>}
                </div>
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted font-medium">{r.status || 'logged'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
