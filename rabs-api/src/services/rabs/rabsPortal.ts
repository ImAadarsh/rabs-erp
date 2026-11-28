/** Customer portal: OTP login + scoped job/quote/order/slot/PDF views. Separate from staff JWT. */
import jwt from 'jsonwebtoken';
import { AppDataSource } from '@config/data-source.js';
import { env } from '@config/env.js';
import {
  RabsCustomer, RabsJob, RabsQuote, RabsQuoteLine, RabsInvoice, RabsPayment, RabsAppointment, RabsRoom, RabsMeasurement,
  type ShippingStatus
} from '@entities/rabs/RabsEntities.js';
import { addTimeline, bad, conflict, ensureStatuses, getSettings, notFound, recomputeJob, todayISO } from './rabsCore.js';
import { DEFAULT_SLOT_CONFIG, DEFAULT_SHIPPING_OPTIONS, PROGRESS_STEPS, deriveStatus, progressIndex } from './rabsWorkflow.js';
import { Not, In } from 'typeorm';
import { isSmtpConfigured, sendSmtpMail } from '@services/marketing/email/SmtpGmailProvider.js';
import { notifySms, notifyWhatsApp, whatsappTemplates } from './rabsNotify.js';
import { buildQuotePdfBuffer, buildInvoicePdfBuffer, resolveLetterhead, type PrintOptions } from './rabsPdf.js';
import { m2ToSqyd, round2 } from './rabsCalc.js';

type PortalAuth = { orgId: string; rabsCustomerId: string; typ: 'portal' };

const otps = new Map<string, { code: string; customerId: string; orgId: string; expires: number }>();

function normalizeIdentifier(raw: string): { phone?: string; email?: string; key: string } {
  const s = raw.trim();
  if (s.includes('@')) {
    const email = s.toLowerCase();
    return { email, key: `e:${email}` };
  }
  const phone = s.replace(/[\s\-()]/g, '');
  return { phone, key: `p:${phone}` };
}

export async function requestOtp(identifier: string) {
  const id = normalizeIdentifier(identifier);
  if (!id.phone && !id.email) throw bad('Enter the phone or email on your quotation');

  const qb = AppDataSource.getRepository(RabsCustomer).createQueryBuilder('c');
  if (id.email) qb.where('LOWER(c.email) = :email', { email: id.email });
  else qb.where("REPLACE(REPLACE(REPLACE(REPLACE(c.phone, ' ', ''), '-', ''), '(', ''), ')', '') LIKE :phone", {
    phone: `%${id.phone!.replace(/^\+44/, '0').replace(/^44/, '0')}%`
  });
  const customers = await qb.take(5).getMany();
  if (!customers.length) throw bad('We could not find an account with that phone or email. Check the details on your quote.');

  const customer = customers[0];
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const mapKey = `${customer.organizationId}:${id.key}`;
  otps.set(mapKey, { code, customerId: String(customer.id), orgId: String(customer.organizationId), expires: Date.now() + 10 * 60 * 1000 });
  otps.set(id.key, { code, customerId: String(customer.id), orgId: String(customer.organizationId), expires: Date.now() + 10 * 60 * 1000 });

  const delivery = await deliverPortalOtp(customer, id, code);
  const payload: Record<string, unknown> = {
    ok: true,
    message: delivery.message,
    channel: delivery.channel
  };
  if (env.NODE_ENV !== 'production' && !delivery.sent) payload.devCode = code;
  return payload;
}

async function deliverPortalOtp(
  customer: RabsCustomer,
  id: { phone?: string; email?: string },
  code: string
): Promise<{ sent: boolean; channel: 'email' | 'sms' | 'none'; message: string }> {
  const emailTo = (id.email || customer.email || '').trim().toLowerCase();
  const subject = 'Your RABS Interiors login code';
  const text = `Your login code is ${code}. It expires in 10 minutes. If you did not request this, ignore this email.`;
  const html = `<p>Your RABS Interiors login code is:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`;

  if (emailTo.includes('@') && isSmtpConfigured()) {
    try {
      await sendSmtpMail({ to: emailTo, subject, html, text });
      return { sent: true, channel: 'email', message: `A code has been sent to ${maskEmail(emailTo)}.` };
    } catch (e: any) {
      console.warn('[portal OTP] SMTP failed', e?.message || e);
    }
  }

  const sms = await notifySms({
    to: id.phone || customer.phone,
    body: `RABS Interiors login code: ${code}. Expires in 10 minutes.`
  });
  if (sms.sent) {
    return { sent: true, channel: 'sms', message: 'A code has been sent by SMS.' };
  }

  if (!isSmtpConfigured()) {
    return {
      sent: false,
      channel: 'none',
      message: 'Email delivery is not configured on the server. Please contact the office for access.'
    };
  }
  if (!emailTo.includes('@')) {
    return {
      sent: false,
      channel: 'none',
      message: 'No email is on file for this account. Ask the office to add your email, or sign in with the email on your quotation.'
    };
  }
  return {
    sent: false,
    channel: 'none',
    message: 'We could not send the code just now. Please try again shortly.'
  };
}

function maskEmail(email: string) {
  const [u, d] = email.split('@');
  if (!d) return '***';
  const visible = u.slice(0, Math.min(2, u.length));
  return `${visible}***@${d}`;
}

export async function verifyOtp(identifier: string, code: string) {
  const id = normalizeIdentifier(identifier);
  const entry = otps.get(id.key);
  if (!entry || entry.expires < Date.now()) throw bad('Code expired. Request a new one.');
  if (entry.code !== code.trim()) throw bad('That code is not correct.');
  otps.delete(id.key);
  otps.delete(`${entry.orgId}:${id.key}`);

  const customer = await AppDataSource.getRepository(RabsCustomer).findOne({ where: { id: entry.customerId as any } });
  if (!customer) throw notFound('Customer');

  const accessToken = jwt.sign(
    { sub: String(customer.id), orgId: String(customer.organizationId), rabsCustomerId: String(customer.id), typ: 'portal', roles: ['CUSTOMER'] } satisfies PortalAuth & { sub: string; roles: string[] },
    env.JWT_ACCESS_SECRET,
    { expiresIn: 60 * 60 * 24 * 30 }
  );

  return {
    accessToken,
    customer: {
      id: String(customer.id),
      name: customer.name,
      email: customer.email,
      phone: customer.phone
    }
  };
}

export function parsePortalAuth(req: { headers: { authorization?: string } }): PortalAuth {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw bad('Unauthorized');
  try {
    const payload = jwt.verify(header.substring(7), env.JWT_ACCESS_SECRET) as any;
    if (payload.typ !== 'portal' || !payload.rabsCustomerId || !payload.orgId) throw new Error('bad');
    return { orgId: String(payload.orgId), rabsCustomerId: String(payload.rabsCustomerId), typ: 'portal' };
  } catch {
    throw bad('Unauthorized');
  }
}

async function customerJobs(auth: PortalAuth) {
  return AppDataSource.getRepository(RabsJob).find({
    where: { organizationId: auth.orgId as any, rabsCustomerId: auth.rabsCustomerId as any },
    order: { createdAt: 'DESC' }
  });
}

async function loadOwnedJob(auth: PortalAuth, jobId: string) {
  const job = await AppDataSource.getRepository(RabsJob).findOne({ where: { id: jobId as any } });
  if (!job || String(job.organizationId) !== auth.orgId || String(job.rabsCustomerId) !== auth.rabsCustomerId) {
    throw notFound('Job');
  }
  return job;
}

export async function portalMe(auth: PortalAuth) {
  const c = await AppDataSource.getRepository(RabsCustomer).findOne({ where: { id: auth.rabsCustomerId as any } });
  if (!c || String(c.organizationId) !== auth.orgId) throw notFound('Customer');
  return { id: String(c.id), name: c.name, email: c.email, phone: c.phone };
}

export async function portalGetSlots(auth: PortalAuth) {
  const settings = await getSettings(auth.orgId);
  return { ...DEFAULT_SLOT_CONFIG, ...(settings.appointmentSlots || {}) };
}

async function jobStatusPayload(job: RabsJob) {
  const settings = await getSettings(String(job.organizationId));
  const statuses = await ensureStatuses(String(job.organizationId));
  const quote = job.acceptedQuoteId
    ? await AppDataSource.getRepository(RabsQuote).findOne({ where: { id: job.acceptedQuoteId as any } })
    : await AppDataSource.getRepository(RabsQuote).findOne({ where: { jobId: job.id as any }, order: { version: 'DESC' } });
  const invoice = await AppDataSource.getRepository(RabsInvoice).findOne({ where: { jobId: job.id as any } });

  const paymentsRows = await AppDataSource.query(
    'SELECT SUM(CASE WHEN kind = "refund" THEN -amount ELSE amount END) paid FROM rabs_payments WHERE job_id = ?',
    [job.id]
  );
  const paid = round2(Number(paymentsRows[0]?.paid || 0));
  const bookings = await AppDataSource.query(
    `SELECT id, type, DATE_FORMAT(scheduled_date, '%Y-%m-%d') scheduledDate, slot, start_time startTime, end_time endTime,
            estimated_duration_hours estimatedDurationHours, customer_availability customerAvailability, status
       FROM rabs_bookings WHERE job_id = ? AND status != 'cancelled' ORDER BY scheduled_date`,
    [job.id]
  );
  const appointments = await AppDataSource.query(
    `SELECT id, scheduled_at scheduledAt, DATE_FORMAT(preferred_day, '%Y-%m-%d') preferredDay, preferred_slot preferredSlot, slot,
            visit_stage visitStage, status, dispatched_at dispatchedAt, arrived_at arrivedAt, measured_at measuredAt, work_started_at workStartedAt, completed_at completedAt
       FROM rabs_appointments WHERE job_id = ? AND status != 'cancelled' ORDER BY id DESC`,
    [job.id]
  );
  const fitting = bookings.find((b: any) => b.type === 'fitting') || null;
  const delivery = bookings.find((b: any) => b.type === 'delivery') || null;

  const measurement = await AppDataSource.getRepository(RabsMeasurement).findOne({ where: { jobId: job.id as any }, order: { id: 'DESC' } });
  const rooms = measurement ? await AppDataSource.getRepository(RabsRoom).find({ where: { measurementId: measurement.id } }) : [];
  const totalAreaM2 = round2(rooms.reduce((s, r) => s + Number(r.areaM2 || 0), 0));
  const totalAreaSqyd = round2(rooms.reduce((s, r) => s + Number(r.areaSqyd || m2ToSqyd(r.areaM2 || 0)), 0));

  const code2 = deriveStatus({
    closed: !!job.closedAt,
    hasIssue: !!job.hasIssue,
    converted: !!job.convertedAt,
    acceptedQuote: !!job.acceptedQuoteId,
    quoteStatus: quote?.status || null,
    hasMeasurement: rooms.length > 0,
    hasAppointment: appointments.length > 0,
    depositRequired: Number(job.depositRequired || 0),
    paid,
    balance: Math.max(0, Number(job.totalAmount || 0) - paid),
    materialsStatus: job.materialsStatus || 'not_checked',
    requiresFitting: !!job.requiresFitting,
    requiresDelivery: !!job.requiresDelivery,
    fitting: fitting ? { status: fitting.status, date: String(fitting.scheduledDate).slice(0, 10) } : null,
    delivery: delivery ? { status: delivery.status, date: String(delivery.scheduledDate).slice(0, 10) } : null,
    invoiceIssued: !!invoice,
    autoClose: !!settings.autoCloseWhenPaid,
    today: todayISO()
  });

  const def = statuses.find((s) => s.code === code2) || statuses[0];
  const idx = progressIndex(code2, !!job.closedAt);
  const customer = await AppDataSource.getRepository(RabsCustomer).findOneOrFail({ where: { id: job.rabsCustomerId as any } });
  const address = [customer.addressLine1, customer.city, customer.postcode].filter(Boolean).join(', ');
  const shippingOptions = settings.shippingOptions?.length ? settings.shippingOptions : DEFAULT_SHIPPING_OPTIONS;
  const totalVal = Number(job.totalAmount || quote?.total || 0);

  return {
    id: String(job.id),
    jobNumber: job.jobNumber,
    title: job.title,
    siteAddress: job.siteAddress || address,
    areaUnit: job.areaUnit || settings.defaultAreaUnit || 'm2',
    totalAreaM2,
    totalAreaSqyd,
    sqm: totalAreaM2,
    sqyd: totalAreaSqyd,
    preferredDay: job.preferredDay,
    preferredSlot: job.preferredSlot,
    customerAvailability: job.customerAvailability,
    statusLabel: def.label,
    status: { code: def.code, label: def.label, color: def.color, textColor: def.textColor },
    progress: { index: idx, steps: PROGRESS_STEPS.map((s) => ({ key: s.key, label: s.label })) },
    money: {
      quoteTotal: totalVal,
      total: totalVal,
      depositRequired: Number(job.depositRequired || 0),
      paid,
      balance: Math.max(0, totalVal - paid),
      depositOutstanding: Math.max(0, Number(job.depositRequired || 0) - paid),
      shippingCost: Number(job.shippingCost || 0)
    },
    quote: quote
      ? {
          id: String(quote.id),
          quoteNumber: quote.quoteNumber,
          status: quote.status,
          total: Number(quote.total),
          depositRequired: Number(quote.depositRequired),
          deliveryCharge: Number(quote.deliveryCharge),
          validUntil: quote.validUntil,
          version: quote.version
        }
      : null,
    invoice: invoice
      ? {
          id: String(invoice.id),
          invoiceNumber: invoice.invoiceNumber,
          status: invoice.status,
          total: Number(invoice.total),
          paidAmount: Number(invoice.paidAmount),
          balance: Number(invoice.balance),
          issuedAt: invoice.issuedAt,
          dueDate: invoice.dueDate
        }
      : null,
    shipping: {
      requiresDelivery: !!job.requiresDelivery,
      shippingMethod: job.shippingMethod,
      shippingAddress: job.shippingAddress || job.siteAddress || address,
      shippingCost: Number(job.shippingCost || 0),
      shippingCarrier: job.shippingCarrier,
      shippingTrackingNumber: job.shippingTrackingNumber,
      shippingStatus: job.shippingStatus,
      shippedAt: job.shippedAt,
      deliveredAt: job.deliveredAt,
      shippingNotes: job.shippingNotes,
      options: shippingOptions
    },
    appointments: appointments.map((a: any) => ({
      ...a,
      id: String(a.id)
    })),
    bookings: bookings.map((b: any) => ({
      id: String(b.id),
      type: b.type,
      scheduledDate: b.scheduledDate,
      slot: b.slot,
      startTime: b.startTime,
      endTime: b.endTime,
      estimatedDurationHours: Number(b.estimatedDurationHours || 3),
      customerAvailability: b.customerAvailability,
      status: b.status
    })),
    paymentInstructions:
      settings.documentFooter ||
      'Please pay the deposit to confirm your order. Bank details are on your quotation or ask the office.'
  };
}

export async function portalListJobs(auth: PortalAuth) {
  const jobs = await customerJobs(auth);
  return Promise.all(jobs.map((j) => jobStatusPayload(j)));
}

export async function portalGetJob(auth: PortalAuth, jobId: string) {
  const job = await loadOwnedJob(auth, jobId);
  return jobStatusPayload(job);
}

export async function portalRequestAppointmentSlot(
  auth: PortalAuth,
  jobId: string,
  input: { preferredDay: string; preferredSlot: string; purpose?: string; notes?: string | null; customerAvailability?: string | null }
) {
  const job = await loadOwnedJob(auth, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  const settings = await getSettings(auth.orgId);
  const slotCfg = { ...DEFAULT_SLOT_CONFIG, ...(settings.appointmentSlots || {}) };
  if (!slotCfg.allowCustomerSlotChoice) {
    throw bad('Online slot selection is currently disabled — please contact the office.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.preferredDay) || Number.isNaN(new Date(`${input.preferredDay}T00:00:00Z`).getTime())) {
    throw bad('Choose a valid date (YYYY-MM-DD)');
  }
  const slotMatch = slotCfg.appointmentSlots.find((s) => s.key === input.preferredSlot) || slotCfg.fittingSlots.find((s) => s.key === input.preferredSlot);
  const startTime = slotMatch?.startTime || '09:00';
  const scheduledAt = new Date(`${input.preferredDay}T${startTime}:00`);

  const appt = await AppDataSource.getRepository(RabsAppointment).save(
    AppDataSource.getRepository(RabsAppointment).create({
      organizationId: auth.orgId,
      jobId: job.id,
      scheduledAt,
      preferredDay: input.preferredDay,
      preferredSlot: input.preferredSlot,
      slot: input.preferredSlot,
      durationMin: 60,
      purpose: input.purpose || 'measure',
      staffUserId: job.surveyorUserId || null,
      notes: input.notes || null,
      status: 'booked',
      visitStage: 'scheduled',
      requestedByCustomer: true,
      customerNotes: input.notes || null,
      createdBy: null
    })
  );

  await AppDataSource.getRepository(RabsJob).update(
    { id: job.id },
    {
      preferredDay: input.preferredDay,
      preferredSlot: input.preferredSlot,
      ...(input.customerAvailability !== undefined ? { customerAvailability: input.customerAvailability } : {})
    }
  );
  const ctx = { orgId: auth.orgId, userId: auth.rabsCustomerId };
  await addTimeline(ctx, String(job.id), 'appointment', `Customer requested appointment slot: ${input.preferredDay} (${input.preferredSlot})`);
  await recomputeJob(ctx, String(job.id));

  const customer = await AppDataSource.getRepository(RabsCustomer).findOne({ where: { id: auth.rabsCustomerId as any } });
  if (customer?.phone) {
    const lh = resolveLetterhead(settings);
    const tpl = whatsappTemplates.appointmentBooked({
      customerName: customer.name,
      jobNumber: job.jobNumber,
      date: input.preferredDay,
      slot: slotMatch?.label || input.preferredSlot,
      address: job.siteAddress,
      businessName: lh.businessName || undefined
    });
    await notifyWhatsApp({ to: customer.phone, ...tpl }).catch(() => undefined);
  }

  const out = await portalGetJob(auth, String(job.id));
  return { ...out, requestedAppointmentId: String(appt.id) };
}

export async function portalAcceptQuote(auth: PortalAuth, quoteId: string) {
  const q = await AppDataSource.getRepository(RabsQuote).findOne({ where: { id: quoteId as any } });
  if (!q) throw notFound('Quote');
  const job = await loadOwnedJob(auth, String(q.jobId));
  if (job.acceptedQuoteId && job.acceptedQuoteId !== q.id) throw conflict('Another quotation is already accepted');
  if (q.status === 'accepted') return portalGetJob(auth, String(job.id));
  if (!['draft', 'sent'].includes(q.status)) throw conflict(`A ${q.status} quotation cannot be accepted`);
  if (Number(q.total) <= 0) throw bad('The quotation total must be more than £0');

  const customer = await AppDataSource.getRepository(RabsCustomer).findOne({ where: { id: auth.rabsCustomerId as any } });
  await AppDataSource.getRepository(RabsQuote).update(
    { id: q.id },
    { status: 'accepted', acceptedAt: new Date(), acceptedByName: customer?.name || null, sentAt: q.sentAt ?? new Date() }
  );
  await AppDataSource.getRepository(RabsQuote).update(
    { jobId: q.jobId, id: Not(q.id), status: In(['draft', 'sent']) },
    { status: 'superseded' }
  );
  await AppDataSource.getRepository(RabsJob).update(
    { id: job.id },
    {
      acceptedQuoteId: q.id,
      depositRequired: q.depositRequired,
      ...(q.depositMode ? { depositMode: q.depositMode } : {}),
      ...(q.depositPercent !== null ? { depositPercent: q.depositPercent } : {}),
      ...(q.depositFixedAmount !== null ? { depositFixedAmount: q.depositFixedAmount } : {}),
      totalAmount: q.total,
      ...(job.shippingMethod === null && Number(job.shippingCost || 0) === 0 ? { shippingCost: Number(q.deliveryCharge || 0) } : {})
    }
  );
  const ctx = { orgId: String(job.organizationId), userId: auth.rabsCustomerId };
  await addTimeline(ctx, String(job.id), 'accepted', `Quotation ${q.quoteNumber} accepted by customer via portal`);
  await recomputeJob(ctx, String(job.id));

  if (customer?.phone) {
    const settings = await getSettings(auth.orgId);
    const lh = resolveLetterhead(settings);
    const tpl = whatsappTemplates.quoteAccepted({
      customerName: customer.name,
      quoteNumber: q.quoteNumber,
      jobNumber: job.jobNumber,
      depositRequired: Number(q.depositRequired),
      businessName: lh.businessName || undefined
    });
    await notifyWhatsApp({ to: customer.phone, ...tpl }).catch(() => undefined);
  }

  return portalGetJob(auth, String(job.id));
}

export async function portalDeclineQuote(auth: PortalAuth, quoteId: string) {
  const q = await AppDataSource.getRepository(RabsQuote).findOne({ where: { id: quoteId as any } });
  if (!q) throw notFound('Quote');
  const job = await loadOwnedJob(auth, String(q.jobId));
  if (q.status === 'accepted') throw conflict('This quotation is already accepted');
  await AppDataSource.getRepository(RabsQuote).update({ id: q.id }, { status: 'declined' });
  const ctx = { orgId: String(job.organizationId), userId: auth.rabsCustomerId };
  await addTimeline(ctx, String(job.id), 'quote', `Quotation ${q.quoteNumber} declined by customer via portal`);
  await recomputeJob(ctx, String(job.id));
  return portalGetJob(auth, String(job.id));
}

// ---- Portal Orders & Shipping -----------------------------------------------------

async function orderDetailPayload(job: RabsJob) {
  const base = await jobStatusPayload(job);
  const quoteId = job.acceptedQuoteId || base.quote?.id;
  const rawLines = quoteId
    ? await AppDataSource.getRepository(RabsQuoteLine).find({ where: { quoteId: quoteId as any }, order: { sortOrder: 'ASC', id: 'ASC' } })
    : [];
  const payments = await AppDataSource.getRepository(RabsPayment).find({ where: { jobId: job.id as any }, order: { paidAt: 'ASC' } });
  return {
    ...base,
    items: rawLines.map((l) => ({
      id: String(l.id),
      roomName: l.roomName,
      lineType: l.lineType,
      description: l.description,
      qty: Number(l.qty),
      unit: l.unit,
      unitPrice: Number(l.unitPrice),
      lineTotal: Number(l.lineTotal)
    })),
    payments: payments.map((p) => ({
      id: String(p.id),
      kind: p.kind,
      method: p.method,
      amount: Number(p.amount),
      paidAt: p.paidAt,
      reference: p.reference
    }))
  };
}

export async function portalListOrders(auth: PortalAuth) {
  const jobs = await customerJobs(auth);
  return Promise.all(jobs.map((j) => orderDetailPayload(j)));
}

export async function portalGetOrder(auth: PortalAuth, jobId: string) {
  const job = await loadOwnedJob(auth, jobId);
  return orderDetailPayload(job);
}

export async function portalUpdateShipping(
  auth: PortalAuth,
  jobId: string,
  input: { shippingAddress?: string | null; shippingMethod?: string | null; shippingNotes?: string | null }
) {
  const job = await loadOwnedJob(auth, jobId);
  if (job.closedAt) throw conflict('This order is closed');
  const lockedStatuses: ShippingStatus[] = ['dispatched', 'in_transit', 'out_for_delivery', 'delivered'];
  if (lockedStatuses.includes(job.shippingStatus)) {
    throw conflict(`Shipping details cannot be changed once status is ${job.shippingStatus}`);
  }
  const settings = await getSettings(auth.orgId);
  const options = settings.shippingOptions?.length ? settings.shippingOptions : DEFAULT_SHIPPING_OPTIONS;

  const patch: Partial<RabsJob> = {};
  if (input.shippingAddress !== undefined) patch.shippingAddress = input.shippingAddress?.trim() || null;
  if (input.shippingNotes !== undefined) patch.shippingNotes = input.shippingNotes?.trim() || null;
  if (input.shippingMethod !== undefined) {
    const method = input.shippingMethod?.trim() || null;
    if (method) {
      const opt = options.find((o) => o.code.toLowerCase() === method.toLowerCase());
      if (!opt) throw bad(`Unknown shipping method "${method}"`);
      patch.shippingMethod = opt.code;
      patch.shippingCost = round2(opt.cost);
      patch.requiresDelivery = opt.code !== 'collection';
      if (job.shippingStatus === 'not_required' && opt.code !== 'collection') patch.shippingStatus = 'pending';
    } else {
      patch.shippingMethod = null;
    }
  }

  await AppDataSource.getRepository(RabsJob).update({ id: job.id }, patch);

  if (patch.shippingCost !== undefined) {
    const [latest] = await AppDataSource.getRepository(RabsQuote).find({ where: { jobId: job.id as any }, order: { id: 'DESC' }, take: 1 });
    if (latest && latest.status === 'draft') {
      const { quoteTotals, depositRequired } = await import('./rabsCalc.js');
      const lines = await AppDataSource.getRepository(RabsQuoteLine).find({ where: { quoteId: latest.id } });
      const t = quoteTotals({
        lines,
        discountType: latest.discountType,
        discountValue: latest.discountValue,
        deliveryCharge: patch.shippingCost,
        vatRate: latest.vatRate
      });
      const dep = depositRequired(t.total, {
        depositMode: latest.depositMode ?? settings.depositMode,
        depositPercent: Number(latest.depositPercent ?? settings.depositPercent),
        depositFixedAmount: Number(latest.depositFixedAmount ?? settings.depositFixedAmount),
        depositMinAmount: Number(settings.depositMinAmount || 0)
      });
      await AppDataSource.getRepository(RabsQuote).update(
        { id: latest.id },
        {
          deliveryCharge: t.deliveryCharge,
          netTotal: t.netTotal,
          vatAmount: t.vatAmount,
          total: t.total,
          depositRequired: dep
        }
      );
    }
  }

  const ctx = { orgId: auth.orgId, userId: auth.rabsCustomerId };
  await addTimeline(
    ctx,
    String(job.id),
    'shipping',
    `Customer updated delivery details${patch.shippingMethod ? ` (${patch.shippingMethod})` : ''}`
  );
  await recomputeJob(ctx, String(job.id));
  const fresh = await loadOwnedJob(auth, jobId);
  return orderDetailPayload(fresh);
}

// ---- Portal PDF Downloads -----------------------------------------------------

export async function portalQuotePdf(auth: PortalAuth, quoteId: string, opts?: PrintOptions) {
  const q = await AppDataSource.getRepository(RabsQuote).findOne({ where: { id: quoteId as any } });
  if (!q) throw notFound('Quote');
  await loadOwnedJob(auth, String(q.jobId));
  return buildQuotePdfBuffer(auth.orgId, String(q.id), opts);
}

export async function portalInvoicePdf(auth: PortalAuth, jobId: string, opts?: PrintOptions) {
  const job = await loadOwnedJob(auth, jobId);
  return buildInvoicePdfBuffer(auth.orgId, String(job.id), opts);
}
