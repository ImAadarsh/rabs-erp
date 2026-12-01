/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { CheckCircle2, CircleSlash } from 'lucide-react';
import { Btn, Card, Spinner } from '@/components/rabs/ui';
import { rabs, errMsg, fmtDateTime } from '@/lib/rabs-api';
import { Notice, ScrollTable, useAdminResource } from './kit';
import { RemindersCard } from './settings-extras';

const PROVIDERS: Array<{ key: string; label: string; help: string }> = [
  { key: 'email', label: 'Email (SMTP)', help: 'Quote / invoice PDFs, reminders' },
  { key: 'whatsapp', label: 'WhatsApp', help: 'Meta Cloud API or Twilio' },
  { key: 'sms', label: 'SMS', help: 'Text-message reminders' },
  { key: 'push', label: 'Mobile push', help: 'Staff app notifications' },
  { key: 'calendar', label: 'Calendar', help: 'Calendar invites' }
];

/** Customer-facing events from the API contract (§5). */
const EVENTS: Array<{ key: string; label: string; help: string }> = [
  { key: 'appointment_booked', label: 'Appointment booked', help: 'Confirmation to the customer when a visit is booked' },
  { key: 'quote_sent', label: 'Quotation sent', help: 'Quote PDF to the customer' },
  { key: 'quote_accepted', label: 'Quotation accepted', help: 'Thank-you and next steps' },
  { key: 'deposit_due', label: 'Deposit / payment due', help: 'Payment reminders' },
  { key: 'fitting_scheduled', label: 'Fitting or delivery scheduled', help: 'Date and slot confirmation' },
  { key: 'invoice_sent', label: 'Invoice sent', help: 'Invoice PDF to the customer' }
];

type EventPrefs = Record<string, { email: boolean; whatsapp: boolean }>;

/** Provider status can come back as a boolean or `{ configured, provider }` — never as secrets. */
const isConfigured = (v: any) => (typeof v === 'object' && v !== null ? !!(v.configured ?? v.enabled ?? v.ok) : !!v);
const providerName = (v: any, extra?: any) => (typeof v === 'object' && v !== null ? v.provider || v.driver || null : typeof extra === 'string' ? extra : null);

export function NotificationsPanel() {
  const status = useAdminResource<any>('/notify/status');
  const settings = useAdminResource<any>('/admin/settings');
  const logs = useAdminResource<any>('/admin/reminders/logs', { limit: 20 });
  const [prefs, setPrefs] = useState<EventPrefs>({});
  const [supported, setSupported] = useState(false);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    const raw = settings.data.notificationSettings?.events ?? settings.data.notificationSettings;
    setSupported(settings.data.notificationSettings !== undefined);
    const next: EventPrefs = {};
    EVENTS.forEach((e) => {
      const v = raw?.[e.key];
      next[e.key] = { email: v?.email ?? true, whatsapp: v?.whatsapp ?? false };
    });
    setPrefs(next);
  }, [settings.data]);

  const savePrefs = async () => {
    setSaving(true);
    try {
      await rabs.put('/admin/settings', { notificationSettings: { events: prefs } });
      toast.success('Notification choices saved');
      await settings.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const runReminders = async () => {
    setRunning(true);
    try {
      const r = await rabs.post('/admin/reminders/run', {});
      toast.success(typeof r?.dispatched === 'number' ? `Checked now — ${r.dispatched} reminder(s) sent, ${r.skipped ?? 0} already sent` : 'Reminders checked');
      await logs.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRunning(false);
    }
  };

  if (status.loading && settings.loading) return <Spinner />;
  const logList: any[] = Array.isArray(logs.data) ? logs.data : logs.data?.items || logs.data?.logs || logs.data?.data || [];
  const waConfigured = isConfigured(status.data?.whatsapp);
  const visibleChannels: Array<'email' | 'whatsapp'> = waConfigured ? ['email', 'whatsapp'] : ['email'];

  return (
    <div className="space-y-4 max-w-4xl">
      <Card title="Connected services">
        {status.unavailable ? (
          <Notice tone="warn">Provider status isn’t available on the server yet.</Notice>
        ) : status.error ? (
          <Notice tone="error">{status.error}</Notice>
        ) : (
          <>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {PROVIDERS.filter((p) => status.data && p.key in status.data).map((p) => {
                const v = status.data[p.key];
                const ok = isConfigured(v);
                return (
                  <div key={p.key} className={clsx('rounded-xl border p-3 flex items-start gap-2.5', ok ? 'border-emerald-300 bg-emerald-50/60' : 'border-border bg-muted/40')}>
                    {ok ? <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 shrink-0" /> : <CircleSlash size={18} className="text-muted-foreground mt-0.5 shrink-0" />}
                    <div className="min-w-0">
                      <div className="font-semibold text-sm">{p.label}</div>
                      <div className={clsx('text-xs', ok ? 'text-emerald-700' : 'text-muted-foreground')}>
                        {ok ? `Configured${providerName(v, p.key === 'whatsapp' ? status.data?.whatsappProvider : undefined) ? ` · ${providerName(v, p.key === 'whatsapp' ? status.data?.whatsappProvider : undefined)}` : ''}` : 'Not configured'}
                      </div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">{p.help}</div>
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground mt-3">
              Email (SMTP), WhatsApp (Meta Cloud API or Twilio), SMS, Push, and Calendar are configured via server environment variables and are never exposed in the UI. Messages are skipped safely for any service that isn’t configured.
            </p>
          </>
        )}
      </Card>

      <Card title="Messages sent to customers">
        {!supported && (
          <Notice tone="warn" className="mb-3">
            Per-event email / WhatsApp choices aren’t stored by the server yet, so they can’t be changed. Each message below currently goes out on every connected channel.
          </Notice>
        )}
        <ScrollTable>
          <table className="w-full text-sm min-w-[28rem]">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 pr-2">Event</th>
                <th className="py-2 px-3 text-center">Email</th>
                {waConfigured && <th className="py-2 px-3 text-center">WhatsApp</th>}
              </tr>
            </thead>
            <tbody>
              {EVENTS.map((e) => (
                <tr key={e.key} className="border-b border-border/60">
                  <td className="py-2.5 pr-2">
                    <div className="font-semibold">{e.label}</div>
                    <div className="text-xs text-muted-foreground">{e.help}</div>
                  </td>
                  {visibleChannels.map((ch) => (
                    <td key={ch} className="px-3 text-center">
                      <input
                        type="checkbox"
                        className="h-5 w-5 accent-[#A31F24]"
                        checked={prefs[e.key]?.[ch] ?? false}
                        disabled={!supported}
                        onChange={(ev) => setPrefs((p) => ({ ...p, [e.key]: { ...p[e.key], [ch]: ev.target.checked } }))}
                        aria-label={`${e.label}: ${ch}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
        <div className="mt-4">
          <Btn loading={saving} disabled={!supported} onClick={savePrefs}>
            Save notification choices
          </Btn>
        </div>
      </Card>

      <RemindersCard mode="channels" />

      <Card
        title="Recent reminders"
        actions={
          <Btn size="sm" variant="secondary" loading={running} onClick={runReminders}>
            Check &amp; send now
          </Btn>
        }
      >
        {logs.unavailable ? (
          <p className="text-sm text-muted-foreground">Reminder log isn’t available on the server yet.</p>
        ) : logList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reminders have been sent yet.</p>
        ) : (
          <ScrollTable>
            <table className="w-full text-xs min-w-[28rem]">
              <tbody>
                {logList.map((l, i) => (
                  <tr key={l.id ?? i} className="border-b border-border/60">
                    <td className="py-1.5 pr-2 whitespace-nowrap">{fmtDateTime(l.sentAt || l.createdAt)}</td>
                    <td className="py-1.5 pr-2 capitalize">{String(l.entityType || l.type || '').replace('_', ' ')}</td>
                    <td className="py-1.5 pr-2 capitalize">{l.channel}</td>
                    <td className="py-1.5 pr-2 capitalize">{l.recipientRole}</td>
                    <td className="py-1.5">{l.status}{l.reason ? ` — ${l.reason}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </Card>
    </div>
  );
}


