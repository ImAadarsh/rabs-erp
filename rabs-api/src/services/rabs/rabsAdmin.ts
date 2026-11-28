import { AppDataSource } from '@config/data-source.js';
import {
  RabsSettings, RabsStatus, RabsRoomCategory, RabsProduct, RabsLabourRule, RabsPriceAudit,
  type MediaPolicy, type ReminderSettings, type RabsLetterhead
} from '@entities/rabs/RabsEntities.js';
import {
  Ctx, bad, conflict, notFound, requireCap, invalidateSettings, getSettings, ensureStatuses,
  ensureRoomCategories, resolveMediaPolicy, storeFile, isOfficeUser
} from './rabsCore.js';
import {
  CAPABILITIES, DEFAULT_ROLE_PERMISSIONS, RABS_ROLES, DEFAULT_SLOT_CONFIG, DEFAULT_PRINT_DEFAULTS, DEFAULT_SHIPPING_OPTIONS
} from './rabsWorkflow.js';
import { hashPassword } from '@utils/password.js';
import { staffList } from './rabsViews.js';
import { resolveLetterhead } from './rabsPdf.js';
import { resolveReminderSettings, listReminderLogs, runRabsReminderTick } from './rabsReminders.js';

const repo = <T extends object>(e: new () => T) => AppDataSource.getRepository(e);

async function audit(ctx: Ctx, entity: string, entityId: string | null, label: string, before: Record<string, any>, after: Record<string, any>, fields: string[]) {
  for (const f of fields) {
    if (after[f] === undefined) continue;
    const o = before[f] === null || before[f] === undefined ? null : typeof before[f] === 'object' ? JSON.stringify(before[f]) : String(before[f]);
    const n = after[f] === null ? null : typeof after[f] === 'object' ? JSON.stringify(after[f]) : String(after[f]);
    if (o === n || (o !== null && n !== null && !Number.isNaN(Number(o)) && Number(o) === Number(n))) continue;
    await repo(RabsPriceAudit).insert({
      organizationId: ctx.orgId,
      entity,
      entityId,
      entityLabel: label.slice(0, 255),
      field: f,
      oldValue: o?.slice(0, 255) ?? null,
      newValue: n?.slice(0, 255) ?? null,
      changedBy: ctx.userId
    });
  }
}

// ---- Settings ----------------------------------------------------------------

const SETTINGS_AUDITED = [
  'vatRate', 'depositMode', 'depositPercent', 'depositFixedAmount', 'depositMinAmount', 'defaultDeliveryCharge', 'pricesIncludeVat', 'autoCloseWhenPaid',
  'defaultAreaUnit', 'quoteValidityDays', 'jobPrefix', 'quotePrefix', 'invoicePrefix', 'nextJobNumber', 'nextQuoteNumber', 'nextInvoiceNumber',
  'mediaPolicy', 'appointmentSlots', 'reminderSettings', 'printDefaults', 'letterhead', 'shippingOptions'
];

export async function getAdminSettings(ctx: Ctx) {
  requireCap(ctx, 'admin');
  invalidateSettings(ctx.orgId);
  const s = await getSettings(ctx.orgId);
  return {
    ...s,
    defaultAreaUnit: s.defaultAreaUnit || 'm2',
    mediaPolicy: resolveMediaPolicy(s),
    appointmentSlots: { ...DEFAULT_SLOT_CONFIG, ...(s.appointmentSlots || {}) },
    reminderSettings: resolveReminderSettings(s.reminderSettings),
    printDefaults: { ...DEFAULT_PRINT_DEFAULTS, ...(s.printDefaults || {}) },
    letterhead: resolveLetterhead(s),
    shippingOptions: s.shippingOptions?.length ? s.shippingOptions : DEFAULT_SHIPPING_OPTIONS
  };
}

export async function updateSettings(ctx: Ctx, patch: Partial<RabsSettings>) {
  requireCap(ctx, 'admin');
  const before = await getSettings(ctx.orgId);
  const allowed: Array<keyof RabsSettings> = [
    'vatRate', 'pricesIncludeVat', 'depositMode', 'depositPercent', 'depositFixedAmount', 'depositMinAmount', 'autoCloseWhenPaid',
    'defaultDeliveryCharge', 'quoteValidityDays', 'defaultAreaUnit', 'jobPrefix', 'quotePrefix', 'invoicePrefix',
    'documentFooter', 'quoteTerms', 'companyDetails', 'mediaPolicy', 'appointmentSlots', 'reminderSettings',
    'printDefaults', 'letterhead', 'shippingOptions', 'nextJobNumber', 'nextQuoteNumber', 'nextInvoiceNumber'
  ];
  const upd: Partial<RabsSettings> = {};
  for (const k of allowed) if (patch[k] !== undefined) (upd as any)[k] = patch[k];
  for (const k of ['nextJobNumber', 'nextQuoteNumber', 'nextInvoiceNumber'] as const) {
    if (upd[k] !== undefined && Number(upd[k]) < Number(before[k])) throw bad('Document numbers can only move forward (to avoid duplicates)');
  }
  await repo(RabsSettings).update({ id: before.id }, upd);
  await audit(ctx, 'settings', before.id, 'Workflow settings', before, upd, SETTINGS_AUDITED);
  invalidateSettings(ctx.orgId);
  return getAdminSettings(ctx);
}

// ---- Room / Area Categories CRUD --------------------------------------------------

export async function listRoomCategories(ctx: Ctx, includeInactive = false) {
  const all = await ensureRoomCategories(ctx.orgId);
  return includeInactive ? all : all.filter((c) => c.isActive);
}

export async function createRoomCategory(ctx: Ctx, input: { name: string; sortOrder?: number; isActive?: boolean }) {
  requireCap(ctx, 'admin');
  await ensureRoomCategories(ctx.orgId);
  const name = input.name.trim();
  const existing = await repo(RabsRoomCategory).findOne({ where: { organizationId: ctx.orgId, name } });
  if (existing) throw conflict(`Room category "${name}" already exists`);
  const maxOrder = Number((await AppDataSource.query('SELECT COALESCE(MAX(sort_order),0)+1 n FROM rabs_room_categories WHERE organization_id = ?', [ctx.orgId]))[0].n);
  return repo(RabsRoomCategory).save(
    repo(RabsRoomCategory).create({
      organizationId: ctx.orgId,
      name,
      sortOrder: input.sortOrder ?? maxOrder,
      isActive: input.isActive ?? true
    })
  );
}

export async function updateRoomCategory(ctx: Ctx, id: string, input: { name?: string; sortOrder?: number; isActive?: boolean }) {
  requireCap(ctx, 'admin');
  const cat = await repo(RabsRoomCategory).findOne({ where: { id, organizationId: ctx.orgId } });
  if (!cat) throw notFound('Room category');
  const upd: Partial<RabsRoomCategory> = {};
  if (input.name !== undefined) {
    const clean = input.name.trim();
    if (!clean) throw bad('Category name is required');
    if (clean.toLowerCase() !== cat.name.toLowerCase()) {
      const dup = await repo(RabsRoomCategory).findOne({ where: { organizationId: ctx.orgId, name: clean } });
      if (dup) throw conflict(`Room category "${clean}" already exists`);
    }
    upd.name = clean;
  }
  if (input.sortOrder !== undefined) upd.sortOrder = input.sortOrder;
  if (input.isActive !== undefined) upd.isActive = input.isActive;
  await repo(RabsRoomCategory).update({ id }, upd);
  if (upd.name) {
    await AppDataSource.query('UPDATE rabs_rooms SET category_name = ? WHERE room_category_id = ?', [upd.name, id]);
  }
  return repo(RabsRoomCategory).findOneOrFail({ where: { id } });
}

export async function deleteRoomCategory(ctx: Ctx, id: string) {
  requireCap(ctx, 'admin');
  const cat = await repo(RabsRoomCategory).findOne({ where: { id, organizationId: ctx.orgId } });
  if (!cat) throw notFound('Room category');
  await AppDataSource.query('UPDATE rabs_rooms SET room_category_id = NULL WHERE room_category_id = ?', [id]);
  await repo(RabsRoomCategory).delete({ id });
  return { ok: true, deletedId: id };
}

// ---- Dynamic Accessories Catalogue CRUD ------------------------------------------

export interface AccessoryInput {
  code?: string;
  name: string;
  category?: string;
  unit?: 'm2' | 'sqyd' | 'linear_m' | 'item' | 'pack' | 'roll';
  calcMethod?: 'per_m2' | 'per_sqyd' | 'per_linear_m' | 'per_item' | 'per_pack';
  costPrice?: number;
  sellPrice?: number;
  defaultPrice?: number;
  minSellPrice?: number | null;
  accessoryBasis?: 'area' | 'perimeter' | 'door' | 'each';
  accessoryFactor?: number | null;
  appliesTo?: string[] | null;
  defaultSelected?: boolean;
  wastagePercent?: number;
  packCoverageM2?: number | null;
  supplier?: string | null;
  isActive?: boolean;
  sortOrder?: number;
}

const calcMethodFromUnit: Record<string, RabsProduct['calcMethod']> = {
  m2: 'per_m2',
  sqyd: 'per_sqyd',
  linear_m: 'per_linear_m',
  pack: 'per_pack',
  item: 'per_item',
  roll: 'per_item'
};

function formatAccessory(ctx: Ctx, p: RabsProduct) {
  const canPrice = ctx.caps.has('view_prices') || ctx.caps.has('admin');
  const canCost = ctx.caps.has('view_costs') || ctx.caps.has('admin');
  const out: Record<string, any> = {
    id: p.id,
    code: p.code,
    name: p.name,
    category: p.category,
    kind: p.kind,
    unit: p.unit,
    calcMethod: p.calcMethod,
    accessoryBasis: p.accessoryBasis,
    accessoryFactor: p.accessoryFactor,
    appliesTo: p.appliesTo,
    defaultSelected: p.defaultSelected,
    wastagePercent: p.wastagePercent,
    packCoverageM2: p.packCoverageM2,
    supplier: p.supplier,
    isActive: p.isActive,
    sortOrder: p.sortOrder
  };
  if (canPrice) {
    out.sellPrice = p.sellPrice;
    out.defaultPrice = p.sellPrice;
    out.minSellPrice = p.minSellPrice;
  }
  if (canCost) out.costPrice = p.costPrice;
  return out;
}

export async function listAccessories(ctx: Ctx, includeInactive = false) {
  if (!isOfficeUser(ctx) && !ctx.caps.has('fieldwork')) requireCap(ctx, 'quotes');
  if (includeInactive) requireCap(ctx, 'admin');
  const rows = await repo(RabsProduct).find({
    where: { organizationId: ctx.orgId, kind: 'accessory', ...(includeInactive ? {} : { isActive: true }) },
    order: { sortOrder: 'ASC', name: 'ASC' }
  });
  return rows.map((p) => formatAccessory(ctx, p));
}

export async function createAccessory(ctx: Ctx, input: AccessoryInput) {
  requireCap(ctx, 'admin');
  const sellPrice = input.defaultPrice ?? input.sellPrice ?? 0;
  const costPrice = input.costPrice ?? 0;
  const unit = input.unit || 'item';
  const calcMethod = input.calcMethod || calcMethodFromUnit[unit] || 'per_item';
  if (calcMethod === 'per_pack' && !(Number(input.packCoverageM2) > 0)) {
    throw bad('Pack coverage (m² per pack) is required for pack-priced accessories');
  }
  const baseCode = input.code?.trim() || `ACC-${input.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString().slice(-4)}`;
  const dup = await repo(RabsProduct).findOne({ where: { organizationId: ctx.orgId, code: baseCode } });
  if (dup) throw conflict(`Accessory code ${baseCode} already exists`);

  const p = await repo(RabsProduct).save(
    repo(RabsProduct).create({
      organizationId: ctx.orgId,
      code: baseCode,
      name: input.name.trim(),
      category: input.category?.trim() || 'Accessory',
      kind: 'accessory',
      unit,
      calcMethod,
      costPrice,
      sellPrice,
      minSellPrice: input.minSellPrice ?? null,
      accessoryBasis: input.accessoryBasis || 'each',
      accessoryFactor: input.accessoryFactor ?? 1,
      appliesTo: input.appliesTo ?? null,
      defaultSelected: input.defaultSelected ?? false,
      wastagePercent: input.wastagePercent ?? 0,
      packCoverageM2: input.packCoverageM2 ?? null,
      supplier: input.supplier?.trim() || null,
      isActive: input.isActive ?? true,
      sortOrder: input.sortOrder ?? 0
    })
  );
  await repo(RabsPriceAudit).insert({
    organizationId: ctx.orgId,
    entity: 'product',
    entityId: p.id,
    entityLabel: p.name,
    field: 'created',
    oldValue: null,
    newValue: `accessory cost £${p.costPrice} / sell £${p.sellPrice}`,
    changedBy: ctx.userId
  });
  return formatAccessory(ctx, p);
}

export async function updateAccessory(ctx: Ctx, id: string, input: Partial<AccessoryInput>) {
  requireCap(ctx, 'admin');
  const p = await repo(RabsProduct).findOne({ where: { id, organizationId: ctx.orgId, kind: 'accessory' } });
  if (!p) throw notFound('Accessory');
  const patch: Record<string, any> = {};
  if (input.code !== undefined) {
    const dup = input.code !== p.code ? await repo(RabsProduct).findOne({ where: { organizationId: ctx.orgId, code: input.code } }) : null;
    if (dup) throw conflict(`Accessory code ${input.code} already exists`);
    patch.code = input.code.trim();
  }
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.category !== undefined) patch.category = input.category.trim();
  if (input.unit !== undefined) {
    patch.unit = input.unit;
    if (!input.calcMethod) patch.calcMethod = calcMethodFromUnit[input.unit] || p.calcMethod;
  }
  if (input.calcMethod !== undefined) patch.calcMethod = input.calcMethod;
  if (input.costPrice !== undefined) patch.costPrice = input.costPrice;
  if (input.defaultPrice !== undefined || input.sellPrice !== undefined) patch.sellPrice = input.defaultPrice ?? input.sellPrice;
  if (input.minSellPrice !== undefined) patch.minSellPrice = input.minSellPrice;
  if (input.accessoryBasis !== undefined) patch.accessoryBasis = input.accessoryBasis;
  if (input.accessoryFactor !== undefined) patch.accessoryFactor = input.accessoryFactor;
  if (input.appliesTo !== undefined) patch.appliesTo = input.appliesTo;
  if (input.defaultSelected !== undefined) patch.defaultSelected = input.defaultSelected;
  if (input.wastagePercent !== undefined) patch.wastagePercent = input.wastagePercent;
  if (input.packCoverageM2 !== undefined) patch.packCoverageM2 = input.packCoverageM2;
  if (input.supplier !== undefined) patch.supplier = input.supplier?.trim() || null;
  if (input.isActive !== undefined) patch.isActive = input.isActive;
  if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder;

  if ((patch.calcMethod ?? p.calcMethod) === 'per_pack' && !(Number(patch.packCoverageM2 ?? p.packCoverageM2) > 0)) {
    throw bad('Pack coverage (m² per pack) is required for pack-priced accessories');
  }
  await repo(RabsProduct).update({ id }, patch);
  await audit(ctx, 'product', id, p.name, p, patch, PRODUCT_AUDITED);
  const fresh = await repo(RabsProduct).findOneOrFail({ where: { id } });
  return formatAccessory(ctx, fresh);
}

export async function deleteAccessory(ctx: Ctx, id: string, hard = false) {
  requireCap(ctx, 'admin');
  const p = await repo(RabsProduct).findOne({ where: { id, organizationId: ctx.orgId, kind: 'accessory' } });
  if (!p) throw notFound('Accessory');
  if (hard) {
    const [{ n1 }] = await AppDataSource.query('SELECT COUNT(*) n1 FROM rabs_quote_lines WHERE product_id = ?', [id]);
    const [{ n2 }] = await AppDataSource.query('SELECT COUNT(*) n2 FROM rabs_room_accessories WHERE product_id = ?', [id]);
    if (Number(n1) === 0 && Number(n2) === 0) {
      await repo(RabsProduct).delete({ id });
      return { ok: true, deletedId: id, hard: true };
    }
  }
  await repo(RabsProduct).update({ id }, { isActive: false });
  await audit(ctx, 'product', id, p.name, p, { isActive: false }, ['isActive']);
  return { ok: true, deletedId: id, isActive: false };
}

// ---- Media Policy (Admin) --------------------------------------------------------

export async function getMediaPolicy(ctx: Ctx) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  return { mediaPolicy: resolveMediaPolicy(s) };
}

export async function updateMediaPolicy(ctx: Ctx, mediaPolicy: MediaPolicy) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  const current = resolveMediaPolicy(s);
  const merged: MediaPolicy = {
    measurement: { ...current.measurement, ...(mediaPolicy.measurement || {}) },
    fitting_before: { ...current.fitting_before, ...(mediaPolicy.fitting_before || {}) },
    fitting_after: { ...current.fitting_after, ...(mediaPolicy.fitting_after || {}) },
    delivery_before: { ...current.delivery_before, ...(mediaPolicy.delivery_before || {}) },
    delivery_after: { ...current.delivery_after, ...(mediaPolicy.delivery_after || {}) },
    completion: { ...current.completion, ...(mediaPolicy.completion || {}) },
    job_close: { ...current.job_close, ...(mediaPolicy.job_close || {}) }
  };
  await repo(RabsSettings).update({ id: s.id }, { mediaPolicy: merged });
  await audit(ctx, 'settings', s.id, 'Media policy', s, { mediaPolicy: merged }, ['mediaPolicy']);
  invalidateSettings(ctx.orgId);
  return { mediaPolicy: merged };
}

// ---- Reminders Settings & Logs (Admin) --------------------------------------------

export async function getReminderConfig(ctx: Ctx) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  return { reminderSettings: resolveReminderSettings(s.reminderSettings) };
}

export async function updateReminderConfig(ctx: Ctx, input: Partial<ReminderSettings>) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  const cur = resolveReminderSettings(s.reminderSettings);
  const merged = resolveReminderSettings({
    ...cur,
    ...input,
    channels: { ...cur.channels, ...(input.channels || {}) },
    types: { ...cur.types, ...(input.types || {}) }
  });
  await repo(RabsSettings).update({ id: s.id }, { reminderSettings: merged });
  await audit(ctx, 'settings', s.id, 'Reminder settings', s, { reminderSettings: merged }, ['reminderSettings']);
  invalidateSettings(ctx.orgId);
  return { reminderSettings: merged };
}

export async function getReminderLogsAdmin(ctx: Ctx, jobId?: string, limit = 100) {
  requireCap(ctx, 'admin');
  return listReminderLogs(ctx.orgId, { jobId, limit });
}

export async function runRemindersNow(ctx: Ctx, dryRun = false) {
  requireCap(ctx, 'admin');
  return runRabsReminderTick(ctx.orgId, { dryRun });
}

// ---- Letterhead (Admin edit + Logo upload; Staff read-only) ----------------------

export async function getLetterhead(ctx: Ctx, adminOnly = false) {
  if (adminOnly) requireCap(ctx, 'admin');
  else requireCap(ctx, 'quotes', 'invoices', 'customers', 'admin');
  const s = await getSettings(ctx.orgId);
  return { letterhead: s.letterhead, resolved: resolveLetterhead(s) };
}

export async function updateLetterhead(ctx: Ctx, input: Partial<RabsLetterhead>) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  const merged: RabsLetterhead = {
    ...resolveLetterhead(s),
    ...(s.letterhead || {}),
    ...input
  };
  await repo(RabsSettings).update({ id: s.id }, { letterhead: merged });
  await audit(ctx, 'settings', s.id, 'Letterhead settings', s, { letterhead: merged }, ['letterhead']);
  invalidateSettings(ctx.orgId);
  return { letterhead: merged, resolved: resolveLetterhead({ ...s, letterhead: merged } as RabsSettings) };
}

export async function uploadLetterheadLogo(ctx: Ctx, file: Express.Multer.File) {
  requireCap(ctx, 'admin');
  if (!file) throw bad('Choose a logo image to upload');
  const stored = await storeFile(ctx.orgId, 'letterhead', file, { imagesOnly: true, allowSvg: true, maxMb: 15 });
  const updated = await updateLetterhead(ctx, { logoUrl: stored.url });
  return {
    url: stored.url,
    key: stored.key,
    fileName: file.originalname,
    mimeType: stored.mimeType,
    size: stored.sizeBytes,
    ...updated
  };
}

// ---- Statuses & colours ---------------------------------------------------------

export async function listStatuses(ctx: Ctx) {
  return ensureStatuses(ctx.orgId);
}

export async function updateStatuses(ctx: Ctx, items: Array<{ code: string; label?: string; color?: string; textColor?: string; nextActionLabel?: string | null; isActive?: boolean }>) {
  requireCap(ctx, 'admin');
  const existing = await ensureStatuses(ctx.orgId);
  const map = new Map(existing.map((s) => [s.code, s]));
  for (const it of items) {
    const s = map.get(it.code);
    if (!s) throw bad(`Unknown status ${it.code}`);
    const upd: Partial<RabsStatus> = {};
    if (it.label !== undefined) upd.label = it.label.trim();
    if (it.color !== undefined) upd.color = it.color;
    if (it.textColor !== undefined) upd.textColor = it.textColor;
    if (it.nextActionLabel !== undefined) upd.nextActionLabel = it.nextActionLabel?.trim() || null;
    if (it.isActive !== undefined) upd.isActive = it.isActive;
    if (Object.keys(upd).length) {
      await repo(RabsStatus).update({ id: s.id }, upd);
      await audit(ctx, 'status', s.id, s.code, s, upd, ['label', 'color', 'textColor', 'nextActionLabel']);
    }
  }
  return ensureStatuses(ctx.orgId);
}

// ---- Product catalogue ---------------------------------------------------------------

const PRODUCT_AUDITED = ['costPrice', 'sellPrice', 'minSellPrice', 'wastagePercent', 'calcMethod', 'unit', 'rollWidthM', 'packCoverageM2', 'accessoryFactor', 'isActive'];
export type ProductInput = Partial<Omit<RabsProduct, 'id' | 'organizationId' | 'createdAt' | 'updatedAt'>>;

function validateProduct(p: ProductInput & { calcMethod?: string }) {
  if (p.calcMethod === 'per_pack' && !(Number(p.packCoverageM2) > 0)) throw bad('Pack coverage (m² per pack) is required for pack-priced products');
  if (p.kind === 'accessory' && !p.accessoryBasis) throw bad('Choose how the accessory quantity is worked out (per m², per metre of wall, per door or each)');
}

export async function listProducts(ctx: Ctx, includeInactive = true) {
  requireCap(ctx, 'admin');
  return repo(RabsProduct).find({ where: { organizationId: ctx.orgId, ...(includeInactive ? {} : { isActive: true }) }, order: { kind: 'ASC', category: 'ASC', sortOrder: 'ASC', name: 'ASC' } });
}

export async function createProduct(ctx: Ctx, input: ProductInput) {
  requireCap(ctx, 'admin');
  validateProduct(input);
  const dup = await repo(RabsProduct).findOne({ where: { organizationId: ctx.orgId, code: input.code! } });
  if (dup) throw conflict(`Product code ${input.code} already exists`);
  const p = await repo(RabsProduct).save(repo(RabsProduct).create({ ...input, organizationId: ctx.orgId, isActive: input.isActive ?? true, defaultSelected: input.defaultSelected ?? false, sortOrder: input.sortOrder ?? 0, wastagePercent: input.wastagePercent ?? 0 }));
  await repo(RabsPriceAudit).insert({ organizationId: ctx.orgId, entity: 'product', entityId: p.id, entityLabel: p.name, field: 'created', oldValue: null, newValue: `cost £${p.costPrice} / sell £${p.sellPrice}`, changedBy: ctx.userId });
  return p;
}

export async function updateProduct(ctx: Ctx, id: string, input: ProductInput) {
  requireCap(ctx, 'admin');
  const p = await repo(RabsProduct).findOne({ where: { id, organizationId: ctx.orgId } });
  if (!p) throw notFound('Product');
  validateProduct({ ...p, ...input });
  if (input.code && input.code !== p.code) {
    const dup = await repo(RabsProduct).findOne({ where: { organizationId: ctx.orgId, code: input.code } });
    if (dup) throw conflict(`Product code ${input.code} already exists`);
  }
  await repo(RabsProduct).update({ id }, input);
  await audit(ctx, 'product', id, p.name, p, input, PRODUCT_AUDITED);
  return repo(RabsProduct).findOneOrFail({ where: { id } });
}

// ---- Labour / fitting price rules --------------------------------------------------------

export type LabourInput = Partial<Omit<RabsLabourRule, 'id' | 'organizationId' | 'createdAt' | 'updatedAt'>>;

export async function listLabour(ctx: Ctx) {
  requireCap(ctx, 'admin');
  return repo(RabsLabourRule).find({ where: { organizationId: ctx.orgId }, order: { category: 'ASC', name: 'ASC' } });
}

export async function createLabour(ctx: Ctx, input: LabourInput) {
  requireCap(ctx, 'admin');
  const r = await repo(RabsLabourRule).save(repo(RabsLabourRule).create({ ...input, organizationId: ctx.orgId, isActive: input.isActive ?? true, category: input.category || 'ANY' }));
  await repo(RabsPriceAudit).insert({ organizationId: ctx.orgId, entity: 'labour_rule', entityId: r.id, entityLabel: r.name, field: 'created', oldValue: null, newValue: `sell £${r.sellRate} ${r.basis}`, changedBy: ctx.userId });
  return r;
}

export async function updateLabour(ctx: Ctx, id: string, input: LabourInput) {
  requireCap(ctx, 'admin');
  const r = await repo(RabsLabourRule).findOne({ where: { id, organizationId: ctx.orgId } });
  if (!r) throw notFound('Labour rule');
  await repo(RabsLabourRule).update({ id }, input);
  await audit(ctx, 'labour_rule', id, r.name, r, input, ['costRate', 'sellRate', 'minCharge', 'basis', 'category', 'isActive']);
  return repo(RabsLabourRule).findOneOrFail({ where: { id } });
}

export async function listAudit(ctx: Ctx, limit = 200) {
  requireCap(ctx, 'admin');
  return AppDataSource.query(
    `SELECT a.*, TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) changedByName
       FROM rabs_price_audit a LEFT JOIN users u ON u.id = a.changed_by WHERE a.organization_id = ? ORDER BY a.id DESC LIMIT ?`,
    [ctx.orgId, Math.min(limit, 1000)]
  );
}

// ---- Permissions matrix & staff ----------------------------------------------------------------

export async function getPermissions(ctx: Ctx) {
  requireCap(ctx, 'admin');
  const s = await getSettings(ctx.orgId);
  const roles = await AppDataSource.query('SELECT code, name FROM roles WHERE organization_id = ? ORDER BY name', [ctx.orgId]);
  return { capabilities: CAPABILITIES, matrix: { ...DEFAULT_ROLE_PERMISSIONS, ...(s.rolePermissions || {}) }, roles };
}

export async function updatePermissions(ctx: Ctx, matrix: Record<string, string[]>) {
  requireCap(ctx, 'admin');
  const keys = new Set(CAPABILITIES.map((c) => c.key));
  for (const k of Object.keys(matrix)) if (!keys.has(k as any)) throw bad(`Unknown permission ${k}`);
  if (matrix.admin && !matrix.admin.includes('ADMIN')) throw bad('The ADMIN role must keep admin access');
  const s = await getSettings(ctx.orgId);
  await repo(RabsSettings).update({ id: s.id }, { rolePermissions: { ...(s.rolePermissions || {}), ...matrix } });
  await repo(RabsPriceAudit).insert({ organizationId: ctx.orgId, entity: 'permissions', entityId: null, entityLabel: 'Staff permissions', field: 'matrix', oldValue: null, newValue: Object.keys(matrix).join(', ').slice(0, 255), changedBy: ctx.userId });
  invalidateSettings(ctx.orgId);
  return getPermissions(ctx);
}

export async function ensureRabsRoles(orgId: string) {
  for (const r of RABS_ROLES) {
    const exists = await AppDataSource.query('SELECT id FROM roles WHERE organization_id = ? AND code = ?', [orgId, r.code]);
    if (!exists.length) {
      await AppDataSource.query('INSERT INTO roles (organization_id, name, code, permissions) VALUES (?, ?, ?, ?)', [orgId, r.name, r.code, JSON.stringify({ rabs: true, description: r.description })]);
    }
  }
}

export async function listStaff(ctx: Ctx) {
  requireCap(ctx, 'admin');
  return staffList(ctx.orgId);
}

export async function createStaff(ctx: Ctx, input: { email: string; firstName: string; lastName?: string | null; roleCode: string; password: string }) {
  requireCap(ctx, 'admin');
  await ensureRabsRoles(ctx.orgId);
  const email = input.email.trim().toLowerCase();
  const exists = await AppDataSource.query('SELECT id FROM users WHERE email = ?', [email]);
  if (exists.length) throw conflict('A user with this email already exists');
  const [role] = await AppDataSource.query('SELECT id FROM roles WHERE organization_id = ? AND code = ?', [ctx.orgId, input.roleCode]);
  if (!role) throw bad('Unknown role');
  if (input.roleCode === 'SUPER_ADMIN' && !ctx.roles.includes('SUPER_ADMIN')) throw bad('Only a super admin can create super admins');
  const hash = await hashPassword(input.password);
  const r = await AppDataSource.query(
    `INSERT INTO users (organization_id, email, password_hash, first_name, last_name, sso_provider, email_verified, status) VALUES (?, ?, ?, ?, ?, 'local', 1, 'active')`,
    [ctx.orgId, email, hash, input.firstName.trim(), input.lastName?.trim() || null]
  );
  const [bu] = await AppDataSource.query('SELECT id FROM business_units WHERE organization_id = ? ORDER BY id LIMIT 1', [ctx.orgId]);
  await AppDataSource.query('INSERT INTO role_assignments (user_id, role_id, business_unit_id) VALUES (?, ?, ?)', [r.insertId, role.id, bu?.id ?? null]);
  return (await staffList(ctx.orgId)).find((s: any) => s.id === String(r.insertId));
}

export async function setStaffRole(ctx: Ctx, userId: string, roleCode: string) {
  requireCap(ctx, 'admin');
  const [u] = await AppDataSource.query('SELECT id FROM users WHERE id = ? AND organization_id = ?', [userId, ctx.orgId]);
  if (!u) throw notFound('Staff member');
  if (userId === ctx.userId) throw bad("You can't change your own role");
  const [role] = await AppDataSource.query('SELECT id FROM roles WHERE organization_id = ? AND code = ?', [ctx.orgId, roleCode]);
  if (!role) throw bad('Unknown role');
  if (roleCode === 'SUPER_ADMIN' && !ctx.roles.includes('SUPER_ADMIN')) throw bad('Only a super admin can grant super admin');
  const [bu] = await AppDataSource.query('SELECT id FROM business_units WHERE organization_id = ? ORDER BY id LIMIT 1', [ctx.orgId]);
  await AppDataSource.query('DELETE FROM role_assignments WHERE user_id = ?', [userId]);
  await AppDataSource.query('INSERT INTO role_assignments (user_id, role_id, business_unit_id) VALUES (?, ?, ?)', [userId, role.id, bu?.id ?? null]);
  return (await staffList(ctx.orgId)).find((s: any) => s.id === String(userId));
}
