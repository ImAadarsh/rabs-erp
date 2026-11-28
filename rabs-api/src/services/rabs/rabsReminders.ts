import { AppDataSource } from '@config/data-source.js';
import { RabsReminderLog, type ReminderSettings } from '@entities/rabs/RabsEntities.js';
import { getSettings } from './rabsCore.js';
import { DEFAULT_REMINDER_SETTINGS, SLOT_TIME_DEFAULTS } from './rabsWorkflow.js';
import { notifyEmail, notifyWhatsApp, notifySms, whatsappTemplates } from './rabsNotify.js';

interface RecipientTarget {
  role: 'admin' | 'assignee' | 'customer';
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}

export function resolveReminderSettings(raw: Partial<ReminderSettings> | null | undefined): ReminderSettings {
  const r = raw || {};
  return {
    enabled: r.enabled ?? DEFAULT_REMINDER_SETTINGS.enabled,
    leadHours: Array.isArray(r.leadHours) && r.leadHours.length
      ? [...new Set(r.leadHours.map(Number).filter((h) => Number.isFinite(h) && h > 0 && h <= 720))].sort((a, b) => b - a)
      : [...DEFAULT_REMINDER_SETTINGS.leadHours],
    notifyAdmin: r.notifyAdmin ?? DEFAULT_REMINDER_SETTINGS.notifyAdmin,
    notifyAssignee: r.notifyAssignee ?? DEFAULT_REMINDER_SETTINGS.notifyAssignee,
    notifyCustomer: r.notifyCustomer ?? DEFAULT_REMINDER_SETTINGS.notifyCustomer,
    adminEmails: Array.isArray(r.adminEmails) ? r.adminEmails.map((s) => String(s).trim()).filter(Boolean) : [],
    channels: {
      email: r.channels?.email ?? DEFAULT_REMINDER_SETTINGS.channels.email,
      whatsapp: r.channels?.whatsapp ?? DEFAULT_REMINDER_SETTINGS.channels.whatsapp,
      sms: r.channels?.sms ?? DEFAULT_REMINDER_SETTINGS.channels.sms
    },
    types: {
      appointment: r.types?.appointment ?? DEFAULT_REMINDER_SETTINGS.types.appointment,
      fitting: r.types?.fitting ?? DEFAULT_REMINDER_SETTINGS.types.fitting,
      delivery: r.types?.delivery ?? DEFAULT_REMINDER_SETTINGS.types.delivery,
      paymentDue: r.types?.paymentDue ?? DEFAULT_REMINDER_SETTINGS.types.paymentDue
    }
  };
}

async function claimDedupeSlot(params: {
  orgId: string;
  jobId: string;
  entityType: 'appointment' | 'booking' | 'payment';
  entityId: string;
  leadKey: string;
  recipientRole: 'admin' | 'assignee' | 'customer';
  recipientId: string;
  channel: 'email' | 'whatsapp' | 'sms';
  targetAddress: string | null;
  scheduledFor: Date;
}): Promise<boolean> {
  const res: any = await AppDataSource.query(
    `INSERT IGNORE INTO rabs_reminder_logs
       (organization_id, job_id, entity_type, entity_id, lead_key, recipient_role, recipient_id, channel, target_address, scheduled_for, status, sent_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', NOW())`,
    [
      params.orgId,
      params.jobId,
      params.entityType,
      params.entityId,
      params.leadKey,
      params.recipientRole,
      params.recipientId,
      params.channel,
      params.targetAddress,
      params.scheduledFor
    ]
  );
  return Number(res?.affectedRows || 0) > 0;
}

async function updateDedupeResult(params: {
  orgId: string;
  entityType: 'appointment' | 'booking' | 'payment';
  entityId: string;
  leadKey: string;
  recipientRole: 'admin' | 'assignee' | 'customer';
  recipientId: string;
  channel: 'email' | 'whatsapp' | 'sms';
  status: 'sent' | 'skipped' | 'failed';
  reason?: string;
}) {
  await AppDataSource.query(
    `UPDATE rabs_reminder_logs
        SET status = ?, reason = ?, sent_at = NOW()
      WHERE organization_id = ? AND entity_type = ? AND entity_id = ? AND lead_key = ? AND recipient_role = ? AND recipient_id = ? AND channel = ?`,
    [
      params.status,
      params.reason ? params.reason.slice(0, 250) : null,
      params.orgId,
      params.entityType,
      params.entityId,
      params.leadKey,
      params.recipientRole,
      params.recipientId,
      params.channel
    ]
  );
}

function buildBookingTargetDate(scheduledDate: string, startTime: string | null, slot: string | null): Date {
  const dateStr = String(scheduledDate).slice(0, 10);
  const timeStr = startTime || SLOT_TIME_DEFAULTS[String(slot || '')]?.startTime || '08:30';
  const [hh, mm] = timeStr.split(':').map((x) => Number(x || 0));
  const d = new Date(`${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00`);
  return Number.isNaN(d.getTime()) ? new Date(`${dateStr}T09:00:00`) : d;
}

async function getAdminRecipients(orgId: string, cfg: ReminderSettings): Promise<RecipientTarget[]> {
  if (!cfg.notifyAdmin) return [];
  const list: RecipientTarget[] = [];
  const seenEmails = new Set<string>();

  for (const em of cfg.adminEmails) {
    const low = em.toLowerCase();
    if (!low.includes('@') || seenEmails.has(low)) continue;
    seenEmails.add(low);
    list.push({ role: 'admin', id: `email:${low}`, name: 'Admin', email: em, phone: null });
  }

  const users: Array<{ id: string; full_name: string | null; email: string | null; phone: string | null }> = await AppDataSource.query(
    `SELECT DISTINCT u.id, TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS full_name, u.email, u.phone
       FROM users u
       JOIN role_assignments ra ON ra.user_id = u.id
       JOIN roles r ON r.id = ra.role_id
      WHERE u.organization_id = ? AND u.deleted_at IS NULL AND u.status = 'active'
        AND UPPER(r.code) IN ('ADMIN', 'SUPER_ADMIN')
      LIMIT 10`,
    [orgId]
  );

  for (const u of users) {
    const low = String(u.email || '').toLowerCase();
    if (low && seenEmails.has(low)) continue;
    if (low) seenEmails.add(low);
    list.push({
      role: 'admin',
      id: `user:${u.id}`,
      name: u.full_name || 'Admin',
      email: u.email || null,
      phone: u.phone || null
    });
  }
  return list;
}

async function dispatchReminder(opts: {
  orgId: string;
  jobId: string;
  entityType: 'appointment' | 'booking' | 'payment';
  entityId: string;
  leadKey: string;
  scheduledFor: Date;
  recipient: RecipientTarget;
  cfg: ReminderSettings;
  subject: string;
  html: string;
  text: string;
  waTitle: string;
  jobNumber: string;
  whenLabel: string;
  details: string;
}): Promise<{ dispatched: number; skipped: number }> {
  let dispatched = 0;
  let skipped = 0;

  // Email always when enabled (or configured)
  if (opts.cfg.channels.email && opts.recipient.email?.includes('@')) {
    const claimed = await claimDedupeSlot({
      orgId: opts.orgId,
      jobId: opts.jobId,
      entityType: opts.entityType,
      entityId: opts.entityId,
      leadKey: opts.leadKey,
      recipientRole: opts.recipient.role,
      recipientId: opts.recipient.id,
      channel: 'email',
      targetAddress: opts.recipient.email,
      scheduledFor: opts.scheduledFor
    });
    if (claimed) {
      const r = await notifyEmail({ to: opts.recipient.email, subject: opts.subject, html: opts.html, text: opts.text });
      if (r.sent) {
        dispatched++;
      } else {
        skipped++;
        await updateDedupeResult({
          orgId: opts.orgId,
          entityType: opts.entityType,
          entityId: opts.entityId,
          leadKey: opts.leadKey,
          recipientRole: opts.recipient.role,
          recipientId: opts.recipient.id,
          channel: 'email',
          status: r.reason?.includes('not configured') ? 'skipped' : 'failed',
          reason: r.reason
        });
      }
    }
  }

  // WhatsApp if enabled & phone available
  if (opts.cfg.channels.whatsapp && opts.recipient.phone) {
    const claimed = await claimDedupeSlot({
      orgId: opts.orgId,
      jobId: opts.jobId,
      entityType: opts.entityType,
      entityId: opts.entityId,
      leadKey: opts.leadKey,
      recipientRole: opts.recipient.role,
      recipientId: opts.recipient.id,
      channel: 'whatsapp',
      targetAddress: opts.recipient.phone,
      scheduledFor: opts.scheduledFor
    });
    if (claimed) {
      const tpl = whatsappTemplates.reminder({
        recipientName: opts.recipient.name,
        title: opts.waTitle,
        jobNumber: opts.jobNumber,
        whenLabel: opts.whenLabel,
        details: opts.details
      });
      const r = await notifyWhatsApp({
        to: opts.recipient.phone,
        body: tpl.body,
        templateName: tpl.templateName,
        templateParams: tpl.templateParams
      });
      if (r.sent) {
        dispatched++;
      } else {
        skipped++;
        await updateDedupeResult({
          orgId: opts.orgId,
          entityType: opts.entityType,
          entityId: opts.entityId,
          leadKey: opts.leadKey,
          recipientRole: opts.recipient.role,
          recipientId: opts.recipient.id,
          channel: 'whatsapp',
          status: r.configured ? 'failed' : 'skipped',
          reason: r.reason
        });
      }
    }
  }

  // SMS if enabled & phone available
  if (opts.cfg.channels.sms && opts.recipient.phone) {
    const claimed = await claimDedupeSlot({
      orgId: opts.orgId,
      jobId: opts.jobId,
      entityType: opts.entityType,
      entityId: opts.entityId,
      leadKey: opts.leadKey,
      recipientRole: opts.recipient.role,
      recipientId: opts.recipient.id,
      channel: 'sms',
      targetAddress: opts.recipient.phone,
      scheduledFor: opts.scheduledFor
    });
    if (claimed) {
      const r = await notifySms({
        to: opts.recipient.phone,
        body: `Reminder (${opts.jobNumber}): ${opts.waTitle} - ${opts.whenLabel}`
      });
      if (r.sent) {
        dispatched++;
      } else {
        skipped++;
        await updateDedupeResult({
          orgId: opts.orgId,
          entityType: opts.entityType,
          entityId: opts.entityId,
          leadKey: opts.leadKey,
          recipientRole: opts.recipient.role,
          recipientId: opts.recipient.id,
          channel: 'sms',
          status: r.reason?.includes('not configured') ? 'skipped' : 'failed',
          reason: r.reason
        });
      }
    }
  }

  return { dispatched, skipped };
}

function matchingLeads(targetAt: Date, now: Date, leadHours: number[]): string[] {
  const diffMs = targetAt.getTime() - now.getTime();
  // Fire within [0, leadH hours] (plus 15m grace after start if missed)
  if (diffMs < -15 * 60 * 1000) return [];
  const diffHours = diffMs / (3600 * 1000);
  // Pick all lead windows where diffHours <= h; deduplication guarantees each fires once per window
  return leadHours.filter((h) => diffHours <= h).map((h) => `${h}h`);
}

export async function runRabsReminderTick(
  onlyOrgId?: string,
  opts: { dryRun?: boolean } = {}
): Promise<{ orgs: number; checked: number; dispatched: number; skipped: number; dryRun?: boolean }> {
  const orgRows: Array<{ organization_id: string }> = onlyOrgId
    ? [{ organization_id: onlyOrgId }]
    : await AppDataSource.query('SELECT organization_id FROM rabs_settings');

  const now = new Date();
  let totalChecked = 0;
  let totalDispatched = 0;
  let totalSkipped = 0;

  for (const row of orgRows) {
    const orgId = String(row.organization_id);
    const settings = await getSettings(orgId);
    const cfg = resolveReminderSettings(settings.reminderSettings);
    if (!cfg.enabled || !cfg.leadHours.length) continue;

    const admins = await getAdminRecipients(orgId, cfg);
    const maxLeadMs = Math.max(...cfg.leadHours) * 3600 * 1000;
    const horizon = new Date(now.getTime() + maxLeadMs + 3600 * 1000);

    // 1. Appointments
    if (cfg.types.appointment) {
      const appts: Array<any> = await AppDataSource.query(
        `SELECT a.id, a.job_id, a.scheduled_at, a.preferred_slot, a.slot, a.purpose, a.staff_user_id,
                j.job_number, j.site_address,
                c.id AS cust_id, c.name AS cust_name, c.email AS cust_email, c.phone AS cust_phone,
                TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS staff_name,
                u.email AS staff_email, u.phone AS staff_phone
           FROM rabs_appointments a
           JOIN rabs_jobs j ON j.id = a.job_id
           JOIN rabs_customers c ON c.id = j.rabs_customer_id
           LEFT JOIN users u ON u.id = a.staff_user_id
          WHERE a.organization_id = ? AND a.status = 'booked'
            AND a.visit_stage NOT IN ('completed', 'cancelled')
            AND j.closed_at IS NULL
            AND a.scheduled_at BETWEEN DATE_SUB(?, INTERVAL 15 MINUTE) AND ?`,
        [orgId, now, horizon]
      );
      for (const a of appts) {
        totalChecked++;
        const scheduledFor = new Date(a.scheduled_at);
        const leads = matchingLeads(scheduledFor, now, cfg.leadHours);
        if (!leads.length) continue;
        const whenLabel = `${scheduledFor.toISOString().slice(0, 16).replace('T', ' ')}${a.slot || a.preferred_slot ? ` (${a.slot || a.preferred_slot})` : ''}`;
        const recipients: RecipientTarget[] = [...admins];
        if (cfg.notifyAssignee && a.staff_user_id) {
          recipients.push({
            role: 'assignee',
            id: `user:${a.staff_user_id}`,
            name: a.staff_name || 'Surveyor',
            email: a.staff_email || null,
            phone: a.staff_phone || null
          });
        }
        if (cfg.notifyCustomer && a.cust_id) {
          recipients.push({
            role: 'customer',
            id: `cust:${a.cust_id}`,
            name: a.cust_name || 'Customer',
            email: a.cust_email || null,
            phone: a.cust_phone || null
          });
        }
        if (opts.dryRun) continue;
        for (const leadKey of leads) {
          for (const rec of recipients) {
            const r = await dispatchReminder({
              orgId,
              jobId: String(a.job_id),
              entityType: 'appointment',
              entityId: String(a.id),
              leadKey,
              scheduledFor,
              recipient: rec,
              cfg,
              subject: `Appointment Reminder (${leadKey}): ${a.job_number}`,
              html: `<p>Hi ${rec.name},</p><p>Reminder for appointment on job <b>${a.job_number}</b> (${a.purpose || 'measure'}) scheduled for <b>${whenLabel}</b>.</p><p>Customer: ${a.cust_name}<br/>Address: ${a.site_address || '—'}</p>`,
              text: `Reminder: Appointment for ${a.job_number} at ${whenLabel}. Address: ${a.site_address || '—'}`,
              waTitle: `Appointment (${a.purpose || 'measure'})`,
              jobNumber: a.job_number,
              whenLabel,
              details: `Address: ${a.site_address || '—'}`
            });
            totalDispatched += r.dispatched;
            totalSkipped += r.skipped;
          }
        }
      }
    }

    // 2. Fittings & Deliveries (rabs_bookings)
    if (cfg.types.fitting || cfg.types.delivery) {
      const typesAllowed: string[] = [];
      if (cfg.types.fitting) typesAllowed.push('fitting');
      if (cfg.types.delivery) typesAllowed.push('delivery');
      const placeholders = typesAllowed.map(() => '?').join(',');
      const bookings: Array<any> = await AppDataSource.query(
        `SELECT b.id, b.job_id, b.type, DATE_FORMAT(b.scheduled_date, '%Y-%m-%d') AS scheduled_date,
                b.slot, b.start_time, b.end_time, b.estimated_duration_hours, b.staff_user_id,
                j.job_number, j.site_address, j.shipping_address,
                c.id AS cust_id, c.name AS cust_name, c.email AS cust_email, c.phone AS cust_phone,
                TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS staff_name,
                u.email AS staff_email, u.phone AS staff_phone
           FROM rabs_bookings b
           JOIN rabs_jobs j ON j.id = b.job_id
           JOIN rabs_customers c ON c.id = j.rabs_customer_id
           LEFT JOIN users u ON u.id = b.staff_user_id
          WHERE b.organization_id = ? AND b.status IN ('booked', 'in_progress')
            AND b.type IN (${placeholders})
            AND j.closed_at IS NULL
            AND b.scheduled_date BETWEEN DATE_SUB(CURDATE(), INTERVAL 1 DAY) AND DATE_ADD(CURDATE(), INTERVAL 31 DAY)`,
        [orgId, ...typesAllowed]
      );
      for (const b of bookings) {
        totalChecked++;
        const scheduledFor = buildBookingTargetDate(String(b.scheduled_date), b.start_time, b.slot);
        const leads = matchingLeads(scheduledFor, now, cfg.leadHours);
        if (!leads.length) continue;
        const win = b.start_time && b.end_time ? `${b.start_time}–${b.end_time}` : b.start_time || b.slot;
        const whenLabel = `${String(b.scheduled_date).slice(0, 10)} (${win})`;
        const addr = b.type === 'delivery' ? b.shipping_address || b.site_address || '—' : b.site_address || '—';
        const kindLabel = b.type === 'delivery' ? 'Delivery' : 'Fitting';

        const recipients: RecipientTarget[] = [...admins];
        if (cfg.notifyAssignee && b.staff_user_id) {
          recipients.push({
            role: 'assignee',
            id: `user:${b.staff_user_id}`,
            name: b.staff_name || (b.type === 'delivery' ? 'Driver' : 'Fitter'),
            email: b.staff_email || null,
            phone: b.staff_phone || null
          });
        }
        if (cfg.notifyCustomer && b.cust_id) {
          recipients.push({
            role: 'customer',
            id: `cust:${b.cust_id}`,
            name: b.cust_name || 'Customer',
            email: b.cust_email || null,
            phone: b.cust_phone || null
          });
        }
        if (opts.dryRun) continue;
        for (const leadKey of leads) {
          for (const rec of recipients) {
            const r = await dispatchReminder({
              orgId,
              jobId: String(b.job_id),
              entityType: 'booking',
              entityId: String(b.id),
              leadKey,
              scheduledFor,
              recipient: rec,
              cfg,
              subject: `${kindLabel} Reminder (${leadKey}): ${b.job_number}`,
              html: `<p>Hi ${rec.name},</p><p>Reminder: <b>${kindLabel}</b> for job <b>${b.job_number}</b> is scheduled on <b>${whenLabel}</b>.</p><p>Customer: ${b.cust_name}<br/>Address: ${addr}</p>`,
              text: `Reminder: ${kindLabel} for ${b.job_number} on ${whenLabel}. Address: ${addr}`,
              waTitle: `${kindLabel} Scheduled`,
              jobNumber: b.job_number,
              whenLabel,
              details: `Address: ${addr}`
            });
            totalDispatched += r.dispatched;
            totalSkipped += r.skipped;
          }
        }
      }
    }

    // 3. Payment due dates
    if (cfg.types.paymentDue) {
      const dues: Array<any> = await AppDataSource.query(
        `SELECT j.id AS job_id, j.job_number, j.balance_due, j.deposit_required, j.paid_amount, j.surveyor_user_id,
                DATE_FORMAT(COALESCE(j.payment_due_date, inv.due_date), '%Y-%m-%d') AS due_date,
                c.id AS cust_id, c.name AS cust_name, c.email AS cust_email, c.phone AS cust_phone,
                TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS staff_name,
                u.email AS staff_email, u.phone AS staff_phone
           FROM rabs_jobs j
           JOIN rabs_customers c ON c.id = j.rabs_customer_id
           LEFT JOIN rabs_invoices inv ON inv.job_id = j.id
           LEFT JOIN users u ON u.id = j.surveyor_user_id
          WHERE j.organization_id = ? AND j.closed_at IS NULL AND j.balance_due > 0.005
            AND COALESCE(j.payment_due_date, inv.due_date) IS NOT NULL
            AND COALESCE(j.payment_due_date, inv.due_date) BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 31 DAY)`,
        [orgId]
      );
      for (const d of dues) {
        totalChecked++;
        const dueStr = String(d.due_date).slice(0, 10);
        const scheduledFor = new Date(`${dueStr}T09:00:00`);
        const leads = matchingLeads(scheduledFor, now, cfg.leadHours);
        if (!leads.length) continue;
        const bal = Number(d.balance_due || 0).toFixed(2);
        const recipients: RecipientTarget[] = [...admins];
        if (cfg.notifyAssignee && d.surveyor_user_id) {
          recipients.push({
            role: 'assignee',
            id: `user:${d.surveyor_user_id}`,
            name: d.staff_name || 'Staff',
            email: d.staff_email || null,
            phone: d.staff_phone || null
          });
        }
        if (cfg.notifyCustomer && d.cust_id) {
          recipients.push({
            role: 'customer',
            id: `cust:${d.cust_id}`,
            name: d.cust_name || 'Customer',
            email: d.cust_email || null,
            phone: d.cust_phone || null
          });
        }
        if (opts.dryRun) continue;
        for (const leadKey of leads) {
          for (const rec of recipients) {
            const r = await dispatchReminder({
              orgId,
              jobId: String(d.job_id),
              entityType: 'payment',
              entityId: String(d.job_id),
              leadKey,
              scheduledFor,
              recipient: rec,
              cfg,
              subject: `Payment Due Reminder (${leadKey}): ${d.job_number} (£${bal})`,
              html: `<p>Hi ${rec.name},</p><p>Payment of <b>£${bal}</b> for job <b>${d.job_number}</b> (${d.cust_name}) is due on <b>${dueStr}</b>.</p>`,
              text: `Payment due reminder: £${bal} for job ${d.job_number} due on ${dueStr}.`,
              waTitle: `Payment Due (£${bal})`,
              jobNumber: d.job_number,
              whenLabel: `Due ${dueStr}`,
              details: `Outstanding balance: £${bal}`
            });
            totalDispatched += r.dispatched;
            totalSkipped += r.skipped;
          }
        }
      }
    }
  }

  return { orgs: orgRows.length, checked: totalChecked, dispatched: totalDispatched, skipped: totalSkipped, ...(opts.dryRun ? { dryRun: true } : {}) };
}

export async function listReminderLogs(orgId: string, opts: { jobId?: string; limit?: number } = {}) {
  const limit = Math.min(200, Math.max(1, Number(opts.limit || 50)));
  const where = opts.jobId ? { organizationId: orgId, jobId: opts.jobId } : { organizationId: orgId };
  return AppDataSource.getRepository(RabsReminderLog).find({
    where,
    order: { sentAt: 'DESC', id: 'DESC' },
    take: limit
  });
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

export function startRabsReminderCron() {
  if (timer) return;
  const exec = async () => {
    if (running) return;
    running = true;
    try {
      await runRabsReminderTick();
    } catch (e: any) {
      console.warn('[rabsReminders] tick failed:', e?.message || e);
    } finally {
      running = false;
    }
  };
  setTimeout(() => void exec(), 30_000).unref();
  timer = setInterval(() => void exec(), 5 * 60 * 1000);
  timer.unref();
}
