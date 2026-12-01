import { In } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import {
  RabsCustomer, RabsJob, RabsAppointment, RabsMeasurement, RabsRoom, RabsRoomCategory, RabsRoomAccessory, RabsProduct, RabsFile, RabsQuote,
  type AreaUnit, type VisitStage
} from '@entities/rabs/RabsEntities.js';
import {
  Ctx, bad, conflict, notFound, loadJob, nextNumber, addTimeline, recomputeJob, storeFile, removeStoredFile, requireCap, isOfficeUser,
  ensureRoomCategories, getSettings
} from './rabsCore.js';
import { ftInToMetres, roomDimensions, productQuantity, accessoryQuantity, areaFromInput, type RoomDims, round2, round3 } from './rabsCalc.js';
import { refreshDraftFromMeasurement } from './rabsQuotes.js';
import { resolveLetterhead } from './rabsPdf.js';

const R = {
  customers: () => AppDataSource.getRepository(RabsCustomer),
  jobs: () => AppDataSource.getRepository(RabsJob),
  appts: () => AppDataSource.getRepository(RabsAppointment),
  meas: () => AppDataSource.getRepository(RabsMeasurement),
  rooms: () => AppDataSource.getRepository(RabsRoom),
  roomCats: () => AppDataSource.getRepository(RabsRoomCategory),
  acc: () => AppDataSource.getRepository(RabsRoomAccessory),
  products: () => AppDataSource.getRepository(RabsProduct),
  files: () => AppDataSource.getRepository(RabsFile),
  quotes: () => AppDataSource.getRepository(RabsQuote)
};

export function customerAddress(c: Pick<RabsCustomer, 'addressLine1' | 'addressLine2' | 'city' | 'postcode'>) {
  return [c.addressLine1, c.addressLine2, c.city, c.postcode].filter(Boolean).join(', ');
}

export function decorateRoom(r: RabsRoom) {
  return {
    ...r,
    sqm: r.areaM2,
    sqyd: r.areaSqyd
  };
}

// ---- Customers / enquiries -----------------------------------------------

export interface CustomerInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  postcode?: string | null;
  source?: string | null;
  notes?: string | null;
}

function normPhone(p?: string | null) {
  return p ? p.replace(/[^\d+]/g, '') : null;
}

/** Mirror into the core ERP customers table so the customer also appears in CRM/Orders. */
async function linkCoreCustomer(ctx: Ctx, c: RabsCustomer) {
  const [first, ...rest] = c.name.trim().split(/\s+/);
  const r = await AppDataSource.query(
    `INSERT INTO customers (organization_id, customer_number, email, phone, first_name, last_name, customer_type, notes, status)
     VALUES (?, ?, ?, ?, ?, ?, 'individual', ?, 'active')`,
    [ctx.orgId, `RABS-C${c.id}`, c.email, c.phone, first.slice(0, 100), rest.join(' ').slice(0, 100) || null, 'Created from RABS workflow']
  );
  const customerId = String(r.insertId);
  if (c.addressLine1 && c.city && c.postcode) {
    await AppDataSource.query(
      `INSERT INTO customer_addresses (customer_id, address_type, address_line1, address_line2, city, postal_code, country_code)
       VALUES (?, 'both', ?, ?, ?, ?, 'GB')`,
      [customerId, c.addressLine1, c.addressLine2, c.city, c.postcode]
    ).catch(() => undefined);
  }
  await R.customers().update({ id: c.id }, { customerId });
}

export async function findDuplicateCustomers(ctx: Ctx, phone?: string | null, email?: string | null) {
  requireCap(ctx, 'customers');
  const p = normPhone(phone);
  if (!p && !email) return [];
  const qb = R.customers().createQueryBuilder('c').where('c.organizationId = :org', { org: ctx.orgId });
  qb.andWhere(
    '(' + [p ? "REPLACE(REPLACE(c.phone,' ',''),'-','') = :p" : null, email ? 'c.email = :e' : null].filter(Boolean).join(' OR ') + ')',
    { p, e: email }
  );
  const found = await qb.limit(5).getMany();
  if (!found.length) return [];
  const jobs: Array<{ cid: string; id: string; jobNumber: string }> = await AppDataSource.query(
    'SELECT rabs_customer_id cid, id, job_number jobNumber FROM rabs_jobs WHERE rabs_customer_id IN (?) ORDER BY id DESC',
    [found.map((c) => c.id)]
  );
  return found.map((c) => {
    const j = jobs.find((x) => String(x.cid) === c.id);
    return { ...c, jobId: j ? String(j.id) : null, jobNumber: j?.jobNumber ?? null };
  });
}

export async function createCustomer(ctx: Ctx, input: CustomerInput) {
  requireCap(ctx, 'customers');
  const c = await R.customers().save(
    R.customers().create({
      organizationId: ctx.orgId,
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      email: input.email?.trim().toLowerCase() || null,
      addressLine1: input.addressLine1?.trim() || null,
      addressLine2: input.addressLine2?.trim() || null,
      city: input.city?.trim() || null,
      postcode: input.postcode?.trim().toUpperCase() || null,
      source: input.source || null,
      notes: input.notes || null,
      createdBy: ctx.userId
    })
  );
  await linkCoreCustomer(ctx, c).catch((e) => console.warn('[rabs] core customer link failed:', e?.message));
  return c;
}

export async function updateCustomer(ctx: Ctx, id: string, input: Partial<CustomerInput>) {
  requireCap(ctx, 'customers');
  const c = await R.customers().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!c) throw notFound('Customer');
  const patch: Partial<RabsCustomer> = {};
  for (const k of ['name', 'phone', 'email', 'addressLine1', 'addressLine2', 'city', 'postcode', 'source', 'notes'] as const) {
    if (input[k] !== undefined) (patch as any)[k] = typeof input[k] === 'string' ? (input[k] as string).trim() || null : input[k];
  }
  if (patch.postcode) patch.postcode = patch.postcode.toUpperCase();
  if (patch.email) patch.email = patch.email.toLowerCase();
  if (patch.name === null) throw bad('Name is required');
  await R.customers().update({ id }, patch);
  if (c.customerId) {
    await AppDataSource.query('UPDATE customers SET email = ?, phone = ? WHERE id = ?', [patch.email ?? c.email, patch.phone ?? c.phone, c.customerId]).catch(() => undefined);
  }
  const jobs = await R.jobs().find({ where: { rabsCustomerId: id } });
  for (const j of jobs) await addTimeline(ctx, j.id, 'customer', 'Customer details updated');
  return R.customers().findOneOrFail({ where: { id } });
}

export interface ListCustomersOpts {
  q?: string;
  source?: string;
  hasJobs?: string;
  sort?: string;
  page?: number;
  limit?: number;
}

export async function listCustomers(ctx: Ctx, qOrOpts?: string | ListCustomersOpts) {
  requireCap(ctx, 'customers');
  const opts: ListCustomersOpts = typeof qOrOpts === 'string' ? { q: qOrOpts } : qOrOpts || {};
  const paginated = opts.page !== undefined || opts.limit !== undefined;
  const page = Math.max(1, Number(opts.page || 1));
  const limit = Math.min(200, Math.max(1, Number(opts.limit || (paginated ? 25 : 100))));

  const qb = R.customers().createQueryBuilder('c').where('c.organizationId = :org', { org: ctx.orgId });
  if (opts.q && opts.q.trim()) {
    const like = `%${opts.q.trim()}%`;
    qb.andWhere('(c.name LIKE :l OR c.phone LIKE :l OR c.email LIKE :l OR c.postcode LIKE :l OR c.addressLine1 LIKE :l)', { l: like });
  }
  if (opts.source && opts.source.trim()) {
    qb.andWhere('c.source = :src', { src: opts.source.trim() });
  }
  if (opts.hasJobs === '1') {
    qb.andWhere('EXISTS (SELECT 1 FROM rabs_jobs j WHERE j.rabs_customer_id = c.id)');
  } else if (opts.hasJobs === '0') {
    qb.andWhere('NOT EXISTS (SELECT 1 FROM rabs_jobs j WHERE j.rabs_customer_id = c.id)');
  }

  switch (opts.sort) {
    case 'oldest':
      qb.orderBy('c.id', 'ASC');
      break;
    case 'name_asc':
      qb.orderBy('c.name', 'ASC').addOrderBy('c.id', 'DESC');
      break;
    case 'name_desc':
      qb.orderBy('c.name', 'DESC').addOrderBy('c.id', 'DESC');
      break;
    default:
      qb.orderBy('c.id', 'DESC');
  }

  const total = paginated ? await qb.getCount() : 0;
  qb.limit(limit);
  if (paginated) qb.offset((page - 1) * limit);

  const rows = await qb.getMany();
  const counts = rows.length
    ? await AppDataSource.query(
        'SELECT rabs_customer_id id, COUNT(*) n, MAX(id) lastJob FROM rabs_jobs WHERE rabs_customer_id IN (?) GROUP BY rabs_customer_id',
        [rows.map((r) => r.id)]
      )
    : [];
  const map = new Map<string, any>(counts.map((c: any) => [String(c.id), c]));
  const items = rows.map((r) => ({ ...r, address: customerAddress(r), jobCount: Number(map.get(r.id)?.n || 0), lastJobId: map.get(r.id)?.lastJob ? String(map.get(r.id).lastJob) : null }));
  if (opts.sort === 'jobs_desc') items.sort((a, b) => b.jobCount - a.jobCount);
  return paginated ? { data: items, total, page, limit } : items;
}

export async function getCustomer(ctx: Ctx, id: string) {
  requireCap(ctx, 'customers');
  const c = await R.customers().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!c) throw notFound('Customer');
  const jobs = await R.jobs().find({ where: { rabsCustomerId: id }, order: { id: 'DESC' } });
  return { ...c, address: customerAddress(c), jobs };
}

// ---- Jobs (one per enquiry — the job number stays from start to finish) ----

export interface NewJobInput {
  customerId: string;
  title?: string | null;
  areaUnit?: AreaUnit | null;
  siteAddress?: string | null;
  requiresFitting?: boolean;
  requiresDelivery?: boolean;
  notes?: string | null;
  surveyorUserId?: string | null;
  preferredDay?: string | null;
  preferredSlot?: string | null;
  customerAvailability?: string | null;
  estimatedFittingHours?: number | null;
  paymentDueDate?: string | null;
  depositMode?: 'percent' | 'fixed' | 'none' | null;
  depositPercent?: number | null;
  depositFixedAmount?: number | null;
  shippingMethod?: string | null;
  shippingAddress?: string | null;
  shippingCost?: number;
}

export async function createJob(ctx: Ctx, input: NewJobInput) {
  requireCap(ctx, 'customers');
  const c = await R.customers().findOne({ where: { id: input.customerId, organizationId: ctx.orgId } });
  if (!c) throw notFound('Customer');
  const jobNumber = await nextNumber(ctx.orgId, 'job');
  const reqDel = input.requiresDelivery ?? false;
  const settings = await getSettings(ctx.orgId);
  const job = await R.jobs().save(
    R.jobs().create({
      organizationId: ctx.orgId,
      jobNumber,
      rabsCustomerId: c.id,
      status: 'NEW',
      title: input.title?.trim() || null,
      areaUnit: input.areaUnit ?? settings.defaultAreaUnit ?? 'm2',
      siteAddress: input.siteAddress?.trim() || null,
      requiresFitting: input.requiresFitting ?? true,
      requiresDelivery: reqDel,
      shippingMethod: input.shippingMethod?.trim() || null,
      shippingAddress: input.shippingAddress?.trim() || null,
      shippingCost: round2(Number(input.shippingCost || 0)),
      shippingStatus: reqDel ? 'pending' : 'not_required',
      notes: input.notes || null,
      surveyorUserId: input.surveyorUserId || null,
      preferredDay: input.preferredDay || null,
      preferredSlot: input.preferredSlot?.trim() || null,
      customerAvailability: input.customerAvailability?.trim() || null,
      estimatedFittingHours: input.estimatedFittingHours ?? null,
      paymentDueDate: input.paymentDueDate || null,
      depositMode: input.depositMode ?? null,
      depositPercent: input.depositPercent ?? null,
      depositFixedAmount: input.depositFixedAmount ?? null,
      materialsStatus: 'not_checked',
      hasIssue: false,
      totalAmount: 0,
      depositRequired: 0,
      paidAmount: 0,
      balanceDue: 0,
      createdBy: ctx.userId
    })
  );
  await addTimeline(ctx, job.id, 'created', `Enquiry ${jobNumber} created for ${c.name}${c.source ? ` (source: ${c.source})` : ''}`);
  return job;
}

export async function updateJob(ctx: Ctx, id: string, input: Partial<NewJobInput>) {
  requireCap(ctx, 'customers', 'bookings');
  const job = await loadJob(ctx, id);
  const patch: Partial<RabsJob> = {};
  if (input.title !== undefined) patch.title = input.title?.trim() || null;
  if (input.areaUnit !== undefined) patch.areaUnit = input.areaUnit;
  if (input.siteAddress !== undefined) patch.siteAddress = input.siteAddress?.trim() || null;
  if (input.notes !== undefined) patch.notes = input.notes || null;
  if (input.requiresFitting !== undefined) patch.requiresFitting = input.requiresFitting;
  if (input.requiresDelivery !== undefined) patch.requiresDelivery = input.requiresDelivery;
  if (input.surveyorUserId !== undefined) patch.surveyorUserId = input.surveyorUserId || null;
  if (input.preferredDay !== undefined) patch.preferredDay = input.preferredDay || null;
  if (input.preferredSlot !== undefined) patch.preferredSlot = input.preferredSlot?.trim() || null;
  if (input.customerAvailability !== undefined) patch.customerAvailability = input.customerAvailability?.trim() || null;
  if (input.estimatedFittingHours !== undefined) patch.estimatedFittingHours = input.estimatedFittingHours;
  if (input.paymentDueDate !== undefined) patch.paymentDueDate = input.paymentDueDate || null;
  if (input.depositMode !== undefined) patch.depositMode = input.depositMode;
  if (input.depositPercent !== undefined) patch.depositPercent = input.depositPercent;
  if (input.depositFixedAmount !== undefined) patch.depositFixedAmount = input.depositFixedAmount;
  if (patch.requiresFitting === false && patch.requiresDelivery === false) throw bad('A job needs fitting, delivery, or both');
  await R.jobs().update({ id: job.id }, patch);
  if (input.requiresFitting !== undefined || input.requiresDelivery !== undefined) {
    await addTimeline(ctx, job.id, 'job', `Work type updated: ${[(patch.requiresFitting ?? job.requiresFitting) && 'fitting', (patch.requiresDelivery ?? job.requiresDelivery) && 'delivery'].filter(Boolean).join(' + ')}`);
  }
  if (input.depositMode !== undefined || input.depositPercent !== undefined || input.depositFixedAmount !== undefined) {
    await addTimeline(ctx, job.id, 'job', 'Job deposit rule updated');
  }
  return recomputeJob(ctx, job.id);
}

// ---- Appointments & visit lifecycle ----------------------------------------

export interface AppointmentInput {
  scheduledAt: string;
  preferredDay?: string | null;
  preferredSlot?: string | null;
  slot?: string | null;
  durationMin?: number;
  purpose?: string;
  staffUserId?: string | null;
  notes?: string | null;
  visitStage?: VisitStage;
  customerNotes?: string | null;
}

export function parseDateTime(v: string, field = 'Date/time'): Date {
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw bad(`${field} is not a valid date`);
  const year = d.getFullYear();
  if (year < 2020 || year > 2100) throw bad(`${field} is out of range`);
  return d;
}

export async function createAppointment(ctx: Ctx, jobId: string, input: AppointmentInput) {
  requireCap(ctx, 'appointments');
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  const when = parseDateTime(input.scheduledAt, 'Appointment date/time');
  const preferredDay = input.preferredDay || when.toISOString().slice(0, 10);
  const slotVal = input.slot?.trim() || input.preferredSlot?.trim() || null;
  const appt = await R.appts().save(
    R.appts().create({
      organizationId: ctx.orgId,
      jobId: job.id,
      scheduledAt: when,
      preferredDay,
      preferredSlot: input.preferredSlot?.trim() || slotVal,
      slot: slotVal,
      durationMin: input.durationMin ?? 60,
      purpose: input.purpose || 'measure',
      staffUserId: input.staffUserId || null,
      notes: input.notes || null,
      status: 'booked',
      visitStage: input.visitStage || 'scheduled',
      requestedByCustomer: false,
      customerNotes: input.customerNotes || null,
      createdBy: ctx.userId
    })
  );
  const jobPatch: Partial<RabsJob> = {};
  if (input.staffUserId && !job.surveyorUserId) jobPatch.surveyorUserId = input.staffUserId;
  if (!job.preferredDay && preferredDay) jobPatch.preferredDay = preferredDay;
  if (!job.preferredSlot && (input.preferredSlot || slotVal)) jobPatch.preferredSlot = input.preferredSlot || slotVal;
  if (Object.keys(jobPatch).length) await R.jobs().update({ id: job.id }, jobPatch);

  await addTimeline(
    ctx,
    job.id,
    'appointment',
    `Appointment booked for ${when.toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })}${slotVal ? ` [${slotVal}]` : ''} (${appt.purpose})`
  );

  try {
    const { upsertCalendarEvent } = await import('./rabsCalendar.js');
    const { notifyEmail, notifyWhatsApp, whatsappTemplates } = await import('./rabsNotify.js');
    const end = new Date(when.getTime() + (appt.durationMin || 60) * 60_000);
    const cust = await R.customers().findOne({ where: { id: job.rabsCustomerId as any } });
    const addr = job.siteAddress || (cust ? customerAddress(cust) : '');
    const cal = await upsertCalendarEvent({
      summary: `RABS ${appt.purpose}: ${cust?.name || job.jobNumber}`,
      description: `Job ${job.jobNumber}\n${appt.notes || ''}`,
      location: addr,
      startIso: when.toISOString(),
      endIso: end.toISOString()
    });
    if (cal.eventId) await R.appts().update({ id: appt.id }, { googleCalendarEventId: cal.eventId });
    if (cust?.email) {
      await notifyEmail({
        to: cust.email,
        subject: `Appointment confirmed — ${when.toLocaleString('en-GB', { timeZone: 'Europe/London' })}`,
        html: `<p>Hi ${cust.name},</p><p>Your ${appt.purpose} appointment is booked for <strong>${when.toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'full', timeStyle: 'short' })}</strong>${slotVal ? ` (${slotVal})` : ''}.</p>`,
        text: `Your ${appt.purpose} appointment is booked for ${when.toISOString()}.`
      });
    }
    if (cust?.phone) {
      const settings = await getSettings(ctx.orgId);
      const lh = resolveLetterhead(settings);
      const tpl = whatsappTemplates.appointmentBooked({
        customerName: cust.name,
        jobNumber: job.jobNumber,
        date: when.toLocaleDateString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium' }),
        slot: slotVal || when.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', timeStyle: 'short' }),
        address: addr,
        businessName: lh.businessName || undefined
      });
      const wa = await notifyWhatsApp({ to: cust.phone, ...tpl });
      if (wa.sent) await addTimeline(ctx, job.id, 'notification', `WhatsApp appointment confirmation sent to ${cust.phone}`);
    }
  } catch (e: any) {
    console.warn('[createAppointment] calendar/notify', e?.message || e);
  }

  await recomputeJob(ctx, job.id);
  return R.appts().findOneOrFail({ where: { id: appt.id } });
}

export async function updateAppointment(ctx: Ctx, id: string, input: Partial<AppointmentInput> & { status?: 'booked' | 'done' | 'cancelled' }) {
  requireCap(ctx, 'appointments');
  const appt = await R.appts().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!appt) throw notFound('Appointment');
  const patch: Partial<RabsAppointment> = {};
  if (input.scheduledAt) patch.scheduledAt = parseDateTime(input.scheduledAt, 'Appointment date/time');
  if (input.preferredDay !== undefined) patch.preferredDay = input.preferredDay || null;
  if (input.preferredSlot !== undefined) patch.preferredSlot = input.preferredSlot?.trim() || null;
  if (input.slot !== undefined) patch.slot = input.slot?.trim() || null;
  if (input.durationMin !== undefined) patch.durationMin = input.durationMin;
  if (input.purpose) patch.purpose = input.purpose;
  if (input.staffUserId !== undefined) patch.staffUserId = input.staffUserId || null;
  if (input.notes !== undefined) patch.notes = input.notes || null;
  if (input.customerNotes !== undefined) patch.customerNotes = input.customerNotes || null;
  if (input.status) patch.status = input.status;
  if (input.visitStage) {
    await setVisitStage(ctx, { appointmentId: appt.id, stage: input.visitStage, notes: input.notes });
  }
  if (Object.keys(patch).length) await R.appts().update({ id }, patch);
  const msg = input.status === 'cancelled' ? 'Appointment cancelled' : input.scheduledAt ? 'Appointment rescheduled' : 'Appointment updated';
  await addTimeline(ctx, appt.jobId, 'appointment', msg);
  await recomputeJob(ctx, appt.jobId);
  return R.appts().findOneOrFail({ where: { id } });
}

const VISIT_STAGE_LABEL: Record<VisitStage, string> = {
  scheduled: 'Scheduled',
  dispatched: 'Team dispatched for measurement',
  arrived: 'Team arrived on site',
  measured: 'Measurement done',
  work_in_progress: 'Work in progress / carried out',
  completed: 'Visit completed',
  cancelled: 'Visit cancelled'
};

export async function setVisitStage(
  ctx: Ctx,
  opts: { appointmentId?: string; jobId?: string; stage: VisitStage; notes?: string | null }
) {
  requireCap(ctx, 'appointments', 'measure', 'fieldwork', 'bookings');
  let appt: RabsAppointment | null = null;
  if (opts.appointmentId) {
    appt = await R.appts().findOne({ where: { id: opts.appointmentId, organizationId: ctx.orgId } });
    if (!appt) throw notFound('Appointment');
  } else if (opts.jobId) {
    await loadJob(ctx, opts.jobId);
    appt = await R.appts().findOne({ where: { jobId: opts.jobId, organizationId: ctx.orgId }, order: { id: 'DESC' } });
  }
  const jobId = appt ? appt.jobId : opts.jobId;
  if (!jobId) throw bad('Provide appointmentId or jobId');
  const job = await loadJob(ctx, jobId);

  const now = new Date();
  const apptPatch: Partial<RabsAppointment> = { visitStage: opts.stage };
  const jobPatch: Partial<RabsJob> = {};

  if (opts.stage === 'dispatched') {
    apptPatch.dispatchedAt = appt?.dispatchedAt ?? now;
    jobPatch.dispatchedAt = job.dispatchedAt ?? now;
  } else if (opts.stage === 'arrived') {
    apptPatch.arrivedAt = appt?.arrivedAt ?? now;
    jobPatch.arrivedAt = job.arrivedAt ?? now;
  } else if (opts.stage === 'measured') {
    apptPatch.measuredAt = appt?.measuredAt ?? now;
    jobPatch.measuredAt = job.measuredAt ?? now;
  } else if (opts.stage === 'work_in_progress') {
    apptPatch.workStartedAt = appt?.workStartedAt ?? now;
    jobPatch.workStartedAt = job.workStartedAt ?? now;
  } else if (opts.stage === 'completed') {
    apptPatch.completedAt = now;
    apptPatch.status = 'done';
  } else if (opts.stage === 'cancelled') {
    apptPatch.status = 'cancelled';
  }

  if (appt) await R.appts().update({ id: appt.id }, apptPatch);
  if (Object.keys(jobPatch).length) await R.jobs().update({ id: job.id }, jobPatch);

  await addTimeline(
    ctx,
    job.id,
    'visit_stage',
    `${VISIT_STAGE_LABEL[opts.stage]}${opts.notes ? `: ${opts.notes.trim()}` : ''}`,
    { stage: opts.stage, appointmentId: appt?.id ?? null, at: now.toISOString() }
  );

  const freshJob = await recomputeJob(ctx, job.id);
  const freshAppt = appt ? await R.appts().findOneOrFail({ where: { id: appt.id } }) : null;
  return { job: freshJob, appointment: freshAppt };
}

export async function listAppointments(ctx: Ctx, from?: string, to?: string, staffUserId?: string) {
  requireCap(ctx, 'appointments', 'fieldwork');
  const office = isOfficeUser(ctx);
  if (!office) staffUserId = ctx.userId;
  const params: unknown[] = [ctx.orgId];
  let where = 'a.organization_id = ? AND a.status <> "cancelled"';
  if (from) {
    where += ' AND a.scheduled_at >= ?';
    params.push(parseDateTime(from, 'From'));
  }
  if (to) {
    where += ' AND a.scheduled_at < ?';
    params.push(parseDateTime(to, 'To'));
  }
  if (staffUserId) {
    where += ' AND a.staff_user_id = ?';
    params.push(staffUserId);
  }
  const rows = await AppDataSource.query(
    `SELECT a.id, a.job_id jobId, a.scheduled_at scheduledAt, a.preferred_day preferredDay, a.preferred_slot preferredSlot, a.slot,
            a.duration_min durationMin, a.purpose, a.status, a.visit_stage visitStage,
            a.dispatched_at dispatchedAt, a.arrived_at arrivedAt, a.measured_at measuredAt, a.work_started_at workStartedAt, a.completed_at completedAt,
            a.requested_by_customer requestedByCustomer, a.customer_notes customerNotes, a.notes,
            a.staff_user_id staffUserId, TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) staffName,
            j.job_number jobNumber, j.status jobStatus, c.name customerName, c.phone customerPhone,
            COALESCE(j.site_address, CONCAT_WS(', ', c.address_line1, c.city, c.postcode)) address
       FROM rabs_appointments a
       JOIN rabs_jobs j ON j.id = a.job_id
       JOIN rabs_customers c ON c.id = j.rabs_customer_id
       LEFT JOIN users u ON u.id = a.staff_user_id
      WHERE ${where}
      ORDER BY a.scheduled_at ASC LIMIT 500`,
    params
  );
  if (office) return rows;
  return rows.map((r: any) => ({
    ...r,
    customerName: String(r.customerName || '').trim().split(/\s+/)[0] || 'Customer'
  }));
}

// ---- Measurement & rooms ---------------------------------------------------

async function assertMeasurementEditable(jobId: string) {
  const accepted = await R.quotes().count({ where: { jobId, status: 'accepted' } });
  if (accepted) throw conflict('The quotation has been accepted — rooms are locked. Add a variation on the job instead.');
}

export async function startMeasurement(ctx: Ctx, jobId: string, appointmentId?: string | null) {
  requireCap(ctx, 'measure');
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  let m = await R.meas().findOne({ where: { jobId: job.id }, order: { id: 'DESC' } });
  if (!m) {
    m = await R.meas().save(
      R.meas().create({ organizationId: ctx.orgId, jobId: job.id, appointmentId: appointmentId || null, status: 'draft', measuredBy: ctx.userId })
    );
    await addTimeline(ctx, job.id, 'measurement', 'Measurement started');
  }
  const openAppt = await R.appts().findOne({ where: { jobId: job.id, status: 'booked' }, order: { scheduledAt: 'ASC' } });
  if (openAppt && (!appointmentId || appointmentId === openAppt.id)) {
    const now = new Date();
    await R.appts().update({ id: openAppt.id }, { status: 'done', visitStage: 'measured', measuredAt: openAppt.measuredAt ?? now });
    if (!job.measuredAt) await R.jobs().update({ id: job.id }, { measuredAt: now });
  }
  return m;
}

export interface RoomInput {
  name?: string;
  roomCategoryId?: string | null;
  categoryName?: string | null;
  unitInput: 'm' | 'ftin';
  areaUnit?: AreaUnit;
  areaInput?: number | null;
  areaM2?: number | null;
  areaSqyd?: number | null;
  lengthM?: number | null;
  widthM?: number | null;
  lengthFt?: number | null;
  lengthIn?: number | null;
  widthFt?: number | null;
  widthIn?: number | null;
  doors?: number;
  stairs?: number;
  productId?: string | null;
  productQty?: number | null;
  notes?: string | null;
  accessories?: Array<{ productId: string; qty: number }>;
}

const ZERO_DIMS: RoomDims = { lengthM: 0, widthM: 0, areaM2: 0, areaSqyd: 0, perimeterM: 0 };

export function resolveDims(
  input: Pick<RoomInput, 'unitInput' | 'lengthM' | 'widthM' | 'lengthFt' | 'lengthIn' | 'widthFt' | 'widthIn' | 'areaUnit' | 'areaInput' | 'areaM2' | 'areaSqyd'>,
  allowEmpty: boolean
): RoomDims & { areaUnit: AreaUnit; originalArea: number } {
  const prefUnit: AreaUnit = input.areaUnit === 'sqyd' || (input.areaSqyd && !input.areaM2 && !input.areaInput) ? 'sqyd' : 'm2';
  const hasLW =
    input.unitInput === 'ftin'
      ? [input.lengthFt, input.lengthIn, input.widthFt, input.widthIn].some((v) => v !== null && v !== undefined && Number(v) > 0)
      : Number(input.lengthM || 0) > 0 || Number(input.widthM || 0) > 0;

  if (!hasLW) {
    const directArea =
      input.areaInput !== undefined && input.areaInput !== null && Number(input.areaInput) > 0
        ? Number(input.areaInput)
        : input.areaSqyd !== undefined && input.areaSqyd !== null && Number(input.areaSqyd) > 0
          ? Number(input.areaSqyd)
          : input.areaM2 !== undefined && input.areaM2 !== null && Number(input.areaM2) > 0
            ? Number(input.areaM2)
            : 0;
    const directUnit: AreaUnit =
      input.areaInput !== undefined && input.areaInput !== null
        ? prefUnit
        : input.areaSqyd !== undefined && input.areaSqyd !== null && Number(input.areaSqyd) > 0
          ? 'sqyd'
          : 'm2';
    if (directArea > 0) {
      if (directArea > 10000) throw bad('Area must be 10,000 or less');
      const conv = areaFromInput(directArea, directUnit);
      const side = round3(Math.sqrt(conv.areaM2));
      return {
        lengthM: side,
        widthM: round3(conv.areaM2 / side),
        areaM2: conv.areaM2,
        areaSqyd: conv.areaSqyd,
        perimeterM: round2(4 * side),
        areaUnit: conv.areaUnit,
        originalArea: conv.originalArea
      };
    }
    if (allowEmpty) return { ...ZERO_DIMS, areaUnit: prefUnit, originalArea: 0 };
  }

  let l = 0;
  let w = 0;
  if (input.unitInput === 'ftin') {
    const hasAny = [input.lengthFt, input.lengthIn, input.widthFt, input.widthIn].some((v) => v !== null && v !== undefined && Number(v) > 0);
    if (!hasAny && allowEmpty) return { ...ZERO_DIMS, areaUnit: prefUnit, originalArea: 0 };
    try {
      l = ftInToMetres(Number(input.lengthFt || 0), Number(input.lengthIn || 0));
      w = ftInToMetres(Number(input.widthFt || 0), Number(input.widthIn || 0));
    } catch (e: any) {
      throw bad(e.message);
    }
  } else {
    l = Number(input.lengthM || 0);
    w = Number(input.widthM || 0);
    if (!(l > 0) && !(w > 0) && allowEmpty) return { ...ZERO_DIMS, areaUnit: prefUnit, originalArea: 0 };
  }
  try {
    const d = roomDimensions(l, w);
    return {
      ...d,
      areaUnit: prefUnit,
      originalArea: prefUnit === 'sqyd' ? d.areaSqyd : d.areaM2
    };
  } catch (e: any) {
    throw bad(e.message);
  }
}

async function resolveRoomCategory(ctx: Ctx, input: { roomCategoryId?: string | null; categoryName?: string | null; name?: string | null }) {
  const cats = await ensureRoomCategories(ctx.orgId);
  let roomCategoryId: string | null = null;
  let categoryName: string | null = null;
  if (input.roomCategoryId) {
    const found = cats.find((c) => c.id === String(input.roomCategoryId));
    if (!found) throw bad('Selected room category not found');
    roomCategoryId = found.id;
    categoryName = found.name;
  } else if (input.categoryName?.trim()) {
    const match = cats.find((c) => c.name.toLowerCase() === input.categoryName!.trim().toLowerCase());
    if (match) {
      roomCategoryId = match.id;
      categoryName = match.name;
    } else {
      categoryName = input.categoryName.trim();
    }
  } else if (input.name?.trim()) {
    const match = cats.find((c) => c.name.toLowerCase() === input.name!.trim().toLowerCase());
    if (match) {
      roomCategoryId = match.id;
      categoryName = match.name;
    }
  }
  const finalName = input.name?.trim() || categoryName || 'Room';
  return { roomCategoryId, categoryName, name: finalName };
}

/** Accessories applicable to a product's category, with suggested quantities for the room. */
export async function suggestAccessories(ctx: Ctx, product: RabsProduct | null, dims: RoomDims, doors: number) {
  const all = await R.products().find({ where: { organizationId: ctx.orgId, kind: 'accessory', isActive: true }, order: { sortOrder: 'ASC', name: 'ASC' } });
  const cat = product?.category;
  return all
    .filter((a) => !a.appliesTo || a.appliesTo.length === 0 || (cat && a.appliesTo.includes(cat)))
    .map((a) => ({
      productId: a.id,
      name: a.name,
      unit: a.unit,
      sellPrice: a.sellPrice,
      defaultPrice: a.sellPrice,
      defaultSelected: a.defaultSelected,
      suggestedQty: dims.areaM2 > 0 || a.accessoryBasis === 'each' || a.accessoryBasis === 'door' ? accessoryQuantity(a, dims, doors) : 1
    }));
}

export async function calcRoomPreview(ctx: Ctx, input: RoomInput) {
  const product = input.productId ? await R.products().findOne({ where: { id: input.productId, organizationId: ctx.orgId } }) : null;
  const perItem = product?.calcMethod === 'per_item';
  const settings = await getSettings(ctx.orgId);
  const cat = await resolveRoomCategory(ctx, input);
  const dims = resolveDims({ ...input, areaUnit: input.areaUnit ?? settings.defaultAreaUnit ?? 'm2' }, perItem || !product);
  let productQty: number | null = null;
  if (product) {
    if (!perItem && dims.areaM2 <= 0) throw bad('Enter the room length and width or area');
    try {
      productQty = input.productQty ?? productQuantity(product, dims);
    } catch (e: any) {
      throw bad(e.message);
    }
  }
  const accessories = product && product.kind === 'flooring' ? await suggestAccessories(ctx, product, dims, input.doors ?? 1) : [];
  return {
    ...dims,
    sqm: dims.areaM2,
    sqyd: dims.areaSqyd,
    ...cat,
    productQty,
    productUnit: product?.unit ?? null,
    accessories
  };
}

async function saveRoomAccessories(ctx: Ctx, room: RabsRoom, product: RabsProduct | null, dims: RoomDims, accessories?: RoomInput['accessories']) {
  let list = accessories;
  if (list === undefined) {
    if (!product || product.kind !== 'flooring') list = [];
    else {
      const sugg = await suggestAccessories(ctx, product, dims, room.doors);
      list = sugg.filter((s) => s.defaultSelected).map((s) => ({ productId: s.productId, qty: s.suggestedQty }));
    }
  }
  const ids = list.map((a) => a.productId);
  if (ids.length) {
    const valid = await R.products().count({ where: { id: In(ids), organizationId: ctx.orgId, kind: 'accessory' } });
    if (valid !== new Set(ids).size) throw bad('One of the selected accessories is not in the catalogue');
  }
  await R.acc().delete({ roomId: room.id });
  for (const a of list) {
    const qty = round2(Number(a.qty));
    if (!(qty > 0) || qty > 10000) throw bad('Accessory quantities must be between 0 and 10,000');
    await R.acc().insert({ roomId: room.id, productId: a.productId, qty });
  }
}

export async function addRoom(ctx: Ctx, measurementId: string, input: RoomInput) {
  requireCap(ctx, 'measure');
  const m = await R.meas().findOne({ where: { id: measurementId, organizationId: ctx.orgId } });
  if (!m) throw notFound('Measurement');
  const job = await loadJob(ctx, m.jobId);
  await assertMeasurementEditable(m.jobId);
  const product = input.productId ? await R.products().findOne({ where: { id: input.productId, organizationId: ctx.orgId, isActive: true } }) : null;
  if (input.productId && !product) throw bad('Selected product is not in the catalogue');
  const perItem = product?.calcMethod === 'per_item';
  const defaultUnit: AreaUnit = input.areaUnit ?? job.areaUnit ?? ctx.settings.defaultAreaUnit ?? 'm2';
  const dims = resolveDims({ ...input, areaUnit: defaultUnit }, perItem || !product);
  if (product && !perItem && dims.areaM2 <= 0) throw bad('Enter the room length and width or area');
  const cat = await resolveRoomCategory(ctx, input);
  const order = Number((await AppDataSource.query('SELECT COALESCE(MAX(sort_order),0)+1 n FROM rabs_rooms WHERE measurement_id = ?', [m.id]))[0].n);
  const room = await R.rooms().save(
    R.rooms().create({
      measurementId: m.id,
      jobId: m.jobId,
      roomCategoryId: cat.roomCategoryId,
      categoryName: cat.categoryName,
      name: cat.name,
      unitInput: input.unitInput || 'm',
      areaUnit: dims.areaUnit,
      lengthFt: input.unitInput === 'ftin' ? Number(input.lengthFt || 0) : null,
      lengthIn: input.unitInput === 'ftin' ? Number(input.lengthIn || 0) : null,
      widthFt: input.unitInput === 'ftin' ? Number(input.widthFt || 0) : null,
      widthIn: input.unitInput === 'ftin' ? Number(input.widthIn || 0) : null,
      lengthM: dims.lengthM,
      widthM: dims.widthM,
      areaM2: dims.areaM2,
      areaSqyd: dims.areaSqyd,
      originalArea: dims.originalArea,
      perimeterM: dims.perimeterM,
      doors: input.doors ?? 1,
      stairs: input.stairs ?? 0,
      productId: product?.id ?? null,
      productQty: input.productQty ?? null,
      notes: input.notes || null,
      sortOrder: order
    })
  );
  await saveRoomAccessories(ctx, room, product, dims, input.accessories);
  await addTimeline(ctx, m.jobId, 'room', `Room added: ${room.name}${dims.areaM2 ? ` (${dims.areaM2} m² / ${dims.areaSqyd} sq yd)` : ''}${product ? ` — ${product.name}` : ''}`);
  await refreshDraftFromMeasurement(ctx, m.jobId);
  await recomputeJob(ctx, m.jobId);
  return decorateRoom(room);
}

export async function updateRoom(ctx: Ctx, roomId: string, input: Partial<RoomInput>) {
  requireCap(ctx, 'measure');
  const room = await R.rooms().findOne({ where: { id: roomId } });
  if (!room) throw notFound('Room');
  await loadJob(ctx, room.jobId);
  await assertMeasurementEditable(room.jobId);
  const cat =
    input.roomCategoryId !== undefined || input.categoryName !== undefined || input.name !== undefined
      ? await resolveRoomCategory(ctx, {
          roomCategoryId: input.roomCategoryId !== undefined ? input.roomCategoryId : room.roomCategoryId,
          categoryName: input.categoryName !== undefined ? input.categoryName : room.categoryName,
          name: input.name ?? room.name
        })
      : { roomCategoryId: room.roomCategoryId, categoryName: room.categoryName, name: room.name };

  const hasDirectArea = input.areaInput !== undefined || input.areaM2 !== undefined || input.areaSqyd !== undefined;
  const merged: RoomInput = {
    name: cat.name,
    unitInput: input.unitInput ?? room.unitInput,
    areaUnit: input.areaUnit ?? room.areaUnit ?? 'm2',
    areaInput: input.areaInput,
    areaM2: input.areaM2,
    areaSqyd: input.areaSqyd,
    lengthM: hasDirectArea && input.lengthM === undefined ? null : (input.lengthM ?? room.lengthM),
    widthM: hasDirectArea && input.widthM === undefined ? null : (input.widthM ?? room.widthM),
    lengthFt: input.lengthFt ?? room.lengthFt,
    lengthIn: input.lengthIn ?? room.lengthIn,
    widthFt: input.widthFt ?? room.widthFt,
    widthIn: input.widthIn ?? room.widthIn,
    doors: input.doors ?? room.doors,
    stairs: input.stairs ?? room.stairs,
    productId: input.productId !== undefined ? input.productId : room.productId,
    productQty: input.productQty !== undefined ? input.productQty : room.productQty,
    notes: input.notes !== undefined ? input.notes : room.notes
  };
  const product = merged.productId ? await R.products().findOne({ where: { id: merged.productId, organizationId: ctx.orgId } }) : null;
  if (merged.productId && !product) throw bad('Selected product is not in the catalogue');
  const perItem = product?.calcMethod === 'per_item';
  const dims = resolveDims(merged, perItem || !product);
  if (product && !perItem && dims.areaM2 <= 0) throw bad('Enter the room length and width or area');
  await R.rooms().update(
    { id: room.id },
    {
      roomCategoryId: cat.roomCategoryId,
      categoryName: cat.categoryName,
      name: cat.name,
      unitInput: merged.unitInput,
      areaUnit: dims.areaUnit,
      lengthFt: merged.unitInput === 'ftin' ? Number(merged.lengthFt || 0) : null,
      lengthIn: merged.unitInput === 'ftin' ? Number(merged.lengthIn || 0) : null,
      widthFt: merged.unitInput === 'ftin' ? Number(merged.widthFt || 0) : null,
      widthIn: merged.unitInput === 'ftin' ? Number(merged.widthIn || 0) : null,
      lengthM: dims.lengthM,
      widthM: dims.widthM,
      areaM2: dims.areaM2,
      areaSqyd: dims.areaSqyd,
      originalArea: dims.originalArea,
      perimeterM: dims.perimeterM,
      doors: merged.doors ?? 1,
      stairs: merged.stairs ?? 0,
      productId: product?.id ?? null,
      productQty: merged.productQty ?? null,
      notes: merged.notes || null
    }
  );
  const fresh = await R.rooms().findOneOrFail({ where: { id: room.id } });
  if (input.accessories !== undefined || input.productId !== undefined) await saveRoomAccessories(ctx, fresh, product, dims, input.accessories);
  await addTimeline(ctx, room.jobId, 'room', `Room updated: ${fresh.name}`);
  await refreshDraftFromMeasurement(ctx, room.jobId);
  await recomputeJob(ctx, room.jobId);
  return decorateRoom(fresh);
}

export async function deleteRoom(ctx: Ctx, roomId: string) {
  requireCap(ctx, 'measure');
  const room = await R.rooms().findOne({ where: { id: roomId } });
  if (!room) throw notFound('Room');
  await loadJob(ctx, room.jobId);
  await assertMeasurementEditable(room.jobId);
  const photos = await R.files().find({ where: { roomId: room.id } });
  for (const p of photos) await removeStoredFile(p.storageKey);
  await R.files().delete({ roomId: room.id });
  await R.acc().delete({ roomId: room.id });
  await R.rooms().delete({ id: room.id });
  await addTimeline(ctx, room.jobId, 'room', `Room removed: ${room.name}`);
  await refreshDraftFromMeasurement(ctx, room.jobId);
  await recomputeJob(ctx, room.jobId);
}

export async function addRoomPhotos(ctx: Ctx, roomId: string, files: Express.Multer.File[]) {
  requireCap(ctx, 'measure');
  const room = await R.rooms().findOne({ where: { id: roomId } });
  if (!room) throw notFound('Room');
  await loadJob(ctx, room.jobId);
  if (!files?.length) throw bad('Choose at least one photo');
  const saved: RabsFile[] = [];
  for (const f of files) {
    const { url, key, mimeType, sizeBytes } = await storeFile(ctx.orgId, `jobs/${room.jobId}/rooms`, f, { imagesOnly: true, maxMb: 50 });
    saved.push(
      await R.files().save(
        R.files().create({ organizationId: ctx.orgId, jobId: room.jobId, roomId: room.id, kind: 'room_photo', url, storageKey: key, mimeType, sizeBytes, uploadedBy: ctx.userId })
      )
    );
  }
  await addTimeline(ctx, room.jobId, 'photo', `${saved.length} photo(s) added to ${room.name}`);
  return saved;
}

export async function addJobFiles(ctx: Ctx, jobId: string, files: Express.Multer.File[], kind: RabsFile['kind'] = 'document', caption?: string) {
  const job = await loadJob(ctx, jobId);
  if (!files?.length) throw bad('Choose a file to upload');
  const saved: RabsFile[] = [];
  for (const f of files) {
    const { url, key, mimeType, sizeBytes } = await storeFile(ctx.orgId, `jobs/${job.id}/docs`, f, { maxMb: 50 });
    saved.push(
      await R.files().save(
        R.files().create({ organizationId: ctx.orgId, jobId: job.id, kind, url, storageKey: key, mimeType, sizeBytes, caption: caption || f.originalname.slice(0, 255), uploadedBy: ctx.userId })
      )
    );
  }
  await addTimeline(ctx, job.id, 'document', `${saved.length} file(s) attached`);
  return saved;
}

export async function uploadGenericFiles(
  ctx: Ctx,
  files: Express.Multer.File[],
  opts: { jobId?: string; kind?: string; caption?: string; imagesOnly?: boolean } = {}
) {
  if (!files?.length) throw bad('Choose a file to upload');
  if (opts.jobId) {
    const allowedKinds = new Set(['room_photo', 'before', 'after', 'document', 'other']);
    const kind = allowedKinds.has(String(opts.kind)) ? String(opts.kind) : 'other';
    const saved = await addJobFiles(ctx, opts.jobId, files, kind, opts.caption);
    return { files: saved, url: saved[0]?.url ?? null, urls: saved.map((s) => s.url) };
  }
  const uploaded: Array<{ url: string; key: string; mimeType: string; sizeBytes: number; originalname: string }> = [];
  for (const f of files) {
    const res = await storeFile(ctx.orgId, 'uploads', f, { imagesOnly: opts.imagesOnly, maxMb: 50 });
    uploaded.push({ ...res, originalname: f.originalname });
  }
  return { files: uploaded, url: uploaded[0]?.url ?? null, urls: uploaded.map((u) => u.url) };
}

export async function deleteFile(ctx: Ctx, fileId: string) {
  const f = await R.files().findOne({ where: { id: fileId, organizationId: ctx.orgId } });
  if (!f) throw notFound('File');
  await loadJob(ctx, f.jobId);
  if (f.kind === 'signature') throw conflict('Signatures cannot be deleted');
  if (f.uploadedBy !== ctx.userId) requireCap(ctx, 'customers', 'admin');
  await removeStoredFile(f.storageKey);
  await R.files().delete({ id: f.id });
  await addTimeline(ctx, f.jobId, 'photo', `File removed (${f.kind.replace('_', ' ')})`);
}

export async function updateMeasurementNotes(ctx: Ctx, id: string, notes: string | null) {
  requireCap(ctx, 'measure');
  const m = await R.meas().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!m) throw notFound('Measurement');
  await R.meas().update({ id }, { notes: notes || null });
  return R.meas().findOneOrFail({ where: { id } });
}
