import { In } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import {
  RabsJob, RabsPayment, RabsInvoice, RabsVariation, RabsQuote, RabsQuoteLine, RabsProduct, RabsMaterialItem, RabsBooking, RabsFile, RabsPaymentReminder, RabsCustomer,
  type ShippingStatus
} from '@entities/rabs/RabsEntities.js';
import {
  Ctx, HttpError, bad, conflict, notFound, loadJob, nextNumber, addTimeline, recomputeJob, requireCap, storeFile, todayISO, dateOnly,
  isOfficeUser, isScopedFieldUser, assertRequiredMedia, getSettings, effectiveDepositRule
} from './rabsCore.js';
import { round2, addVat, balanceDue, depositRequired } from './rabsCalc.js';
import { DEFAULT_CHECKLISTS, DEFAULT_SHIPPING_OPTIONS, SLOT_TIME_DEFAULTS } from './rabsWorkflow.js';
import { notifyEmail, notifySms, notifyWhatsApp, whatsappTemplates } from './rabsNotify.js';
import { upsertCalendarEvent } from './rabsCalendar.js';
import { buildInvoicePdfBuffer, resolveLetterhead, type PrintOptions } from './rabsPdf.js';

const R = {
  jobs: () => AppDataSource.getRepository(RabsJob),
  payments: () => AppDataSource.getRepository(RabsPayment),
  invoices: () => AppDataSource.getRepository(RabsInvoice),
  variations: () => AppDataSource.getRepository(RabsVariation),
  quotes: () => AppDataSource.getRepository(RabsQuote),
  lines: () => AppDataSource.getRepository(RabsQuoteLine),
  products: () => AppDataSource.getRepository(RabsProduct),
  materials: () => AppDataSource.getRepository(RabsMaterialItem),
  bookings: () => AppDataSource.getRepository(RabsBooking),
  files: () => AppDataSource.getRepository(RabsFile),
  reminders: () => AppDataSource.getRepository(RabsPaymentReminder),
  customers: () => AppDataSource.getRepository(RabsCustomer)
};

const UNIT_LABEL: Record<string, string> = { m2: 'm²', sqyd: 'sq yd', linear_m: 'm', item: 'each', pack: 'pack', roll: 'roll', stair: 'stair' };
const unitLabel = (u: string) => UNIT_LABEL[u] ?? u;
const money = (n: number) => `£${n.toFixed(2)}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---- Payments (deposit / part / balance) -------------------------------------

export interface PaymentInput {
  amount: number;
  method: 'cash' | 'card' | 'bank_transfer' | 'finance' | 'cheque' | 'other';
  kind?: 'deposit' | 'part' | 'balance' | 'refund';
  paidAt?: string | null;
  reference?: string | null;
  notes?: string | null;
}

export async function recordPayment(ctx: Ctx, jobId: string, input: PaymentInput) {
  requireCap(ctx, 'payments');
  let job = await loadJob(ctx, jobId);
  if (!job.acceptedQuoteId) throw bad('Accept the quotation before taking payments');
  if (job.closedAt) throw conflict('This job is closed');
  job = await recomputeJob(ctx, job.id);
  const amount = round2(input.amount);
  if (!(amount > 0)) throw bad('Enter an amount greater than £0');
  let kind = input.kind;
  if (kind === 'refund') {
    if (amount > job.paidAmount + 0.005) throw bad(`Refund cannot be more than the ${money(job.paidAmount)} paid`);
  } else {
    if (amount > job.balanceDue + 0.005) throw bad(`That is more than the outstanding balance of ${money(job.balanceDue)}`);
    if (!kind) {
      if (job.paidAmount + 0.005 < job.depositRequired) kind = 'deposit';
      else if (amount + 0.005 >= job.balanceDue) kind = 'balance';
      else kind = 'part';
    }
  }
  const paidAt = input.paidAt ? new Date(input.paidAt) : new Date();
  if (Number.isNaN(paidAt.getTime())) throw bad('Payment date is not valid');
  const p = await R.payments().save(
    R.payments().create({
      organizationId: ctx.orgId,
      jobId: job.id,
      kind: kind!,
      method: input.method,
      amount,
      paidAt,
      reference: input.reference?.trim() || null,
      notes: input.notes?.trim() || null,
      recordedBy: ctx.userId
    })
  );
  const label = { deposit: 'Deposit', part: 'Part payment', balance: 'Balance payment', refund: 'Refund' }[kind!];
  await addTimeline(ctx, job.id, 'payment', `${label} of ${money(amount)} recorded (${input.method.replace('_', ' ')})`);
  const after = await recomputeJob(ctx, job.id);
  if (kind === 'deposit' && after.paidAmount + 0.005 >= after.depositRequired && job.paidAmount + 0.005 < job.depositRequired) {
    await addTimeline(ctx, job.id, 'confirmed', 'Deposit rule met — job confirmed');
  }
  return { payment: p, job: after };
}

export async function deletePayment(ctx: Ctx, id: string) {
  requireCap(ctx, 'admin');
  const p = await R.payments().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!p) throw notFound('Payment');
  await R.payments().delete({ id });
  await addTimeline(ctx, p.jobId, 'payment', `Payment of ${money(p.amount)} removed by admin`);
  return recomputeJob(ctx, p.jobId);
}

export async function updateJobDeposit(
  ctx: Ctx,
  jobId: string,
  input: { depositMode?: 'percent' | 'fixed' | 'none' | null; depositPercent?: number | null; depositFixedAmount?: number | null }
) {
  requireCap(ctx, 'quotes', 'payments', 'admin');
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  const settings = await getSettings(ctx.orgId);
  const patch: Partial<RabsJob> = {};
  if (input.depositMode !== undefined) patch.depositMode = input.depositMode;
  if (input.depositPercent !== undefined) patch.depositPercent = input.depositPercent === null ? null : round2(input.depositPercent);
  if (input.depositFixedAmount !== undefined) patch.depositFixedAmount = input.depositFixedAmount === null ? null : round2(input.depositFixedAmount);

  const nextJobState = { ...job, ...patch } as RabsJob;

  // Also reflect on unaccepted draft quote if any
  const [latest] = await R.quotes().find({ where: { jobId: job.id }, order: { id: 'DESC' }, take: 1 });
  if (latest && (latest.status === 'draft' || latest.status === 'sent')) {
    const qRule = effectiveDepositRule(settings, nextJobState, {
      depositMode: input.depositMode !== undefined ? input.depositMode : latest.depositMode,
      depositPercent: input.depositPercent !== undefined ? (patch.depositPercent ?? null) : latest.depositPercent,
      depositFixedAmount: input.depositFixedAmount !== undefined ? (patch.depositFixedAmount ?? null) : latest.depositFixedAmount
    });
    await R.quotes().update(
      { id: latest.id },
      {
        ...(input.depositMode !== undefined ? { depositMode: input.depositMode } : {}),
        ...(input.depositPercent !== undefined ? { depositPercent: patch.depositPercent } : {}),
        ...(input.depositFixedAmount !== undefined ? { depositFixedAmount: patch.depositFixedAmount } : {}),
        depositRequired: depositRequired(latest.total, qRule)
      }
    );
  }
  if (job.acceptedQuoteId) {
    const acc = await R.quotes().findOne({ where: { id: job.acceptedQuoteId } });
    const rule = effectiveDepositRule(settings, nextJobState, acc);
    patch.depositRequired = depositRequired(job.totalAmount, rule);
  }
  await R.jobs().update({ id: job.id }, patch);
  await addTimeline(ctx, job.id, 'payment', 'Deposit settings updated on job');
  return recomputeJob(ctx, job.id);
}

// ---- Variations (approved extras after acceptance) ---------------------------

export async function addVariation(ctx: Ctx, jobId: string, input: { description: string; netAmount: number; approve?: boolean }) {
  requireCap(ctx, 'quotes', 'payments');
  const job = await loadJob(ctx, jobId);
  if (!job.acceptedQuoteId) throw bad('Variations are for accepted jobs. Edit the quotation instead.');
  if (job.closedAt) throw conflict('This job is closed');
  const q = await R.quotes().findOneOrFail({ where: { id: job.acceptedQuoteId } });
  const v = addVat(input.netAmount, q.vatRate);
  if (v.gross + job.totalAmount < 0) throw bad('A credit variation cannot exceed the job total');
  const row = await R.variations().save(
    R.variations().create({
      organizationId: ctx.orgId,
      jobId: job.id,
      description: input.description.trim(),
      netAmount: v.net,
      vatAmount: v.vat,
      total: v.gross,
      status: input.approve ? 'approved' : 'pending',
      approvedAt: input.approve ? new Date() : null,
      createdBy: ctx.userId
    })
  );
  await addTimeline(ctx, job.id, 'variation', `Variation ${input.approve ? 'approved' : 'added'}: ${row.description} (${money(v.gross)} inc VAT)`);
  await refreshInvoiceIfAny(ctx, job.id);
  await recomputeJob(ctx, job.id);
  return row;
}

export async function setVariationStatus(ctx: Ctx, id: string, status: 'approved' | 'rejected') {
  requireCap(ctx, 'quotes', 'payments');
  const v = await R.variations().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!v) throw notFound('Variation');
  await loadJob(ctx, v.jobId);
  await R.variations().update({ id }, { status, approvedAt: status === 'approved' ? new Date() : null });
  await addTimeline(ctx, v.jobId, 'variation', `Variation ${status}: ${v.description}`);
  await refreshInvoiceIfAny(ctx, v.jobId);
  return recomputeJob(ctx, v.jobId);
}

// ---- Invoice: accepted quote + approved variations + shipping; payments apply automatically ----

async function invoicePayload(jobId: string) {
  const job = await R.jobs().findOneOrFail({ where: { id: jobId } });
  const q = await R.quotes().findOneOrFail({ where: { id: job.acceptedQuoteId! } });
  const qLines = await R.lines().find({ where: { quoteId: q.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
  const vars = await R.variations().find({ where: { jobId, status: 'approved' } });
  const lines: Array<Record<string, unknown>> = qLines.map((l) => ({
    room: l.roomName,
    type: l.lineType,
    description: l.description,
    qty: l.qty,
    unit: unitLabel(l.unit),
    unitPrice: l.unitPrice,
    total: l.lineTotal
  }));
  if (q.discountAmount > 0) lines.push({ room: null, type: 'discount', description: 'Discount', qty: 1, unit: '', unitPrice: -q.discountAmount, total: -q.discountAmount });

  const shippingOverrideActive =
    job.shippingMethod !== null ||
    (job.shippingStatus && job.shippingStatus !== 'not_required') ||
    Number(job.shippingCost || 0) > 0;
  const effectiveDelivery = shippingOverrideActive ? Number(job.shippingCost || 0) : Number(q.deliveryCharge || 0);
  const shippingDeltaNet = round2(effectiveDelivery - Number(q.deliveryCharge || 0));
  const shippingDeltaVat = round2(shippingDeltaNet * Number(q.vatRate || 0));

  if (effectiveDelivery > 0) {
    lines.push({
      room: null,
      type: 'delivery',
      description: `Delivery / Shipping${job.shippingMethod ? ` (${job.shippingMethod})` : ''}`,
      qty: 1,
      unit: '',
      unitPrice: effectiveDelivery,
      total: effectiveDelivery
    });
  }
  for (const v of vars) lines.push({ room: null, type: 'variation', description: `Variation: ${v.description}`, qty: 1, unit: '', unitPrice: v.netAmount, total: v.netAmount });
  const net = round2(q.netTotal + vars.reduce((s, v) => s + v.netAmount, 0) + shippingDeltaNet);
  const vat = round2(q.vatAmount + vars.reduce((s, v) => s + v.vatAmount, 0) + shippingDeltaVat);
  return { job, q, lines, net, vat, total: round2(net + vat) };
}

async function refreshInvoiceIfAny(ctx: Ctx, jobId: string) {
  const inv = await R.invoices().findOne({ where: { jobId } });
  if (!inv) return;
  const p = await invoicePayload(jobId);
  await R.invoices().update({ id: inv.id }, { lines: p.lines, netTotal: p.net, vatAmount: p.vat, total: p.total, balance: balanceDue(p.total, inv.paidAmount) });
  await addTimeline(ctx, jobId, 'invoice', `Invoice ${inv.invoiceNumber} updated — total ${money(p.total)}`);
}

/** COLLECT BALANCE step: issue (or refresh) the invoice. */
export async function generateInvoice(ctx: Ctx, jobId: string, dueDate?: string | null) {
  requireCap(ctx, 'invoices', 'payments');
  const job = await loadJob(ctx, jobId);
  if (!job.convertedAt) throw bad('Convert the quotation to a job first');
  const existing = await R.invoices().findOne({ where: { jobId: job.id } });
  if (existing) {
    await refreshInvoiceIfAny(ctx, job.id);
    if (dueDate !== undefined) await R.invoices().update({ id: existing.id }, { dueDate: dueDate || null });
  } else {
    const p = await invoicePayload(job.id);
    const invoiceNumber = await nextNumber(ctx.orgId, 'invoice');
    await R.invoices().insert({
      organizationId: ctx.orgId,
      jobId: job.id,
      quoteId: p.q.id,
      invoiceNumber,
      status: 'issued',
      netTotal: p.net,
      vatAmount: p.vat,
      total: p.total,
      paidAmount: 0,
      balance: p.total,
      lines: p.lines,
      issuedAt: new Date(),
      dueDate: dueDate || job.paymentDueDate || null
    });
    await addTimeline(ctx, job.id, 'invoice', `Invoice ${invoiceNumber} issued — total ${money(p.total)}`);
  }
  await recomputeJob(ctx, job.id);
  return R.invoices().findOneOrFail({ where: { jobId: job.id } });
}

export async function sendInvoice(
  ctx: Ctx,
  jobId: string,
  opts: PrintOptions & { sendEmail?: boolean; sendWhatsapp?: boolean; dueDate?: string | null } = {}
) {
  requireCap(ctx, 'invoices', 'payments');
  const job = await loadJob(ctx, jobId);
  const inv = await generateInvoice(ctx, job.id, opts.dueDate);
  const customer = await R.customers().findOneOrFail({ where: { id: job.rabsCustomerId as any } });
  const settings = await getSettings(ctx.orgId);
  const lh = resolveLetterhead(settings);

  let mailRes: { sent: boolean; reason?: string; messageId?: string } = { sent: false, reason: 'Skipped by request' };
  let waRes: { sent: boolean; configured: boolean; reason?: string; messageId?: string } = { sent: false, configured: false, reason: 'Skipped by request' };

  if (opts.sendEmail !== false) {
    let pdfAttachment: Array<{ filename: string; content: Buffer; contentType: string }> | undefined;
    try {
      const pdf = await buildInvoicePdfBuffer(ctx.orgId, job.id, {
        hideMeasurements: opts.hideMeasurements,
        hideCustomerDetails: opts.hideCustomerDetails
      });
      pdfAttachment = [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }];
    } catch (pdfErr: any) {
      console.warn('[sendInvoice] PDF build failed:', pdfErr?.message || pdfErr);
    }

    mailRes = await notifyEmail({
      to: customer.email,
      subject: `Invoice ${inv.invoiceNumber} — ${job.jobNumber} (${lh.businessName || 'RABS'})`,
      html: `<p>Hi ${customer.name},</p><p>Please find attached your invoice <strong>${inv.invoiceNumber}</strong> for job <strong>${job.jobNumber}</strong>.</p><p>Total: <strong>${money(inv.total)}</strong> · Balance due: <strong>${money(inv.balance)}</strong>${inv.dueDate ? ` · Due: ${inv.dueDate}` : ''}.</p>`,
      text: `Invoice ${inv.invoiceNumber} for job ${job.jobNumber}: Total ${money(inv.total)}, Balance due ${money(inv.balance)}.`,
      attachments: pdfAttachment
    });
    if (mailRes.sent) await addTimeline(ctx, job.id, 'invoice', `Invoice ${inv.invoiceNumber} emailed to ${customer.email}`);
    else if (mailRes.reason && !mailRes.reason.includes('SMTP not configured') && !mailRes.reason.includes('No email')) {
      await addTimeline(ctx, job.id, 'invoice', `Invoice email not sent: ${mailRes.reason}`);
    }
  }

  if (opts.sendWhatsapp !== false) {
    const tpl = whatsappTemplates.invoiceSent({
      customerName: customer.name,
      invoiceNumber: inv.invoiceNumber,
      jobNumber: job.jobNumber,
      total: Number(inv.total),
      balance: Number(inv.balance),
      dueDate: inv.dueDate,
      businessName: lh.businessName || undefined
    });
    waRes = await notifyWhatsApp({ to: customer.phone, ...tpl });
    if (waRes.sent) await addTimeline(ctx, job.id, 'invoice', `Invoice ${inv.invoiceNumber} sent via WhatsApp to ${customer.phone}`);
  }

  return { invoice: inv, notifications: { email: mailRes, whatsapp: waRes } };
}

export async function sendInvoiceById(
  ctx: Ctx,
  invoiceId: string,
  opts: PrintOptions & { sendEmail?: boolean; sendWhatsapp?: boolean; dueDate?: string | null } = {}
) {
  requireCap(ctx, 'invoices', 'payments');
  const inv = await R.invoices().findOne({ where: { id: invoiceId, organizationId: ctx.orgId } });
  if (!inv) throw notFound('Invoice');
  return sendInvoice(ctx, inv.jobId, opts);
}

// ---- Shipping management (Staff) ----------------------------------------------------

export async function getJobShipping(ctx: Ctx, jobId: string) {
  const job = await loadJob(ctx, jobId);
  const settings = await getSettings(ctx.orgId);
  const options = settings.shippingOptions?.length ? settings.shippingOptions : DEFAULT_SHIPPING_OPTIONS;
  const scoped = isScopedFieldUser(ctx);
  return {
    jobId: job.id,
    requiresDelivery: job.requiresDelivery,
    shippingMethod: job.shippingMethod,
    shippingAddress: job.shippingAddress || job.siteAddress,
    ...(scoped ? {} : { shippingCost: Number(job.shippingCost || 0) }),
    shippingCarrier: job.shippingCarrier,
    shippingTrackingNumber: job.shippingTrackingNumber,
    shippingStatus: job.shippingStatus,
    shippedAt: job.shippedAt,
    deliveredAt: job.deliveredAt,
    shippingNotes: job.shippingNotes,
    options: scoped ? options.map((o) => ({ code: o.code, label: o.label })) : options
  };
}

export async function updateJobShipping(
  ctx: Ctx,
  jobId: string,
  input: {
    shippingMethod?: string | null;
    shippingAddress?: string | null;
    shippingCost?: number | null;
    shippingCarrier?: string | null;
    shippingTrackingNumber?: string | null;
    shippingStatus?: ShippingStatus;
    shippingNotes?: string | null;
    requiresDelivery?: boolean;
  }
) {
  requireCap(ctx, 'customers', 'bookings', 'quotes');
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  const settings = await getSettings(ctx.orgId);
  const options = settings.shippingOptions?.length ? settings.shippingOptions : DEFAULT_SHIPPING_OPTIONS;

  const patch: Partial<RabsJob> = {};
  if (input.requiresDelivery !== undefined) patch.requiresDelivery = input.requiresDelivery;
  if (input.shippingMethod !== undefined) {
    patch.shippingMethod = input.shippingMethod?.trim() || null;
    if (input.shippingCost === undefined && patch.shippingMethod) {
      const matched = options.find((o) => o.code.toLowerCase() === patch.shippingMethod!.toLowerCase());
      if (matched) patch.shippingCost = round2(matched.cost);
    }
  }
  if (input.shippingAddress !== undefined) patch.shippingAddress = input.shippingAddress?.trim() || null;
  if (input.shippingCost !== undefined && input.shippingCost !== null) patch.shippingCost = round2(Math.max(0, input.shippingCost));
  if (input.shippingCarrier !== undefined) patch.shippingCarrier = input.shippingCarrier?.trim() || null;
  if (input.shippingTrackingNumber !== undefined) patch.shippingTrackingNumber = input.shippingTrackingNumber?.trim() || null;
  if (input.shippingNotes !== undefined) patch.shippingNotes = input.shippingNotes?.trim() || null;

  if (input.shippingStatus !== undefined) {
    patch.shippingStatus = input.shippingStatus;
    if (input.shippingStatus === 'dispatched' && !job.shippedAt) patch.shippedAt = new Date();
    if (input.shippingStatus === 'delivered' && !job.deliveredAt) patch.deliveredAt = new Date();
  }

  await R.jobs().update({ id: job.id }, patch);

  // Sync draft quote deliveryCharge if quote is still draft and cost changed
  const newCost = patch.shippingCost !== undefined ? patch.shippingCost : Number(job.shippingCost || 0);
  const [latest] = await R.quotes().find({ where: { jobId: job.id }, order: { id: 'DESC' }, take: 1 });
  if (latest && latest.status === 'draft' && patch.shippingCost !== undefined) {
    await R.quotes().update({ id: latest.id }, { deliveryCharge: newCost });
    const { updateQuote } = await import('./rabsQuotes.js');
    await updateQuote(ctx, latest.id, { deliveryCharge: newCost });
  }

  await refreshInvoiceIfAny(ctx, job.id);
  await addTimeline(
    ctx,
    job.id,
    'shipping',
    `Shipping updated${patch.shippingStatus ? ` (${patch.shippingStatus})` : ''}${patch.shippingTrackingNumber ? ` · Tracking: ${patch.shippingTrackingNumber}` : ''}${patch.shippingCost !== undefined ? ` · Cost: ${money(newCost)}` : ''}`
  );
  await recomputeJob(ctx, job.id);
  return getJobShipping(ctx, job.id);
}

// ---- Materials & stock ---------------------------------------------------------

async function availableFor(variantId: string): Promise<number> {
  const [r] = await AppDataSource.query(
    "SELECT COALESCE(SUM(quantity_on_hand - quantity_reserved),0) a FROM stock_items WHERE variant_id = ? AND status IN ('available','reserved')",
    [variantId]
  );
  return Math.max(0, Number(r.a));
}

async function adjustReserved(variantId: string, delta: number) {
  if (!delta) return;
  const rows: Array<{ id: string; onHand: number; reserved: number }> = await AppDataSource.query(
    "SELECT id, quantity_on_hand onHand, quantity_reserved reserved FROM stock_items WHERE variant_id = ? AND status IN ('available','reserved') ORDER BY id",
    [variantId]
  );
  let left = Math.abs(delta);
  for (const r of rows) {
    if (left <= 0) break;
    const room = delta > 0 ? Number(r.onHand) - Number(r.reserved) : Number(r.reserved);
    const take = Math.min(room, left);
    if (take <= 0) continue;
    await AppDataSource.query('UPDATE stock_items SET quantity_reserved = quantity_reserved + ? WHERE id = ?', [delta > 0 ? take : -take, r.id]);
    left -= take;
  }
}

/** CHECK MATERIALS: compare required products/accessories to stock, reserve what's available, flag the rest for purchasing. */
export async function checkMaterials(ctx: Ctx, jobId: string) {
  requireCap(ctx, 'materials');
  const job = await loadJob(ctx, jobId);
  if (!job.convertedAt) throw bad('Convert the quotation to a job first');
  const lines = await R.lines().find({ where: { quoteId: job.acceptedQuoteId!, lineType: In(['product', 'accessory']) } });
  const req = new Map<string, number>();
  for (const l of lines) if (l.productId) req.set(l.productId, round2((req.get(l.productId) || 0) + l.qty));
  const products = req.size ? await R.products().find({ where: { id: In([...req.keys()]) } }) : [];
  const existing = await R.materials().find({ where: { jobId: job.id } });

  for (const item of existing) {
    if (item.variantId && item.qtyReserved > 0 && ['reserved', 'to_order', 'not_tracked'].includes(item.status)) await adjustReserved(item.variantId, -item.qtyReserved);
  }
  const keep = new Map(existing.filter((e) => e.status === 'received' || e.status === 'ordered' || e.status === 'used').map((e) => [e.productId, e]));
  await R.materials().delete({ jobId: job.id, status: In(['reserved', 'to_order', 'not_tracked']) });

  let short = 0;
  for (const p of products) {
    const qty = req.get(p.id)!;
    const kept = keep.get(p.id);
    if (kept) {
      await R.materials().update({ id: kept.id }, { qtyRequired: qty, checkedAt: new Date() });
      if (kept.status === 'ordered') short++;
      continue;
    }
    const units = Math.ceil(qty - 0.0001);
    let reserved = 0;
    let status: RabsMaterialItem['status'] = 'to_order';
    if (p.variantId) {
      const avail = await availableFor(p.variantId);
      reserved = Math.min(avail, units);
      if (reserved > 0) await adjustReserved(p.variantId, reserved);
      status = reserved >= units ? 'reserved' : 'to_order';
    }
    if (status === 'to_order') short++;
    await R.materials().insert({
      organizationId: ctx.orgId,
      jobId: job.id,
      productId: p.id,
      description: p.name,
      unit: p.unit,
      qtyRequired: qty,
      qtyReserved: reserved,
      qtyShort: Math.max(0, units - reserved),
      variantId: p.variantId,
      status,
      checkedAt: new Date()
    });
  }
  const materialsStatus = short > 0 ? 'pending' : 'ready';
  await R.jobs().update({ id: job.id }, { materialsStatus });
  await addTimeline(
    ctx,
    job.id,
    'materials',
    short > 0 ? `Materials checked: ${short} item(s) need ordering — flagged for purchasing` : 'Materials checked: everything in stock and reserved'
  );
  await recomputeJob(ctx, job.id);
  return R.materials().find({ where: { jobId: job.id } });
}

export async function setMaterialStatus(ctx: Ctx, id: string, status: 'ordered' | 'received') {
  requireCap(ctx, 'materials');
  const m = await R.materials().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!m) throw notFound('Material');
  await loadJob(ctx, m.jobId);
  await R.materials().update({ id }, { status, qtyShort: status === 'received' ? 0 : m.qtyShort });
  const all = await R.materials().find({ where: { jobId: m.jobId } });
  const pending = all.some((x) => x.status === 'to_order' || x.status === 'ordered');
  await R.jobs().update({ id: m.jobId }, { materialsStatus: pending ? 'pending' : 'ready' });
  await addTimeline(ctx, m.jobId, 'materials', `${m.description}: marked ${status}${pending ? '' : ' — all materials ready'}`);
  await recomputeJob(ctx, m.jobId);
  return all.map((x) => (x.id === id ? { ...x, status } : x));
}

async function consumeMaterials(jobId: string) {
  const items = await R.materials().find({ where: { jobId, status: In(['reserved', 'received']) } });
  for (const it of items) {
    if (it.status === 'reserved' && it.variantId && it.qtyReserved > 0) {
      let left = it.qtyReserved;
      const rows: Array<{ id: string; reserved: number }> = await AppDataSource.query(
        'SELECT id, quantity_reserved reserved FROM stock_items WHERE variant_id = ? AND quantity_reserved > 0 ORDER BY id',
        [it.variantId]
      );
      for (const r of rows) {
        if (left <= 0) break;
        const take = Math.min(Number(r.reserved), left);
        await AppDataSource.query('UPDATE stock_items SET quantity_reserved = quantity_reserved - ?, quantity_on_hand = quantity_on_hand - ? WHERE id = ?', [take, take, r.id]);
        left -= take;
      }
      await R.materials().update({ id: it.id }, { status: 'used', qtyReserved: it.qtyReserved - left });
    } else {
      await R.materials().update({ id: it.id }, { status: 'used' });
    }
  }
}

// ---- Fitting / delivery bookings, time windows, conflict checks & field work ----

export interface BookingInput {
  type: 'fitting' | 'delivery';
  scheduledDate: string;
  slot?: string;
  startTime?: string | null;
  estimatedDurationHours?: number | null;
  customerAvailability?: string | null;
  staffUserId?: string | null;
  instructions?: string | null;
  allowConflict?: boolean;
}

function validDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(new Date(`${v}T00:00:00Z`).getTime())) throw bad('Choose a valid date');
  return v;
}

function toMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) throw bad(`Invalid time "${hhmm}". Use HH:MM format (e.g. 09:00)`);
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) throw bad(`Time "${hhmm}" out of range`);
  return hh * 60 + mm;
}

function fromMinutes(min: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(min)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function resolveTimeWindow(slot?: string | null, startTime?: string | null, estimatedDurationHours?: number | null) {
  const key = slot || 'AM';
  const def = SLOT_TIME_DEFAULTS[key] || SLOT_TIME_DEFAULTS[key.toUpperCase()] || SLOT_TIME_DEFAULTS.AM;
  const sTime = startTime?.trim() || def.startTime;
  const startMin = toMinutes(sTime);
  const durHours = estimatedDurationHours && estimatedDurationHours > 0 ? round2(estimatedDurationHours) : def.durationHours;
  const endMin = startTime?.trim()
    ? startMin + Math.round(durHours * 60)
    : estimatedDurationHours && estimatedDurationHours > 0
      ? startMin + Math.round(durHours * 60)
      : toMinutes(def.endTime);
  return {
    slot: key,
    startTime: fromMinutes(startMin),
    endTime: fromMinutes(endMin),
    startMin,
    endMin,
    estimatedDurationHours: durHours
  };
}

export async function checkBookingConflicts(
  orgId: string,
  params: {
    staffUserId?: string | null;
    scheduledDate: string;
    slot?: string | null;
    startTime?: string | null;
    estimatedDurationHours?: number | null;
    excludeBookingId?: string | null;
  }
) {
  if (!params.staffUserId) return { hasConflict: false, conflicts: [] as any[] };
  const date = validDate(params.scheduledDate);
  const win = resolveTimeWindow(params.slot, params.startTime, params.estimatedDurationHours);
  const rows: Array<any> = await AppDataSource.query(
    `SELECT b.id, b.job_id jobId, b.type, DATE_FORMAT(b.scheduled_date, '%Y-%m-%d') scheduledDate,
            b.slot, b.start_time startTime, b.end_time endTime, b.estimated_duration_hours estimatedDurationHours,
            j.job_number jobNumber
       FROM rabs_bookings b
       JOIN rabs_jobs j ON j.id = b.job_id
      WHERE b.organization_id = ? AND b.staff_user_id = ? AND b.scheduled_date = ?
        AND b.status IN ('booked', 'in_progress')
        ${params.excludeBookingId ? 'AND b.id <> ?' : ''}`,
    params.excludeBookingId ? [orgId, params.staffUserId, date, params.excludeBookingId] : [orgId, params.staffUserId, date]
  );

  const conflicts = rows.filter((r) => {
    const other = resolveTimeWindow(r.slot, r.startTime, Number(r.estimatedDurationHours || 0));
    return win.startMin < other.endMin && other.startMin < win.endMin;
  }).map((r) => {
    const other = resolveTimeWindow(r.slot, r.startTime, Number(r.estimatedDurationHours || 0));
    return {
      bookingId: String(r.id),
      jobId: String(r.jobId),
      jobNumber: r.jobNumber,
      type: r.type,
      scheduledDate: r.scheduledDate,
      slot: r.slot,
      startTime: other.startTime,
      endTime: other.endTime,
      estimatedDurationHours: other.estimatedDurationHours
    };
  });

  return { hasConflict: conflicts.length > 0, window: { startTime: win.startTime, endTime: win.endTime, estimatedDurationHours: win.estimatedDurationHours }, conflicts };
}

export async function bookWork(ctx: Ctx, jobId: string, input: BookingInput) {
  requireCap(ctx, 'bookings');
  const job = await loadJob(ctx, jobId);
  if (!job.convertedAt) throw bad('Convert the quotation to a job first');
  if (job.closedAt) throw conflict('This job is closed');
  const date = validDate(input.scheduledDate);
  if (date < todayISO() && !ctx.caps.has('admin')) throw bad('The date cannot be in the past');
  if (input.staffUserId) {
    const u = await AppDataSource.query('SELECT id FROM users WHERE id = ? AND organization_id = ? AND deleted_at IS NULL', [input.staffUserId, ctx.orgId]);
    if (!u.length) throw bad('Selected staff member not found');
  }
  const current = await R.bookings().findOne({ where: { jobId: job.id, type: input.type, status: In(['booked', 'in_progress']) } });
  const win = resolveTimeWindow(
    input.slot ?? current?.slot ?? 'AM',
    input.startTime !== undefined ? input.startTime : current?.startTime,
    input.estimatedDurationHours !== undefined ? input.estimatedDurationHours : current?.estimatedDurationHours ?? job.estimatedFittingHours
  );
  const staffId = input.staffUserId !== undefined ? input.staffUserId : (current?.staffUserId ?? null);

  if (staffId) {
    const chk = await checkBookingConflicts(ctx.orgId, {
      staffUserId: staffId,
      scheduledDate: date,
      slot: win.slot,
      startTime: win.startTime,
      estimatedDurationHours: win.estimatedDurationHours,
      excludeBookingId: current?.id ?? null
    });
    if (chk.hasConflict && !(input.allowConflict && ctx.caps.has('admin'))) {
      const c = chk.conflicts[0];
      throw new HttpError(
        409,
        `Fitter/driver already has ${c.type} for ${c.jobNumber} on ${date} (${c.startTime}–${c.endTime}). Choose another slot or staff member.`,
        { conflict: c, conflicts: chk.conflicts }
      );
    }
  }

  let b: RabsBooking;
  if (current) {
    await R.bookings().update(
      { id: current.id },
      {
        scheduledDate: date,
        slot: win.slot,
        startTime: win.startTime,
        endTime: win.endTime,
        estimatedDurationHours: win.estimatedDurationHours,
        customerAvailability: input.customerAvailability !== undefined ? input.customerAvailability : current.customerAvailability,
        staffUserId: staffId,
        instructions: input.instructions !== undefined ? input.instructions : current.instructions
      }
    );
    b = await R.bookings().findOneOrFail({ where: { id: current.id } });
    await addTimeline(ctx, job.id, 'booking', `${cap(input.type)} rescheduled to ${date} (${win.startTime}–${win.endTime})`);
  } else {
    b = await R.bookings().save(
      R.bookings().create({
        organizationId: ctx.orgId,
        jobId: job.id,
        type: input.type,
        scheduledDate: date,
        slot: win.slot,
        startTime: win.startTime,
        endTime: win.endTime,
        estimatedDurationHours: win.estimatedDurationHours,
        customerAvailability: input.customerAvailability?.trim() || job.customerAvailability || null,
        staffUserId: staffId,
        status: 'booked',
        instructions: input.instructions || null,
        checklist: DEFAULT_CHECKLISTS[input.type].map((label) => ({ label, done: false })),
        createdBy: ctx.userId
      })
    );
    const jobUpdate: Partial<RabsJob> = {};
    if (input.type === 'delivery' && !job.requiresDelivery) jobUpdate.requiresDelivery = true;
    if (input.type === 'fitting' && !job.requiresFitting) jobUpdate.requiresFitting = true;
    if (input.customerAvailability !== undefined) jobUpdate.customerAvailability = input.customerAvailability?.trim() || null;
    if (input.type === 'fitting') jobUpdate.estimatedFittingHours = win.estimatedDurationHours;
    if (Object.keys(jobUpdate).length) await R.jobs().update({ id: job.id }, jobUpdate);

    const who = staffId ? (await AppDataSource.query('SELECT first_name f, last_name l FROM users WHERE id = ?', [staffId]))[0] : null;
    await addTimeline(
      ctx,
      job.id,
      'booking',
      `${cap(input.type)} booked for ${date} (${win.startTime}–${win.endTime}, est. ${win.estimatedDurationHours}h)${who ? ` with ${[who.f, who.l].filter(Boolean).join(' ')}` : ''}`
    );
  }

  if (input.customerAvailability !== undefined || input.type === 'fitting') {
    await R.jobs().update(
      { id: job.id },
      {
        ...(input.customerAvailability !== undefined ? { customerAvailability: input.customerAvailability?.trim() || null } : {}),
        ...(input.type === 'fitting' ? { estimatedFittingHours: win.estimatedDurationHours } : {})
      }
    );
  }

  try {
    const cust = await R.customers().findOne({ where: { id: job.rabsCustomerId as any } });
    const addr = job.siteAddress || (cust ? [cust.addressLine1, cust.city, cust.postcode].filter(Boolean).join(', ') : '');
    const start = new Date(`${date}T${win.startTime}:00`);
    const end = new Date(start.getTime() + win.estimatedDurationHours * 3600_000);
    const cal = await upsertCalendarEvent({
      summary: `RABS ${b.type}: ${cust?.name || job.jobNumber}`,
      description: `Job ${job.jobNumber}\n${b.instructions || ''}`,
      location: addr,
      startIso: start.toISOString(),
      endIso: end.toISOString(),
      existingEventId: b.googleCalendarEventId
    });
    if (cal.eventId && cal.eventId !== b.googleCalendarEventId) {
      await R.bookings().update({ id: b.id }, { googleCalendarEventId: cal.eventId });
      b = await R.bookings().findOneOrFail({ where: { id: b.id } });
    }
    if (cust?.email) {
      await notifyEmail({
        to: cust.email,
        subject: `${cap(b.type)} booked — ${date} (${win.startTime}–${win.endTime})`,
        html: `<p>Hi ${cust.name},</p><p>Your <strong>${b.type}</strong> is booked for <strong>${date}</strong> (${win.startTime}–${win.endTime}, est. ${win.estimatedDurationHours}h).</p>`,
        text: `Your ${b.type} is booked for ${date} (${win.startTime}–${win.endTime}).`
      });
    }
    if (cust?.phone) {
      const lh = resolveLetterhead(ctx.settings);
      const tpl = whatsappTemplates.fittingScheduled({
        customerName: cust.name,
        jobNumber: job.jobNumber,
        type: b.type,
        date,
        timeWindow: `${win.startTime}–${win.endTime}`,
        durationHours: win.estimatedDurationHours,
        address: addr,
        businessName: lh.businessName || undefined
      });
      const wa = await notifyWhatsApp({ to: cust.phone, ...tpl });
      if (wa.sent) await addTimeline(ctx, job.id, 'notification', `${cap(b.type)} WhatsApp notification sent to ${cust.phone}`);
    }
  } catch (e: any) {
    console.warn('[bookWork] calendar/notify', e?.message || e);
  }

  await recomputeJob(ctx, job.id);
  return b;
}

export async function updateBooking(ctx: Ctx, bookingId: string, input: Partial<BookingInput>) {
  requireCap(ctx, 'bookings');
  const b = await R.bookings().findOne({ where: { id: bookingId, organizationId: ctx.orgId } });
  if (!b) throw notFound('Booking');
  return bookWork(ctx, b.jobId, {
    type: input.type || b.type,
    scheduledDate: input.scheduledDate || dateOnly(b.scheduledDate),
    slot: input.slot ?? b.slot,
    startTime: input.startTime !== undefined ? input.startTime : b.startTime,
    estimatedDurationHours: input.estimatedDurationHours !== undefined ? input.estimatedDurationHours : b.estimatedDurationHours,
    customerAvailability: input.customerAvailability !== undefined ? input.customerAvailability : b.customerAvailability,
    staffUserId: input.staffUserId !== undefined ? input.staffUserId : b.staffUserId,
    instructions: input.instructions !== undefined ? input.instructions : b.instructions,
    allowConflict: input.allowConflict
  });
}

/** Log / send a payment reminder (deposit, balance, overdue). */
export async function createPaymentReminder(
  ctx: Ctx,
  jobId: string,
  input: {
    kind?: 'deposit' | 'balance' | 'overdue';
    channel?: 'email' | 'sms' | 'whatsapp' | 'call' | 'note';
    dueDate?: string | null;
    notes?: string | null;
    send?: boolean;
  }
) {
  requireCap(ctx, 'payments');
  const job = await loadJob(ctx, jobId);
  const customer = await R.customers().findOneOrFail({ where: { id: job.rabsCustomerId as any } });
  const kind = input.kind || (job.paidAmount < job.depositRequired - 0.005 ? 'deposit' : 'balance');
  const channel = input.channel || 'note';
  let outcome: string | null = null;
  let sentAt: Date | null = null;

  if (input.send !== false && (channel === 'email' || channel === 'sms' || channel === 'whatsapp')) {
    const amount = kind === 'deposit' ? Math.max(0, job.depositRequired - job.paidAmount) : job.balanceDue;
    const body = `Reminder: ${kind} payment of £${amount.toFixed(2)} is due for job ${job.jobNumber}.`;
    if (channel === 'email') {
      const mail = await notifyEmail({
        to: customer.email,
        subject: `Payment reminder — ${job.jobNumber}`,
        html: `<p>Hi ${customer.name},</p><p>${body}</p>${input.notes ? `<p>${input.notes}</p>` : ''}`,
        text: body
      });
      outcome = mail.sent ? 'email_sent' : `email_skipped:${mail.reason || 'failed'}`;
      if (mail.sent) sentAt = new Date();
    } else if (channel === 'whatsapp') {
      const lh = resolveLetterhead(ctx.settings);
      const tpl = whatsappTemplates.depositDue({
        customerName: customer.name,
        jobNumber: job.jobNumber,
        depositRequired: Number(job.depositRequired),
        outstanding: amount,
        dueDate: input.dueDate || job.paymentDueDate,
        businessName: lh.businessName || undefined
      });
      const wa = await notifyWhatsApp({ to: customer.phone, ...tpl });
      outcome = wa.sent ? 'whatsapp_sent' : `whatsapp_skipped:${wa.reason || 'failed'}`;
      if (wa.sent) sentAt = new Date();
    } else {
      const sms = await notifySms({ to: customer.phone, body });
      outcome = sms.sent ? 'sms_sent' : `sms_skipped:${sms.reason || 'failed'}`;
      if (sms.sent) sentAt = new Date();
    }
  } else if (channel === 'call' || channel === 'note') {
    outcome = input.notes?.trim() || 'logged';
    sentAt = new Date();
  }

  const row = await R.reminders().save(
    R.reminders().create({
      organizationId: ctx.orgId,
      jobId: job.id,
      rabsCustomerId: customer.id,
      kind,
      channel,
      dueDate: input.dueDate || null,
      sentAt,
      outcome,
      notes: input.notes || null,
      createdBy: ctx.userId
    })
  );
  await addTimeline(ctx, job.id, 'payment', `Payment reminder (${kind}/${channel})${outcome ? `: ${outcome}` : ''}`);
  return row;
}

export async function listPaymentReminders(ctx: Ctx, jobId: string) {
  requireCap(ctx, 'payments', 'reports');
  await loadJob(ctx, jobId);
  return R.reminders().find({ where: { jobId, organizationId: ctx.orgId }, order: { id: 'DESC' } });
}

export async function sendJobNotification(
  ctx: Ctx,
  jobId: string,
  input: { channel: 'email' | 'whatsapp' | 'both'; subject?: string; message?: string; template?: string }
) {
  requireCap(ctx, 'customers', 'appointments', 'bookings', 'payments', 'quotes');
  const job = await loadJob(ctx, jobId);
  const customer = await R.customers().findOneOrFail({ where: { id: job.rabsCustomerId as any } });
  const lh = resolveLetterhead(ctx.settings);
  const msg = input.message?.trim() || `Update regarding your RABS job ${job.jobNumber}.`;
  const results: Record<string, unknown> = {};

  if (input.channel === 'email' || input.channel === 'both') {
    results.email = await notifyEmail({
      to: customer.email,
      subject: input.subject?.trim() || `${lh.businessName || 'RABS'} — Job ${job.jobNumber}`,
      html: `<p>Hi ${customer.name},</p><p>${msg.replace(/\n/g, '<br/>')}</p>`,
      text: msg
    });
  }
  if (input.channel === 'whatsapp' || input.channel === 'both') {
    results.whatsapp = await notifyWhatsApp({ to: customer.phone, body: msg });
  }
  await addTimeline(ctx, job.id, 'notification', `Customer notification (${input.channel}) triggered`);
  return results;
}

async function loadBooking(ctx: Ctx, id: string) {
  const b = await R.bookings().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!b) throw notFound('Booking');
  await loadJob(ctx, b.jobId);
  if (!ctx.caps.has('bookings') && b.staffUserId !== ctx.userId) throw new HttpError(403, 'This booking is not assigned to you');
  requireCap(ctx, 'fieldwork', 'bookings');
  return b;
}

export async function cancelBooking(ctx: Ctx, id: string) {
  requireCap(ctx, 'bookings');
  const b = await loadBooking(ctx, id);
  if (b.status === 'complete') throw conflict('Completed work cannot be cancelled');
  await R.bookings().update({ id }, { status: 'cancelled' });
  await addTimeline(ctx, b.jobId, 'booking', `${cap(b.type)} on ${dateOnly(b.scheduledDate)} cancelled`);
  return recomputeJob(ctx, b.jobId);
}

export async function startBooking(ctx: Ctx, id: string) {
  const b = await loadBooking(ctx, id);
  if (b.status === 'complete' || b.status === 'cancelled') throw conflict(`This ${b.type} is ${b.status}`);
  if (b.status === 'booked') {
    const now = new Date();
    await R.bookings().update({ id }, { status: 'in_progress', startedAt: now });
    await R.jobs().update({ id: b.jobId }, { workStartedAt: now });
    await addTimeline(ctx, b.jobId, 'fieldwork', `${cap(b.type)} started on site`);
  }
  await recomputeJob(ctx, b.jobId);
  return R.bookings().findOneOrFail({ where: { id } });
}

export async function updateChecklist(ctx: Ctx, id: string, checklist: Array<{ label: string; done: boolean }>, notes?: string | null) {
  const b = await loadBooking(ctx, id);
  if (b.status === 'complete') throw conflict('This work is already complete');
  await R.bookings().update({ id }, { checklist, ...(notes !== undefined ? { completionNotes: notes || null } : {}) });
  return R.bookings().findOneOrFail({ where: { id } });
}

export async function addBookingPhotos(ctx: Ctx, id: string, kind: 'before' | 'after', files: Express.Multer.File[]) {
  const b = await loadBooking(ctx, id);
  if (!files?.length) throw bad('Choose at least one photo');
  const saved: RabsFile[] = [];
  for (const f of files) {
    const { url, key, mimeType, sizeBytes } = await storeFile(ctx.orgId, `jobs/${b.jobId}/${b.type}`, f, { imagesOnly: true, maxMb: 50 });
    saved.push(
      await R.files().save(
        R.files().create({ organizationId: ctx.orgId, jobId: b.jobId, bookingId: b.id, kind, url, storageKey: key, mimeType, sizeBytes, uploadedBy: ctx.userId })
      )
    );
  }
  await addTimeline(ctx, b.jobId, 'photo', `${saved.length} ${kind} photo(s) added (${b.type})`);
  return saved;
}

export async function saveSignature(ctx: Ctx, id: string, dataUrl: string, signedName: string) {
  const b = await loadBooking(ctx, id);
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl || '');
  if (!m) throw bad('Signature image is missing — ask the customer to sign in the box');
  const fmt = m[1].toLowerCase() === 'jpg' ? 'jpeg' : m[1].toLowerCase();
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length < 200) throw bad('The signature looks empty — ask the customer to sign again');
  if (buffer.length > 5 * 1024 * 1024) throw bad('Signature image is too large');
  const { url, key, mimeType, sizeBytes } = await storeFile(
    ctx.orgId,
    `jobs/${b.jobId}/signatures`,
    { buffer, originalname: `signature.${fmt === 'png' ? 'png' : fmt === 'webp' ? 'webp' : 'jpg'}`, mimetype: `image/${fmt}`, size: buffer.length },
    { imagesOnly: true }
  );
  const f = await R.files().save(
    R.files().create({ organizationId: ctx.orgId, jobId: b.jobId, bookingId: b.id, kind: 'signature', url, storageKey: key, mimeType, sizeBytes, caption: `Signed by ${signedName}`, uploadedBy: ctx.userId })
  );
  await R.bookings().update({ id }, { signatureFileId: f.id, signedName: signedName.trim(), signedAt: new Date() });
  await addTimeline(ctx, b.jobId, 'signature', `Customer signed off (${signedName.trim()})`);
  return R.bookings().findOneOrFail({ where: { id } });
}

export async function completeBooking(ctx: Ctx, id: string, notes?: string | null) {
  const b = await loadBooking(ctx, id);
  if (b.status === 'complete') return recomputeJob(ctx, b.jobId);
  if (b.status === 'cancelled') throw conflict('This booking was cancelled');
  if (!b.signatureFileId) throw bad('The customer must sign before the job can be completed');

  const job = await loadJob(ctx, b.jobId);
  const beforeStage = b.type === 'delivery' ? 'delivery_before' : 'fitting_before';
  const afterStage = b.type === 'delivery' ? 'delivery_after' : 'fitting_after';
  await assertRequiredMedia(ctx.orgId, beforeStage, job, b);
  await assertRequiredMedia(ctx.orgId, afterStage, job, b);
  await assertRequiredMedia(ctx.orgId, 'completion', job, b);

  await R.bookings().update({ id }, { status: 'complete', completedAt: new Date(), ...(notes ? { completionNotes: notes } : {}) });
  const open = (b.checklist || []).filter((c) => !c.done).length;
  await addTimeline(ctx, b.jobId, 'fieldwork', `${cap(b.type)} completed${open ? ` (${open} checklist item(s) not ticked)` : ''}`);
  const afterJob = await recomputeJob(ctx, b.jobId);
  if (afterJob.completedAt) {
    await consumeMaterials(b.jobId);
    await addTimeline(ctx, b.jobId, 'complete', 'All work complete — ready to collect balance');
  }
  return afterJob;
}

export async function myWork(ctx: Ctx, scope: 'today' | 'upcoming' | 'all' = 'upcoming') {
  requireCap(ctx, 'fieldwork');
  const today = todayISO();
  const office = isOfficeUser(ctx);
  const where = scope === 'today' ? 'b.scheduled_date = ?' : scope === 'upcoming' ? "(b.scheduled_date >= ? OR b.status = 'in_progress')" : '1=1 OR ? IS NULL';
  const rows = await AppDataSource.query(
    `SELECT b.id, b.job_id jobId, b.type, DATE_FORMAT(b.scheduled_date, '%Y-%m-%d') scheduledDate, b.slot,
            b.start_time startTime, b.end_time endTime, b.estimated_duration_hours estimatedDurationHours,
            b.customer_availability customerAvailability, b.status, b.instructions,
            j.job_number jobNumber, j.status jobStatus, c.name customerName, c.phone customerPhone,
            COALESCE(j.site_address, CONCAT_WS(', ', c.address_line1, c.address_line2, c.city, c.postcode)) address
       FROM rabs_bookings b
       JOIN rabs_jobs j ON j.id = b.job_id
       JOIN rabs_customers c ON c.id = j.rabs_customer_id
      WHERE b.organization_id = ? AND b.staff_user_id = ? AND b.status <> 'cancelled' AND (${where})
      ORDER BY b.scheduled_date ASC, b.start_time ASC, b.slot ASC LIMIT 200`,
    [ctx.orgId, ctx.userId, today]
  );
  if (office) return rows;
  return rows.map((r: any) => ({
    ...r,
    customerName: String(r.customerName || '').trim().split(/\s+/)[0] || 'Customer'
  }));
}

// ---- Issue / snag, close, reopen ----------------------------------------------------

export async function raiseIssue(ctx: Ctx, jobId: string, note: string) {
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) {
    requireCap(ctx, 'customers', 'admin');
    await R.jobs().update({ id: job.id }, { closedAt: null, hasIssue: true, issueNote: note.trim() });
    await addTimeline(ctx, job.id, 'reopened', `Job reopened for a snag after closing: ${note.trim()}`);
    return recomputeJob(ctx, job.id);
  }
  await R.jobs().update({ id: job.id }, { hasIssue: true, issueNote: note.trim() });
  await addTimeline(ctx, job.id, 'issue', `Issue / snag raised: ${note.trim()}`);
  return recomputeJob(ctx, job.id);
}

export async function resolveIssue(ctx: Ctx, jobId: string, note?: string | null) {
  requireCap(ctx, 'customers', 'bookings');
  const job = await loadJob(ctx, jobId);
  if (!job.hasIssue) return recomputeJob(ctx, job.id);
  await R.jobs().update({ id: job.id }, { hasIssue: false });
  await addTimeline(ctx, job.id, 'issue', `Issue resolved${note ? `: ${note}` : ''}`);
  return recomputeJob(ctx, job.id);
}

export async function closeJob(ctx: Ctx, jobId: string, opts: { force?: boolean; reason?: string | null }) {
  requireCap(ctx, 'payments', 'admin');
  let job = await loadJob(ctx, jobId);
  if (job.closedAt) return job;
  job = await recomputeJob(ctx, job.id);
  const ready = job.status === 'FULLY_PAID';
  if (!ready) {
    if (!opts.force) throw conflict(job.balanceDue > 0.005 ? `There is still ${money(job.balanceDue)} to collect` : 'Finish the work before closing the job');
    requireCap(ctx, 'admin');
    if (!opts.reason?.trim()) throw bad('Give a reason for closing early');
  }
  if (!opts.force) {
    await assertRequiredMedia(ctx.orgId, 'job_close', job);
  }
  await R.jobs().update({ id: job.id }, { closedAt: new Date() });
  await addTimeline(ctx, job.id, 'closed', ready ? 'Job closed — fully paid and complete' : `Job closed early by admin: ${opts.reason}`);
  return recomputeJob(ctx, job.id);
}

export async function reopenJob(ctx: Ctx, jobId: string) {
  requireCap(ctx, 'admin');
  const job = await loadJob(ctx, jobId);
  await R.jobs().update({ id: job.id }, { closedAt: null });
  await addTimeline(ctx, job.id, 'reopened', 'Job reopened by admin');
  return recomputeJob(ctx, job.id);
}

// ---- Delete a job (admin only: mistakes / test records) ---------------------------

export async function deleteJob(ctx: Ctx, jobId: string, opts: { confirm: string; reason?: string | null; deleteCustomer?: boolean }) {
  requireCap(ctx, 'admin');
  const job = await loadJob(ctx, jobId);
  if ((opts.confirm || '').trim().toUpperCase() !== job.jobNumber.toUpperCase()) throw bad(`Type the job number ${job.jobNumber} to confirm`);
  const materials = await R.materials().find({ where: { jobId: job.id } });
  for (const m of materials) {
    if (!m.variantId || m.qtyReserved <= 0) continue;
    if (m.status !== 'used') await adjustReserved(m.variantId, -m.qtyReserved);
    else {
      const [row] = await AppDataSource.query(
        "SELECT id FROM stock_items WHERE variant_id = ? AND status IN ('available','reserved') ORDER BY id LIMIT 1",
        [m.variantId]
      );
      if (row) await AppDataSource.query('UPDATE stock_items SET quantity_on_hand = quantity_on_hand + ? WHERE id = ?', [m.qtyReserved, row.id]);
    }
  }
  const files = await R.files().find({ where: { jobId: job.id } });
  const { removeStoredFile } = await import('./rabsCore.js');
  for (const f of files) await removeStoredFile(f.storageKey).catch(() => undefined);

  const customer = await AppDataSource.query('SELECT id, customer_id coreId, name FROM rabs_customers WHERE id = ?', [job.rabsCustomerId]);
  await AppDataSource.transaction(async (em) => {
    const q = (sql: string) => em.query(sql, [job.id]);
    await q('DELETE a FROM rabs_room_accessories a JOIN rabs_rooms r ON r.id = a.room_id WHERE r.job_id = ?');
    await q('DELETE l FROM rabs_quote_lines l JOIN rabs_quotes qt ON qt.id = l.quote_id WHERE qt.job_id = ?');
    for (const t of [
      'rabs_rooms', 'rabs_measurements', 'rabs_appointments', 'rabs_quotes', 'rabs_variations',
      'rabs_invoices', 'rabs_payments', 'rabs_material_items', 'rabs_bookings', 'rabs_files',
      'rabs_timeline', 'rabs_payment_reminders', 'rabs_reminder_logs'
    ]) {
      await q(`DELETE FROM ${t} WHERE job_id = ?`);
    }
    await q('DELETE FROM rabs_jobs WHERE id = ?');
    await em.query(
      "INSERT INTO rabs_price_audit (organization_id, entity, entity_id, entity_label, field, old_value, new_value, changed_by) VALUES (?, 'job', ?, ?, 'deleted', ?, ?, ?)",
      [ctx.orgId, job.id, `${job.jobNumber} — ${customer[0]?.name ?? ''}`.slice(0, 255), job.status, (opts.reason || 'Deleted by admin').slice(0, 255), ctx.userId]
    );
  });

  let customerDeleted = false;
  if (opts.deleteCustomer && customer[0]) {
    const [{ n }] = await AppDataSource.query('SELECT COUNT(*) n FROM rabs_jobs WHERE rabs_customer_id = ?', [customer[0].id]);
    if (Number(n) === 0) {
      await AppDataSource.query('DELETE FROM rabs_customers WHERE id = ?', [customer[0].id]);
      customerDeleted = true;
      if (customer[0].coreId) {
        const coreId = customer[0].coreId;
        const tag = `RABS-C${customer[0].id}`;
        try {
          await AppDataSource.query('DELETE FROM customer_addresses WHERE customer_id = ?', [coreId]);
          await AppDataSource.query('DELETE FROM customers WHERE id = ? AND customer_number = ?', [coreId, tag]);
        } catch {
          await AppDataSource.query('UPDATE customers SET deleted_at = NOW() WHERE id = ? AND customer_number = ?', [coreId, tag]).catch(() => undefined);
        }
      }
    }
  }
  return { deleted: job.jobNumber, customerDeleted };
}
