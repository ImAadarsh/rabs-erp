import { In, Not } from 'typeorm';
import { AppDataSource } from '@config/data-source.js';
import {
  RabsJob, RabsMeasurement, RabsRoom, RabsRoomAccessory, RabsProduct, RabsLabourRule, RabsQuote, RabsQuoteLine, RabsPriceAudit, RabsCustomer
} from '@entities/rabs/RabsEntities.js';
import {
  Ctx, bad, conflict, notFound, loadJob, nextNumber, addTimeline, recomputeJob, requireCap, getSettings,
  effectiveDepositRule, assertRequiredMedia
} from './rabsCore.js';
import { productQuantity, accessoryQuantity, labourCharge, quoteTotals, depositRequired, round2, m2ToSqyd, type RoomDims } from './rabsCalc.js';
import { notifyEmail, notifyWhatsApp, whatsappTemplates } from './rabsNotify.js';
import { buildQuotePdfBuffer, resolveLetterhead, type PrintOptions } from './rabsPdf.js';

const R = {
  jobs: () => AppDataSource.getRepository(RabsJob),
  meas: () => AppDataSource.getRepository(RabsMeasurement),
  rooms: () => AppDataSource.getRepository(RabsRoom),
  acc: () => AppDataSource.getRepository(RabsRoomAccessory),
  products: () => AppDataSource.getRepository(RabsProduct),
  labour: () => AppDataSource.getRepository(RabsLabourRule),
  quotes: () => AppDataSource.getRepository(RabsQuote),
  lines: () => AppDataSource.getRepository(RabsQuoteLine)
};

type LineDraft = Omit<RabsQuoteLine, 'id' | 'quoteId'>;

const UNIT_LABEL: Record<string, string> = { m2: 'm²', sqyd: 'sq yd', linear_m: 'm', item: 'each', pack: 'pack', roll: 'roll', stair: 'stair' };
export const unitLabel = (u: string) => UNIT_LABEL[u] ?? u;

function pickLabourRules(rules: RabsLabourRule[], product: RabsProduct, room: RabsRoom): RabsLabourRule[] {
  const forCat = rules.filter((r) => r.category === product.category);
  const pool = forCat.length ? forCat : rules.filter((r) => r.category === 'ANY' && product.kind === 'flooring');
  const name = room.name.toLowerCase();
  const chosen = pool.filter((r) => !r.roomType || name.includes(r.roomType.toLowerCase()));
  return chosen.filter((r) => r.basis !== 'per_stair' || room.stairs > 0);
}

/** Decorate quote and line objects with canonical + converted area fields (m² & sq yd). */
export async function decorateQuotePayload(
  ctx: Pick<Ctx, 'orgId' | 'settings'>,
  q: RabsQuote,
  lines: RabsQuoteLine[],
  job?: RabsJob | null
) {
  const rooms = q.measurementId
    ? await R.rooms().find({ where: { measurementId: q.measurementId }, order: { sortOrder: 'ASC', id: 'ASC' } })
    : [];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  let totalAreaM2 = round2(rooms.reduce((s, r) => s + Number(r.areaM2 || 0), 0));
  let totalAreaSqyd = round2(rooms.reduce((s, r) => s + Number(r.areaSqyd || m2ToSqyd(r.areaM2 || 0)), 0));
  if (totalAreaM2 === 0) {
    for (const l of lines) {
      if (l.meta?.areaM2) totalAreaM2 = round2(totalAreaM2 + Number(l.meta.areaM2));
      else if (l.unit === 'm2') totalAreaM2 = round2(totalAreaM2 + Number(l.qty || 0));
      else if (l.unit === 'sqyd') totalAreaSqyd = round2(totalAreaSqyd + Number(l.qty || 0));
    }
    if (totalAreaM2 > 0 && totalAreaSqyd === 0) totalAreaSqyd = m2ToSqyd(totalAreaM2);
    if (totalAreaSqyd > 0 && totalAreaM2 === 0) totalAreaM2 = round2(totalAreaSqyd / 1.19599);
  }

  const linesOut = lines.map((l) => {
    const r = l.roomId ? roomMap.get(l.roomId) : undefined;
    const areaM2 = l.meta?.areaM2 ?? r?.areaM2 ?? (l.unit === 'm2' ? l.qty : null);
    const areaSqyd = l.meta?.areaSqyd ?? r?.areaSqyd ?? (areaM2 !== null ? m2ToSqyd(Number(areaM2)) : l.unit === 'sqyd' ? l.qty : null);
    return {
      ...l,
      ...(areaM2 !== null ? { areaM2: round2(Number(areaM2)), sqm: round2(Number(areaM2)) } : {}),
      ...(areaSqyd !== null ? { areaSqyd: round2(Number(areaSqyd)), sqyd: round2(Number(areaSqyd)) } : {}),
      originalUnit: r?.areaUnit ?? (l.unit === 'sqyd' ? 'sqyd' : l.unit === 'm2' ? 'm2' : undefined)
    };
  });

  const resolvedJob = job ?? (await R.jobs().findOne({ where: { id: q.jobId } }));
  const displayAreaUnit = resolvedJob?.areaUnit || ctx.settings.defaultAreaUnit || 'm2';

  return {
    quote: {
      ...q,
      totalAreaM2,
      totalAreaSqyd,
      sqm: totalAreaM2,
      sqyd: totalAreaSqyd,
      displayAreaUnit
    },
    lines: linesOut
  };
}

/** Build every quote line automatically from the measured rooms — no retyping. */
export async function buildLinesFromMeasurement(ctx: Ctx, measurementId: string): Promise<LineDraft[]> {
  const rooms = await R.rooms().find({ where: { measurementId }, order: { sortOrder: 'ASC', id: 'ASC' } });
  if (!rooms.length) throw bad('Add at least one room before creating the quotation');
  const productIds = new Set<string>();
  rooms.forEach((r) => r.productId && productIds.add(r.productId));
  const accs = await R.acc().find({ where: { roomId: In(rooms.map((r) => r.id)) } });
  accs.forEach((a) => productIds.add(a.productId));
  const products = productIds.size ? await R.products().find({ where: { id: In([...productIds]) } }) : [];
  const pmap = new Map(products.map((p) => [p.id, p]));
  const rules = await R.labour().find({ where: { organizationId: ctx.orgId, isActive: true } });

  const lines: LineDraft[] = [];
  let order = 0;
  const missing = rooms.filter((r) => !r.productId).map((r) => r.name);
  if (missing.length) throw bad(`Choose a product for: ${missing.join(', ')}`);

  for (const room of rooms) {
    const p = pmap.get(room.productId!)!;
    const dims: RoomDims = { lengthM: room.lengthM, widthM: room.widthM, areaM2: room.areaM2, areaSqyd: room.areaSqyd, perimeterM: room.perimeterM };
    const qty = round2(room.productQty ?? productQuantity(p, dims));
    const meta = {
      lengthM: room.lengthM,
      widthM: room.widthM,
      areaM2: room.areaM2,
      areaSqyd: room.areaSqyd,
      perimeterM: room.perimeterM,
      areaUnit: room.areaUnit,
      category: p.category
    };
    lines.push({
      roomId: room.id,
      roomName: room.name,
      lineType: 'product',
      productId: p.id,
      description: `${p.name}${p.colour ? ` — ${p.colour}` : ''}`,
      qty,
      unit: p.unit,
      unitCost: p.costPrice,
      unitPrice: p.sellPrice,
      lineCost: round2(qty * p.costPrice),
      lineTotal: round2(qty * p.sellPrice),
      meta,
      sortOrder: order++
    });
    for (const a of accs.filter((x) => x.roomId === room.id)) {
      const ap = pmap.get(a.productId);
      if (!ap) continue;
      lines.push({
        roomId: room.id,
        roomName: room.name,
        lineType: 'accessory',
        productId: ap.id,
        description: ap.name,
        qty: a.qty,
        unit: ap.unit,
        unitCost: ap.costPrice,
        unitPrice: ap.sellPrice,
        lineCost: round2(a.qty * ap.costPrice),
        lineTotal: round2(a.qty * ap.sellPrice),
        meta: null,
        sortOrder: order++
      });
    }
    for (const rule of pickLabourRules(rules, p, room)) {
      const l = labourCharge(rule, dims, room.stairs, p.calcMethod === 'per_item' ? qty : 1);
      if (l.total <= 0) continue;
      lines.push({
        roomId: room.id,
        roomName: room.name,
        lineType: 'labour',
        productId: null,
        description: rule.name,
        qty: l.qty,
        unit: l.unit,
        unitCost: l.unitCost,
        unitPrice: l.unitPrice,
        lineCost: l.cost,
        lineTotal: l.total,
        meta: { labourRuleId: rule.id, basis: rule.basis, areaM2: room.areaM2, areaSqyd: room.areaSqyd },
        sortOrder: order++
      });
    }
  }
  return lines;
}

async function applyTotals(ctx: Ctx, quote: RabsQuote) {
  const lines = await R.lines().find({ where: { quoteId: quote.id } });
  const job = await R.jobs().findOne({ where: { id: quote.jobId } });
  const s = ctx.settings;
  let t;
  try {
    t = quoteTotals({ lines, discountType: quote.discountType, discountValue: quote.discountValue, deliveryCharge: quote.deliveryCharge, vatRate: quote.vatRate });
  } catch (e: any) {
    throw bad(e.message);
  }
  const depRule = effectiveDepositRule(s, job, quote);
  const deposit = depositRequired(t.total, depRule);
  await R.quotes().update(
    { id: quote.id },
    {
      subtotal: t.subtotal,
      discountAmount: t.discountAmount,
      deliveryCharge: t.deliveryCharge,
      netTotal: t.netTotal,
      vatAmount: t.vatAmount,
      total: t.total,
      depositRequired: deposit,
      costTotal: t.costTotal,
      marginAmount: t.marginAmount,
      marginPercent: t.marginPercent
    }
  );
}

async function writeLines(quoteId: string, lines: LineDraft[]) {
  await R.lines().delete({ quoteId });
  if (lines.length) await R.lines().insert(lines.map((l) => ({ ...l, quoteId })));
}

/** Extra lines typed on the quote (not from the measurement) survive a rebuild, as long as their room still exists. */
async function customLinesToKeep(fromQuoteId: string | null, rooms: Set<string>, startOrder: number): Promise<LineDraft[]> {
  if (!fromQuoteId) return [];
  const custom = await R.lines().find({ where: { quoteId: fromQuoteId, lineType: 'custom' }, order: { sortOrder: 'ASC', id: 'ASC' } });
  return custom
    .filter((l) => !l.roomId || rooms.has(l.roomId))
    .map(({ id: _i, quoteId: _q, ...l }, i) => ({ ...l, sortOrder: startOrder + i }));
}

/** CREATE QUOTATION: builds (or rebuilds the current draft) from the measurement. Sent quotes get a new version. */
export async function createQuoteFromMeasurement(ctx: Ctx, jobId: string) {
  requireCap(ctx, 'quotes');
  const job = await loadJob(ctx, jobId);
  if (job.closedAt) throw conflict('This job is closed');
  if (job.acceptedQuoteId) throw conflict('A quotation has already been accepted for this job');
  await assertRequiredMedia(ctx.orgId, 'measurement', job);
  const m = await R.meas().findOne({ where: { jobId: job.id }, order: { id: 'DESC' } });
  if (!m) throw bad('Measure the rooms first (START MEASUREMENT)');
  const lines = await buildLinesFromMeasurement(ctx, m.id);
  const settings = await getSettings(ctx.orgId);
  const [latest] = await R.quotes().find({ where: { jobId: job.id }, order: { id: 'DESC' }, take: 1 });

  let quote: RabsQuote;
  if (latest && latest.status === 'draft') {
    quote = latest;
    await addTimeline(ctx, job.id, 'quote', `Quotation ${quote.quoteNumber} v${quote.version} rebuilt from latest measurements`);
  } else {
    const quoteNumber = latest ? latest.quoteNumber : await nextNumber(ctx.orgId, 'quote');
    const version = latest ? latest.version + 1 : 1;
    if (latest && latest.status === 'sent') await R.quotes().update({ id: latest.id }, { status: 'superseded' });
    const valid = new Date(Date.now() + settings.quoteValidityDays * 86400000);
    const defaultDelivery =
      latest?.deliveryCharge ??
      (Number(job.shippingCost || 0) > 0 ? Number(job.shippingCost) : job.requiresDelivery ? settings.defaultDeliveryCharge : 0);
    quote = await R.quotes().save(
      R.quotes().create({
        organizationId: ctx.orgId,
        jobId: job.id,
        measurementId: m.id,
        quoteNumber,
        version,
        status: 'draft',
        discountType: latest?.discountType ?? 'none',
        discountValue: latest?.discountValue ?? 0,
        deliveryCharge: defaultDelivery,
        vatRate: settings.vatRate,
        depositMode: latest?.depositMode ?? job.depositMode ?? null,
        depositPercent: latest?.depositPercent ?? job.depositPercent ?? null,
        depositFixedAmount: latest?.depositFixedAmount ?? job.depositFixedAmount ?? null,
        notes: latest?.notes ?? null,
        validUntil: valid.toISOString().slice(0, 10),
        createdBy: ctx.userId,
        subtotal: 0, discountAmount: 0, netTotal: 0, vatAmount: 0, total: 0, depositRequired: 0, costTotal: 0, marginAmount: 0, marginPercent: 0
      })
    );
    await addTimeline(ctx, job.id, 'quote', `Quotation ${quoteNumber} v${version} created automatically from ${new Set(lines.map((l) => l.roomId)).size} room(s)`);
  }
  const roomIds = new Set(lines.map((l) => l.roomId).filter(Boolean) as string[]);
  const kept = await customLinesToKeep(latest?.id ?? null, roomIds, lines.length);
  await writeLines(quote.id, [...lines, ...kept]);
  await R.meas().update({ id: m.id }, { status: 'complete' });
  await applyTotals(ctx, quote);
  await recomputeJob(ctx, job.id);
  const fresh = await R.quotes().findOneOrFail({ where: { id: quote.id } });
  const freshLines = await R.lines().find({ where: { quoteId: fresh.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
  return (await decorateQuotePayload(ctx, fresh, freshLines, job)).quote;
}

/**
 * Rooms changed after the quote was drafted: refresh the draft so the quote always matches the measurement.
 * Sent quotes are left alone (the next CREATE QUOTATION makes a new version). Returns true if a draft was refreshed.
 */
export async function refreshDraftFromMeasurement(ctx: Ctx, jobId: string): Promise<boolean> {
  const [latest] = await R.quotes().find({ where: { jobId }, order: { id: 'DESC' }, take: 1 });
  if (!latest || latest.status !== 'draft' || !ctx.caps.has('quotes')) return false;
  const m = await R.meas().findOne({ where: { jobId }, order: { id: 'DESC' } });
  if (!m) return false;
  const roomCount = await R.rooms().count({ where: { measurementId: m.id } });
  if (!roomCount) {
    const custom = await customLinesToKeep(latest.id, new Set(), 0);
    await writeLines(latest.id, custom);
    await applyTotals(ctx, latest);
    return true;
  }
  let lines: LineDraft[];
  try {
    lines = await buildLinesFromMeasurement(ctx, m.id);
  } catch {
    return false;
  }
  const roomIds = new Set(lines.map((l) => l.roomId).filter(Boolean) as string[]);
  await writeLines(latest.id, [...lines, ...(await customLinesToKeep(latest.id, roomIds, lines.length))]);
  await applyTotals(ctx, latest);
  await addTimeline(ctx, jobId, 'quote', `Quotation ${latest.quoteNumber} v${latest.version} updated automatically after a room change`);
  return true;
}

async function loadQuote(ctx: Ctx, id: string) {
  const q = await R.quotes().findOne({ where: { id, organizationId: ctx.orgId } });
  if (!q) throw notFound('Quotation');
  await loadJob(ctx, q.jobId);
  return q;
}

function assertDraft(q: RabsQuote) {
  if (q.status !== 'draft') throw conflict(`This quotation is ${q.status}. Use REVISE to make a new version.`);
}

export async function getQuote(ctx: Ctx, id: string) {
  requireCap(ctx, 'quotes', 'view_prices');
  const q = await loadQuote(ctx, id);
  const lines = await R.lines().find({ where: { quoteId: q.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
  return decorateQuotePayload(ctx, q, lines);
}

export interface QuotePatch {
  discountType?: 'none' | 'percent' | 'fixed';
  discountValue?: number;
  deliveryCharge?: number;
  depositMode?: 'percent' | 'fixed' | 'none' | null;
  depositPercent?: number | null;
  depositFixedAmount?: number | null;
  notes?: string | null;
  validUntil?: string | null;
}

export async function updateQuote(ctx: Ctx, id: string, patch: QuotePatch) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  assertDraft(q);
  const upd: Partial<RabsQuote> = {};
  if (patch.discountType !== undefined) upd.discountType = patch.discountType;
  if (patch.discountValue !== undefined) upd.discountValue = round2(patch.discountValue);
  if ((upd.discountType ?? q.discountType) === 'none') upd.discountValue = 0;
  if (patch.deliveryCharge !== undefined) upd.deliveryCharge = round2(patch.deliveryCharge);
  if (patch.depositMode !== undefined) upd.depositMode = patch.depositMode;
  if (patch.depositPercent !== undefined) upd.depositPercent = patch.depositPercent === null ? null : round2(patch.depositPercent);
  if (patch.depositFixedAmount !== undefined) upd.depositFixedAmount = patch.depositFixedAmount === null ? null : round2(patch.depositFixedAmount);
  if (patch.notes !== undefined) upd.notes = patch.notes || null;
  if (patch.validUntil !== undefined) upd.validUntil = patch.validUntil || null;
  await R.quotes().update({ id: q.id }, upd);
  if (patch.deliveryCharge !== undefined) {
    const job = await R.jobs().findOne({ where: { id: q.jobId } });
    if (job && job.shippingMethod === null) {
      await R.jobs().update({ id: job.id }, { shippingCost: round2(patch.deliveryCharge) });
    }
  }
  await applyTotals(ctx, { ...q, ...upd } as RabsQuote);
  return getQuote(ctx, q.id);
}

/** Enforce catalogue min sell; allow admin override with audited reason. */
async function assertMinSell(
  ctx: Ctx,
  productId: string | null | undefined,
  unitPrice: number,
  overrideReason?: string | null,
  label?: string
) {
  if (!productId) return;
  const p = await R.products().findOne({ where: { id: productId, organizationId: ctx.orgId } });
  if (!p || p.minSellPrice == null) return;
  const min = Number(p.minSellPrice);
  if (!(unitPrice < min)) return;
  const reason = overrideReason?.trim();
  if (!reason) {
    throw bad(
      `${label || p.name}: £${unitPrice.toFixed(2)} is below the minimum sell price of £${min.toFixed(2)}. Enter an override reason (admin) or raise the price.`
    );
  }
  requireCap(ctx, 'admin');
  await AppDataSource.getRepository(RabsPriceAudit).insert({
    organizationId: ctx.orgId,
    entity: 'quote_line',
    entityId: productId,
    entityLabel: (label || p.name).slice(0, 255),
    field: 'min_sell_override',
    oldValue: String(min),
    newValue: `${unitPrice}|${reason}`.slice(0, 255),
    changedBy: ctx.userId
  });
}

export interface QuoteLineInput {
  description?: string;
  qty?: number;
  unitPrice?: number;
  unitCost?: number;
  unit?: string;
  roomId?: string | null;
  productId?: string | null;
  accessoryId?: string | null;
  lineType?: RabsQuoteLine['lineType'];
  overrideReason?: string | null;
}

async function prepareQuoteLine(ctx: Ctx, q: RabsQuote, input: QuoteLineInput, sortOrder: number): Promise<LineDraft> {
  let roomName: string | null = null;
  let room: RabsRoom | null = null;
  if (input.roomId) {
    room = await R.rooms().findOne({ where: { id: input.roomId, jobId: q.jobId } });
    if (!room) throw bad('Room not found on this job');
    roomName = room.name;
  }
  const prodId = input.productId || input.accessoryId || null;
  let description = (input.description || '').trim();
  let unit = input.unit || 'item';
  let unitCost = round2(input.unitCost ?? 0);
  let unitPrice = input.unitPrice !== undefined && input.unitPrice !== null ? round2(input.unitPrice) : NaN;
  let lineType: RabsQuoteLine['lineType'] = input.lineType || 'custom';
  let qty = input.qty !== undefined && input.qty !== null ? round2(input.qty) : NaN;
  let meta: any = null;

  if (prodId) {
    const p = await R.products().findOne({ where: { id: prodId, organizationId: ctx.orgId, isActive: true } });
    if (!p) throw notFound(input.accessoryId ? 'Accessory' : 'Product');
    description = description || `${p.name}${p.colour ? ` — ${p.colour}` : ''}`;
    unit = input.unit || p.unit;
    unitCost = input.unitCost !== undefined ? round2(input.unitCost) : Number(p.costPrice);
    if (Number.isNaN(unitPrice)) unitPrice = Number(p.sellPrice);
    lineType = input.lineType || (p.kind === 'accessory' ? 'accessory' : p.kind === 'furniture' ? 'custom' : 'product');
    if (Number.isNaN(qty)) {
      if (room) {
        const dims: RoomDims = { lengthM: room.lengthM, widthM: room.widthM, areaM2: room.areaM2, areaSqyd: room.areaSqyd, perimeterM: room.perimeterM };
        qty = p.kind === 'accessory' ? accessoryQuantity(p, dims, room.doors) : productQuantity(p, dims);
      } else {
        qty = 1;
      }
    }
    if (room) meta = { areaM2: room.areaM2, areaSqyd: room.areaSqyd, areaUnit: room.areaUnit };
    await assertMinSell(ctx, p.id, unitPrice, input.overrideReason, p.name);
  } else {
    if (!description) throw bad('Description or product/accessory is required');
    if (Number.isNaN(unitPrice)) throw bad('Unit price is required for custom lines');
    if (Number.isNaN(qty)) qty = 1;
  }
  if (!(qty > 0)) throw bad('Quantity must be greater than 0');

  return {
    roomId: input.roomId || null,
    roomName,
    lineType,
    productId: prodId,
    description,
    qty: round2(qty),
    unit,
    unitCost,
    unitPrice,
    lineCost: round2(qty * unitCost),
    lineTotal: round2(qty * unitPrice),
    meta,
    sortOrder
  };
}

export async function addQuoteLine(ctx: Ctx, id: string, input: QuoteLineInput) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  assertDraft(q);
  const max = Number((await AppDataSource.query('SELECT COALESCE(MAX(sort_order),0)+1 n FROM rabs_quote_lines WHERE quote_id = ?', [q.id]))[0].n);
  const draft = await prepareQuoteLine(ctx, q, input, max);
  await R.lines().insert({ quoteId: q.id, ...draft });
  await applyTotals(ctx, q);
  return getQuote(ctx, q.id);
}

export async function addQuoteLinesBulk(ctx: Ctx, id: string, items: QuoteLineInput[]) {
  requireCap(ctx, 'quotes');
  if (!items.length) throw bad('Add at least one line item');
  const q = await loadQuote(ctx, id);
  assertDraft(q);
  let max = Number((await AppDataSource.query('SELECT COALESCE(MAX(sort_order),0)+1 n FROM rabs_quote_lines WHERE quote_id = ?', [q.id]))[0].n);
  const drafts: Array<LineDraft & { quoteId: string }> = [];
  for (const item of items) {
    const d = await prepareQuoteLine(ctx, q, item, max++);
    drafts.push({ quoteId: q.id, ...d });
  }
  await R.lines().insert(drafts);
  await applyTotals(ctx, q);
  await addTimeline(ctx, q.jobId, 'quote', `${drafts.length} line item(s) added to ${q.quoteNumber}`);
  return getQuote(ctx, q.id);
}

export async function quickAddQuoteLines(ctx: Ctx, id: string, items: QuoteLineInput[]) {
  return addQuoteLinesBulk(ctx, id, items);
}

export async function copyLinesFromQuote(
  ctx: Ctx,
  targetQuoteId: string,
  sourceQuoteId: string,
  opts: { mode?: 'append' | 'replace'; lineIds?: string[]; includeCustomOnly?: boolean } = {}
) {
  requireCap(ctx, 'quotes');
  const target = await loadQuote(ctx, targetQuoteId);
  assertDraft(target);
  const source = await R.quotes().findOne({ where: { id: sourceQuoteId, organizationId: ctx.orgId } });
  if (!source) throw notFound('Source quotation');
  const sourceLines = await R.lines().find({ where: { quoteId: source.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
  let selected = sourceLines;
  if (opts.lineIds?.length) {
    const allow = new Set(opts.lineIds.map(String));
    selected = selected.filter((l) => allow.has(String(l.id)));
  }
  if (opts.includeCustomOnly) {
    selected = selected.filter((l) => l.lineType === 'custom');
  }
  if (!selected.length) throw bad('No lines found in the source quotation to copy');

  const sameJob = String(source.jobId) === String(target.jobId);
  if (opts.mode === 'replace') {
    await R.lines().delete({ quoteId: target.id });
  }
  let max = Number((await AppDataSource.query('SELECT COALESCE(MAX(sort_order),0)+1 n FROM rabs_quote_lines WHERE quote_id = ?', [target.id]))[0].n);
  const toInsert = selected.map((l) => ({
    quoteId: target.id,
    roomId: sameJob ? l.roomId : null,
    roomName: l.roomName,
    lineType: l.lineType,
    productId: l.productId,
    description: l.description,
    qty: l.qty,
    unit: l.unit,
    unitCost: l.unitCost,
    unitPrice: l.unitPrice,
    lineCost: l.lineCost,
    lineTotal: l.lineTotal,
    meta: l.meta,
    sortOrder: max++
  }));
  await R.lines().insert(toInsert);
  await applyTotals(ctx, target);
  await addTimeline(ctx, target.jobId, 'quote', `Copied ${toInsert.length} line(s) from ${source.quoteNumber} v${source.version}`);
  return getQuote(ctx, target.id);
}

export async function listRecentQuotes(ctx: Ctx, opts: { customerId?: string; limit?: number } = {}) {
  requireCap(ctx, 'quotes', 'view_prices');
  const limit = Math.min(100, Math.max(1, Number(opts.limit || 25)));
  const params: unknown[] = [ctx.orgId];
  let where = 'q.organization_id = ?';
  if (opts.customerId) {
    where += ' AND j.rabs_customer_id = ?';
    params.push(opts.customerId);
  }
  params.push(limit);
  return AppDataSource.query(
    `SELECT q.id, q.job_id jobId, q.quote_number quoteNumber, q.version, q.status, q.total, q.created_at createdAt,
            j.job_number jobNumber, c.id customerId, c.name customerName,
            (SELECT COUNT(*) FROM rabs_quote_lines l WHERE l.quote_id = q.id) lineCount
       FROM rabs_quotes q
       JOIN rabs_jobs j ON j.id = q.job_id
       JOIN rabs_customers c ON c.id = j.rabs_customer_id
      WHERE ${where}
      ORDER BY q.id DESC LIMIT ?`,
    params
  );
}

export async function updateQuoteLine(
  ctx: Ctx,
  id: string,
  lineId: string,
  input: { qty?: number; unitPrice?: number; description?: string; overrideReason?: string | null }
) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  assertDraft(q);
  const line = await R.lines().findOne({ where: { id: lineId, quoteId: q.id } });
  if (!line) throw notFound('Quote line');
  const qty = input.qty !== undefined ? round2(input.qty) : line.qty;
  const unitPrice = input.unitPrice !== undefined ? round2(input.unitPrice) : line.unitPrice;
  if (input.unitPrice !== undefined && input.unitPrice !== line.unitPrice) requireCap(ctx, 'view_prices');
  if (input.unitPrice !== undefined && input.unitPrice !== line.unitPrice) {
    await assertMinSell(ctx, line.productId, unitPrice, input.overrideReason, line.description);
  }
  await R.lines().update(
    { id: line.id },
    { qty, unitPrice, description: input.description?.trim() || line.description, lineTotal: round2(qty * unitPrice), lineCost: round2(qty * line.unitCost) }
  );
  await applyTotals(ctx, q);
  return getQuote(ctx, q.id);
}

export async function deleteQuoteLine(ctx: Ctx, id: string, lineId: string) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  assertDraft(q);
  const r = await R.lines().delete({ id: lineId, quoteId: q.id });
  if (!r.affected) throw notFound('Quote line');
  await applyTotals(ctx, q);
  return getQuote(ctx, q.id);
}

export async function sendQuote(
  ctx: Ctx,
  id: string,
  opts: PrintOptions & { sendEmail?: boolean; sendWhatsapp?: boolean } = {}
) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  if (q.status !== 'draft' && q.status !== 'sent') {
    throw conflict(`A ${q.status} quotation cannot be sent`);
  }
  const lines = await R.lines().find({ where: { quoteId: q.id } });
  if (!lines.length) throw bad('The quotation has no lines');

  if (q.status === 'draft') {
    for (const line of lines) {
      if (!line.productId) continue;
      const p = await R.products().findOne({ where: { id: line.productId } });
      if (!p || p.minSellPrice == null) continue;
      if (Number(line.unitPrice) >= Number(p.minSellPrice)) continue;
      const overrides = await AppDataSource.getRepository(RabsPriceAudit).find({
        where: { organizationId: ctx.orgId, entity: 'quote_line', entityId: line.productId, field: 'min_sell_override' },
        order: { id: 'DESC' },
        take: 20
      });
      const ok = overrides.some((o) => Number(String(o.newValue || '').split('|')[0]) === Number(line.unitPrice));
      if (!ok) {
        throw bad(`${line.description} is below minimum sell (£${Number(p.minSellPrice).toFixed(2)}). Raise the price or record an admin override.`);
      }
    }
    await R.quotes().update({ id: q.id }, { status: 'sent', sentAt: new Date() });
    await addTimeline(ctx, q.jobId, 'quote', `Quotation ${q.quoteNumber} v${q.version} sent to customer (£${q.total.toFixed(2)})`);
    await recomputeJob(ctx, q.jobId);
  }

  let mailRes: { sent: boolean; reason?: string; messageId?: string } = { sent: false, reason: 'Skipped by request' };
  let waRes: { sent: boolean; configured: boolean; reason?: string; messageId?: string } = { sent: false, configured: false, reason: 'Skipped by request' };

  const job = await R.jobs().findOne({ where: { id: q.jobId } });
  if (job) {
    const customer = await AppDataSource.getRepository(RabsCustomer).findOne({ where: { id: job.rabsCustomerId as any } });
    const settings = await getSettings(ctx.orgId);
    const lh = resolveLetterhead(settings);

    if (opts.sendEmail !== false) {
      let pdfAttachment: Array<{ filename: string; content: Buffer; contentType: string }> | undefined;
      try {
        const pdf = await buildQuotePdfBuffer(ctx.orgId, q.id, {
          hideMeasurements: opts.hideMeasurements,
          hideCustomerDetails: opts.hideCustomerDetails
        });
        pdfAttachment = [{ filename: pdf.filename, content: pdf.buffer, contentType: 'application/pdf' }];
      } catch (pdfErr: any) {
        console.warn('[sendQuote] PDF generation failed:', pdfErr?.message || pdfErr);
      }

      mailRes = await notifyEmail({
        to: customer?.email,
        subject: `Your quotation ${q.quoteNumber} — ${lh.businessName || 'RABS'}`,
        html: `<p>Hi ${customer?.name || 'there'},</p><p>Please find attached your quotation <strong>${q.quoteNumber}</strong> for <strong>£${Number(q.total).toFixed(2)}</strong>${q.validUntil ? ` (valid until ${q.validUntil})` : ''}.</p><p>Please reply or sign in to the customer portal to review and accept.</p>`,
        text: `Your quotation ${q.quoteNumber} for £${Number(q.total).toFixed(2)} is attached.`,
        attachments: pdfAttachment
      });
      if (mailRes.sent) await addTimeline(ctx, q.jobId, 'quote', `Quote PDF email sent to ${customer?.email}`);
      else if (mailRes.reason && !mailRes.reason.includes('SMTP not configured') && !mailRes.reason.includes('No email')) {
        await addTimeline(ctx, q.jobId, 'quote', `Quote email not sent: ${mailRes.reason}`);
      }
    }

    if (opts.sendWhatsapp !== false && customer?.phone) {
      const tpl = whatsappTemplates.quoteSent({
        customerName: customer.name,
        quoteNumber: q.quoteNumber,
        total: Number(q.total),
        validUntil: q.validUntil,
        businessName: lh.businessName || undefined
      });
      waRes = await notifyWhatsApp({ to: customer.phone, ...tpl });
      if (waRes.sent) await addTimeline(ctx, q.jobId, 'notification', `Quote sent via WhatsApp to ${customer.phone}`);
    }
  }

  const fresh = await R.quotes().findOneOrFail({ where: { id: q.id } });
  return { ...fresh, notifications: { email: mailRes, whatsapp: waRes } };
}

/** REVISE: copy an existing (sent/declined) quote into a new draft version. */
export async function reviseQuote(ctx: Ctx, id: string) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  if (q.status === 'accepted') throw conflict('Accepted quotations keep their original values. Add a variation on the job instead.');
  if (q.status === 'draft') return q;
  const job = await R.jobs().findOneOrFail({ where: { id: q.jobId } });
  if (job.acceptedQuoteId) throw conflict('A quotation has already been accepted for this job');
  const [latest] = await R.quotes().find({ where: { jobId: q.jobId, quoteNumber: q.quoteNumber }, order: { version: 'DESC' }, take: 1 });
  await R.quotes().update({ jobId: q.jobId, status: In(['sent', 'draft']) }, { status: 'superseded' });
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = q;
  const nq = await R.quotes().save(
    R.quotes().create({ ...rest, version: latest.version + 1, status: 'draft', sentAt: null, acceptedAt: null, acceptedByName: null, createdBy: ctx.userId })
  );
  const lines = await R.lines().find({ where: { quoteId: q.id } });
  await writeLines(nq.id, lines.map(({ id: _i, quoteId: _q, ...l }) => l));
  await applyTotals(ctx, nq);
  await addTimeline(ctx, q.jobId, 'quote', `Quotation ${q.quoteNumber} revised → v${nq.version}`);
  await recomputeJob(ctx, q.jobId);
  return R.quotes().findOneOrFail({ where: { id: nq.id } });
}

export async function declineQuote(ctx: Ctx, id: string) {
  requireCap(ctx, 'quotes');
  const q = await loadQuote(ctx, id);
  if (q.status === 'accepted') throw conflict('This quotation is already accepted');
  await R.quotes().update({ id: q.id }, { status: 'declined' });
  await addTimeline(ctx, q.jobId, 'quote', `Quotation ${q.quoteNumber} v${q.version} declined by customer`);
  await recomputeJob(ctx, q.jobId);
}

/** ACCEPT (optionally + convert to job in the same click). Snapshot values are frozen on the accepted version. */
export async function acceptQuote(ctx: Ctx, id: string, opts: { acceptedByName?: string | null; convert?: boolean }) {
  requireCap(ctx, 'accept');
  const q = await loadQuote(ctx, id);
  const job = await R.jobs().findOneOrFail({ where: { id: q.jobId } });
  if (job.acceptedQuoteId && job.acceptedQuoteId !== q.id) throw conflict('Another quotation is already accepted for this job');
  if (q.status !== 'accepted') {
    if (!['draft', 'sent'].includes(q.status)) throw conflict(`A ${q.status} quotation cannot be accepted`);
    if (q.total <= 0) throw bad('The quotation total must be more than £0');
    const customer = (await AppDataSource.query('SELECT name, phone FROM rabs_customers WHERE id = ?', [job.rabsCustomerId]))[0];
    await R.quotes().update(
      { id: q.id },
      { status: 'accepted', acceptedAt: new Date(), acceptedByName: opts.acceptedByName?.trim() || customer?.name || null, sentAt: q.sentAt ?? new Date() }
    );
    await R.quotes().update({ jobId: q.jobId, id: Not(q.id), status: In(['draft', 'sent']) }, { status: 'superseded' });

    const depRule = effectiveDepositRule(ctx.settings, job, q);
    const depAmount = depositRequired(q.total, depRule);
    await R.jobs().update(
      { id: job.id },
      {
        acceptedQuoteId: q.id,
        depositRequired: depAmount,
        depositMode: depRule.depositMode,
        depositPercent: depRule.depositPercent,
        depositFixedAmount: depRule.depositFixedAmount,
        totalAmount: q.total,
        ...(job.shippingMethod === null && Number(job.shippingCost || 0) === 0 ? { shippingCost: Number(q.deliveryCharge || 0) } : {})
      }
    );
    await addTimeline(ctx, job.id, 'accepted', `Quotation ${q.quoteNumber} v${q.version} accepted — £${q.total.toFixed(2)} inc VAT`);

    if (customer?.phone) {
      const lh = resolveLetterhead(ctx.settings);
      const tpl = whatsappTemplates.quoteAccepted({
        customerName: customer.name || 'Customer',
        quoteNumber: q.quoteNumber,
        jobNumber: job.jobNumber,
        depositRequired: depAmount,
        businessName: lh.businessName || undefined
      });
      const wa = await notifyWhatsApp({ to: customer.phone, ...tpl });
      if (wa.sent) await addTimeline(ctx, job.id, 'notification', `Quote acceptance WhatsApp sent to ${customer.phone}`);
    }
  }
  if (opts.convert) return convertToJob(ctx, job.id);
  return recomputeJob(ctx, job.id);
}

/** Convert this quotation into a job? → YES. Everything is carried forward by reference. */
export async function convertToJob(ctx: Ctx, jobId: string) {
  requireCap(ctx, 'accept');
  const job = await loadJob(ctx, jobId);
  if (!job.acceptedQuoteId) throw bad('Accept the quotation first');
  if (job.convertedAt) return recomputeJob(ctx, job.id);
  const lines = await R.lines().find({ where: { quoteId: job.acceptedQuoteId } });
  const productIds = [...new Set(lines.filter((l) => l.productId).map((l) => l.productId!))];
  const products = productIds.length ? await R.products().find({ where: { id: In(productIds) } }) : [];
  const hasFlooring = products.some((p) => p.kind === 'flooring');
  const hasFurniture = products.some((p) => p.kind === 'furniture');
  const q = await R.quotes().findOneOrFail({ where: { id: job.acceptedQuoteId } });
  const needsDelivery = hasFurniture || q.deliveryCharge > 0 || job.requiresDelivery;
  await R.jobs().update(
    { id: job.id },
    {
      convertedAt: new Date(),
      requiresFitting: hasFlooring || (!hasFurniture && job.requiresFitting),
      requiresDelivery: needsDelivery,
      ...(needsDelivery && job.shippingStatus === 'not_required' ? { shippingStatus: 'pending' } : {})
    }
  );
  const rooms = new Set(lines.map((l) => l.roomName).filter(Boolean)).size;
  await addTimeline(
    ctx,
    job.id,
    'converted',
    `Converted to job ${job.jobNumber}: ${rooms} room(s), ${lines.length} line(s), deposit £${job.depositRequired.toFixed(2)} required`
  );
  return recomputeJob(ctx, job.id);
}
