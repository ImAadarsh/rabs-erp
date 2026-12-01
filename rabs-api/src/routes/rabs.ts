import { Router, Request, Response, NextFunction } from 'express';
import { z, ZodError, ZodTypeAny } from 'zod';
import multer from 'multer';
import { authMiddleware } from '@middlewares/auth.js';
import { buildCtx, HttpError, parseId, requireCap, isScopedFieldUser, type Ctx } from '@services/rabs/rabsCore.js';
import * as J from '@services/rabs/rabsJobs.js';
import * as Q from '@services/rabs/rabsQuotes.js';
import * as O from '@services/rabs/rabsOps.js';
import * as V from '@services/rabs/rabsViews.js';
import * as A from '@services/rabs/rabsAdmin.js';
import { notifyChannelsStatus } from '@services/rabs/rabsNotify.js';
import { buildQuotePdfBuffer, buildInvoicePdfBuffer, type PrintOptions } from '@services/rabs/rabsPdf.js';
import { AppDataSource } from '@config/data-source.js';
import { RabsInvoice } from '@entities/rabs/RabsEntities.js';
import { rabsPortalRouter } from './rabsPortal.js';

export const rabsRouter = Router();
/** Customer portal (OTP) — no staff JWT. */
rabsRouter.use('/portal', rabsPortalRouter);
rabsRouter.use(authMiddleware);

const photoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 25 } });
const photos = (req: Request, res: Response, next: NextFunction) =>
  photoUpload.any()(req, res, (err: any) => {
    if (!err) return next();
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Each file must be under 50 MB'
        : err.code === 'LIMIT_FILE_COUNT'
          ? 'Upload up to 25 files at a time'
          : err.message || 'Upload failed';
    res.status(400).json({ error: { message, status: 400 } });
  });

const uploadedFiles = (req: Request): Express.Multer.File[] => {
  if (Array.isArray(req.files)) return req.files;
  if (req.files && typeof req.files === 'object') return Object.values(req.files).flat();
  if (req.file) return [req.file];
  return [];
};

type Handler = (ctx: Ctx, req: Request) => Promise<unknown>;
const COST_FIELDS = new Set(['costTotal', 'marginAmount', 'marginPercent', 'unitCost', 'lineCost', 'costPrice']);
function stripCosts(v: any): any {
  if (Array.isArray(v)) return v.map(stripCosts);
  if (!v || typeof v !== 'object' || v instanceof Date) return v;
  const o: Record<string, any> = {};
  for (const [k, val] of Object.entries(v)) if (!COST_FIELDS.has(k)) o[k] = stripCosts(val);
  return o;
}

const h = (fn: Handler, status = 200) => async (req: Request, res: Response) => {
  try {
    const ctx = await buildCtx(req);
    let out = await fn(ctx, req);
    if (!ctx.caps.has('view_costs') && out && typeof out === 'object') out = stripCosts(JSON.parse(JSON.stringify(out)));
    res.status(status).json(out === undefined ? { ok: true } : out);
  } catch (err: any) {
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const field = first?.path?.join('.') || 'input';
      res.status(400).json({ error: { message: friendlyZod(field, first?.message), status: 400, fields: err.flatten().fieldErrors } });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { message: err.message, status: err.status, details: err.details } });
      return;
    }
    const status = err?.status && Number.isInteger(err.status) ? err.status : 500;
    if (status >= 500) console.error('[rabs]', req.method, req.originalUrl, err);
    res.status(status).json({ error: { message: status >= 500 ? 'Something went wrong. Please try again.' : err.message, status } });
  }
};

const LABELS: Record<string, string> = {
  name: 'Name', phone: 'Phone', email: 'Email', scheduledAt: 'Date & time', amount: 'Amount', lengthM: 'Length', widthM: 'Width',
  lengthFt: 'Length (ft)', lengthIn: 'Length (in)', widthFt: 'Width (ft)', widthIn: 'Width (in)', scheduledDate: 'Date', description: 'Description',
  qty: 'Quantity', unitPrice: 'Price', signedName: 'Customer name', postcode: 'Postcode'
};
function friendlyZod(field: string, msg?: string) {
  const key = field.split('.').pop() || field;
  let text = msg ?? 'is not valid';
  if (/received nan|expected number/i.test(text)) text = 'must be a number';
  else if (/^required$/i.test(text)) text = 'is required';
  else if (/^expected (string|boolean)/i.test(text)) text = 'is not valid';
  return `${LABELS[key] ?? key}: ${text}`;
}

const parse = <T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> => schema.parse(data ?? {});
const id = (req: Request, key = 'id') => parseId(req.params[key]);

function parseBoolOpt(v: unknown): boolean | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v).toLowerCase();
  if (['1', 'true', 'yes'].includes(s)) return true;
  if (['0', 'false', 'no'].includes(s)) return false;
  return undefined;
}

function printOptsFromQuery(req: Request): PrintOptions {
  return {
    hideMeasurements: parseBoolOpt(req.query.hideMeasurements),
    hideCustomerDetails: parseBoolOpt(req.query.hideCustomerDetails)
  };
}

// ---- Schemas -----------------------------------------------------------------------

const optStr = (max = 255) => z.string().trim().max(max).optional().nullable();
const ukPhone = z.string().trim().max(40).regex(/^[+\d][\d\s()-]{6,}$/, 'enter a valid phone number').optional().nullable().or(z.literal(''));
const email = z.string().trim().email('enter a valid email').max(190).optional().nullable().or(z.literal(''));
const postcode = z.string().trim().max(10).regex(/^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/, 'enter a valid UK postcode').optional().nullable().or(z.literal(''));
const idStr = z.union([z.string().regex(/^\d+$/), z.number().int().positive()]).transform(String);
const money = (max = 1_000_000) => z.coerce.number().min(0, 'cannot be negative').max(max, `must be ${max.toLocaleString()} or less`);
const areaUnitSchema = z.enum(['m2', 'sqyd']);
const depositModeSchema = z.enum(['percent', 'fixed', 'none']);
const visitStageSchema = z.enum(['scheduled', 'dispatched', 'arrived', 'measured', 'work_in_progress', 'completed', 'cancelled']);
const shippingStatusSchema = z.enum(['not_required', 'pending', 'packed', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered', 'failed']);

const customerSchema = z.object({
  name: z.string().trim().min(2, 'is required').max(160),
  phone: ukPhone,
  email,
  addressLine1: optStr(190),
  addressLine2: optStr(190),
  city: optStr(100),
  postcode,
  source: optStr(60),
  notes: optStr(2000)
}).refine((c) => !!(c.phone || c.email), { message: 'enter a phone number or email', path: ['phone'] });

const appointmentSchema = z.object({
  scheduledAt: z.string().min(8, 'is required'),
  preferredDay: optStr(10),
  preferredSlot: optStr(60),
  slot: optStr(60),
  durationMin: z.coerce.number().int().min(15).max(480).optional(),
  purpose: optStr(40).transform((v) => v || undefined),
  staffUserId: idStr.optional().nullable(),
  notes: optStr(2000),
  visitStage: visitStageSchema.optional()
});

const enquirySchema = z.object({
  customerId: idStr.optional(),
  customer: customerSchema.optional(),
  title: optStr(190),
  areaUnit: areaUnitSchema.optional().nullable(),
  siteAddress: optStr(255),
  requiresFitting: z.boolean().optional(),
  requiresDelivery: z.boolean().optional(),
  notes: optStr(2000),
  preferredDay: optStr(10),
  preferredSlot: optStr(60),
  customerAvailability: optStr(120),
  paymentDueDate: optStr(10),
  depositMode: depositModeSchema.optional().nullable(),
  depositPercent: z.coerce.number().min(0).max(100).optional().nullable(),
  depositFixedAmount: money(100000).optional().nullable(),
  shippingMethod: optStr(80),
  shippingAddress: optStr(500),
  shippingCost: money(10000).optional(),
  appointment: appointmentSchema.optional().nullable(),
  allowDuplicate: z.boolean().optional()
}).refine((d) => d.customerId || d.customer, { message: 'choose an existing customer or enter a new one', path: ['customer'] });

const dimNum = z.coerce.number().min(0, 'cannot be negative').max(100, 'must be 100 or less');
const areaNum = z.coerce.number().min(0, 'cannot be negative').max(10000, 'must be 10,000 or less');
const roomSchema = z.object({
  name: z.string().trim().min(1, 'is required').max(80).optional(),
  roomCategoryId: idStr.optional().nullable(),
  categoryName: optStr(80),
  unitInput: z.enum(['m', 'ftin']).default('m'),
  areaUnit: areaUnitSchema.optional(),
  areaInput: areaNum.optional().nullable(),
  areaM2: areaNum.optional().nullable(),
  areaSqyd: areaNum.optional().nullable(),
  lengthM: dimNum.optional().nullable(),
  widthM: dimNum.optional().nullable(),
  lengthFt: z.coerce.number().int().min(0).max(330).optional().nullable(),
  lengthIn: z.coerce.number().min(0).max(11.99, 'must be less than 12').optional().nullable(),
  widthFt: z.coerce.number().int().min(0).max(330).optional().nullable(),
  widthIn: z.coerce.number().min(0).max(11.99, 'must be less than 12').optional().nullable(),
  doors: z.coerce.number().int().min(0).max(20).optional(),
  stairs: z.coerce.number().int().min(0).max(60).optional(),
  productId: idStr.optional().nullable(),
  productQty: z.coerce.number().min(0.01).max(10000).optional().nullable(),
  notes: optStr(2000),
  accessories: z.array(z.object({ productId: idStr, qty: z.coerce.number().min(0.01).max(10000) })).max(30).optional()
});

const paymentSchema = z.object({
  amount: z.coerce.number().positive('must be more than £0').max(1_000_000),
  method: z.enum(['cash', 'card', 'bank_transfer', 'finance', 'cheque', 'other']).default('card'),
  kind: z.enum(['deposit', 'part', 'balance', 'refund']).optional(),
  paidAt: optStr(40),
  reference: optStr(120),
  notes: optStr(255)
});

const bookingSchema = z.object({
  type: z.enum(['fitting', 'delivery']),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'choose a date'),
  slot: optStr(60).transform((v) => v || undefined),
  startTime: z.string().trim().regex(/^\d{1,2}:\d{2}$/, 'use HH:MM format').optional().nullable(),
  estimatedDurationHours: z.coerce.number().min(0.25).max(24).optional().nullable(),
  customerAvailability: optStr(120),
  staffUserId: idStr.optional().nullable(),
  instructions: optStr(2000),
  allowConflict: z.boolean().optional()
});

const productSchema = z.object({
  code: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2).max(255),
  category: z.string().trim().min(1).max(60),
  kind: z.enum(['flooring', 'accessory', 'furniture', 'service']),
  unit: z.enum(['m2', 'sqyd', 'linear_m', 'item', 'pack', 'roll']),
  calcMethod: z.enum(['per_m2', 'per_sqyd', 'per_linear_m', 'per_item', 'per_pack']),
  rollWidthM: z.coerce.number().min(0.5).max(10).optional().nullable(),
  packCoverageM2: z.coerce.number().min(0.01).max(1000).optional().nullable(),
  wastagePercent: z.coerce.number().min(0).max(50).optional(),
  costPrice: money(100000),
  sellPrice: money(100000),
  minSellPrice: money(100000).optional().nullable(),
  accessoryBasis: z.enum(['area', 'perimeter', 'door', 'each']).optional().nullable(),
  accessoryFactor: z.coerce.number().min(0).max(100).optional().nullable(),
  appliesTo: z.array(z.string().max(60)).max(20).optional().nullable(),
  defaultSelected: z.boolean().optional(),
  variantId: idStr.optional().nullable(),
  colour: optStr(120),
  supplier: optStr(120),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional()
});

const accessorySchema = z.object({
  code: optStr(60).transform((v) => v || undefined),
  name: z.string().trim().min(2).max(255),
  category: optStr(60).transform((v) => v || undefined),
  unit: z.enum(['m2', 'sqyd', 'linear_m', 'item', 'pack', 'roll']).optional(),
  calcMethod: z.enum(['per_m2', 'per_sqyd', 'per_linear_m', 'per_item', 'per_pack']).optional(),
  costPrice: money(100000).optional(),
  sellPrice: money(100000).optional(),
  defaultPrice: money(100000).optional(),
  minSellPrice: money(100000).optional().nullable(),
  accessoryBasis: z.enum(['area', 'perimeter', 'door', 'each']).optional(),
  accessoryFactor: z.coerce.number().min(0).max(100).optional().nullable(),
  appliesTo: z.array(z.string().max(60)).max(20).optional().nullable(),
  defaultSelected: z.boolean().optional(),
  wastagePercent: z.coerce.number().min(0).max(50).optional(),
  packCoverageM2: z.coerce.number().min(0.01).max(1000).optional().nullable(),
  supplier: optStr(120),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional()
});

const labourSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().min(1).max(60).default('ANY'),
  roomType: optStr(60),
  basis: z.enum(['per_m2', 'per_sqyd', 'per_room', 'per_stair', 'per_item', 'fixed']),
  costRate: money(100000),
  sellRate: money(100000),
  minCharge: money(100000).optional(),
  isActive: z.boolean().optional()
});

const quoteLineInputSchema = z.object({
  description: z.string().trim().max(255).optional(),
  qty: z.coerce.number().min(0.01).max(10000).optional(),
  unitPrice: z.coerce.number().min(-100000).max(100000).optional(),
  unitCost: money(100000).optional(),
  unit: optStr(20).transform((v) => v || undefined),
  roomId: idStr.optional().nullable(),
  productId: idStr.optional().nullable(),
  accessoryId: idStr.optional().nullable(),
  lineType: z.enum(['product', 'accessory', 'labour', 'custom']).optional(),
  overrideReason: optStr(500)
}).refine((b) => Boolean(b.productId || b.accessoryId) || (b.description && b.description.trim().length >= 2), {
  message: 'description, productId or accessoryId is required'
});

const hex = z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'must be a colour like #2563EB');

const mediaRuleSchema = z.object({
  enabled: z.boolean(),
  required: z.boolean(),
  minCount: z.coerce.number().int().min(0).max(20),
  photoKinds: z.array(z.string().max(30)).max(10).optional(),
  jobTypes: z.array(z.enum(['fitting', 'delivery', 'both'])).max(5).optional()
});

const mediaPolicySchema = z.object({
  measurement: mediaRuleSchema.optional(),
  fitting_before: mediaRuleSchema.optional(),
  fitting_after: mediaRuleSchema.optional(),
  delivery_before: mediaRuleSchema.optional(),
  delivery_after: mediaRuleSchema.optional(),
  completion: mediaRuleSchema.optional(),
  job_close: mediaRuleSchema.optional()
});

const letterheadSchema = z.object({
  logoUrl: optStr(600),
  businessName: optStr(200),
  address: optStr(500),
  addressLines: z.array(z.string().max(120)).max(10).optional(),
  phone: optStr(60),
  email: optStr(190),
  website: optStr(200),
  vatNo: optStr(60),
  companyNo: optStr(60),
  footer: optStr(2000),
  terms: optStr(4000),
  primaryColor: hex.optional().nullable(),
  accentColor: hex.optional().nullable(),
  textColor: hex.optional().nullable()
});

// ---- Meta, search, dashboard, catalogues, uploads -----------------------------------

rabsRouter.get('/meta', h((ctx) => V.meta(ctx)));
rabsRouter.get('/dashboard', h((ctx) => V.dashboard(ctx)));
rabsRouter.get('/search', h((ctx, req) => V.search(ctx, String(req.query.q || ''))));
rabsRouter.get('/notify/status', h(async () => notifyChannelsStatus()));
rabsRouter.get('/room-categories', h((ctx, req) => A.listRoomCategories(ctx, req.query.includeInactive === '1')));
rabsRouter.get('/accessories', h((ctx) => A.listAccessories(ctx, false)));
rabsRouter.get('/letterhead', h((ctx) => A.getLetterhead(ctx, false)));

rabsRouter.post('/upload', photos, h(async (ctx, req) => {
  const files = uploadedFiles(req);
  const jobId = req.body?.jobId || req.query.jobId;
  const kind = req.body?.kind || req.query.kind;
  const caption = req.body?.caption;
  return J.uploadGenericFiles(ctx, files, {
    jobId: jobId ? parseId(jobId, 'jobId') : undefined,
    kind: kind ? String(kind) : undefined,
    caption: caption ? String(caption) : undefined
  });
}, 201));

// ---- Customers & enquiries ------------------------------------------------------------

rabsRouter.get('/customers', h((ctx, req) => J.listCustomers(ctx, {
  q: req.query.q as string | undefined,
  source: req.query.source as string | undefined,
  hasJobs: req.query.hasJobs as string | undefined,
  sort: req.query.sort as string | undefined,
  page: req.query.page !== undefined ? Number(req.query.page) : undefined,
  limit: req.query.limit !== undefined ? Number(req.query.limit) : undefined,
})));
rabsRouter.get('/customers/duplicates', h((ctx, req) => J.findDuplicateCustomers(ctx, req.query.phone as string, req.query.email as string)));
rabsRouter.get('/customers/:id', h((ctx, req) => J.getCustomer(ctx, id(req))));
rabsRouter.get('/customers/:id/previous-quotes', h(async (ctx, req) => Q.listRecentQuotes(ctx, { customerId: id(req), limit: Number(req.query.limit) || 25 })));
rabsRouter.post('/customers', h(async (ctx, req) => J.createCustomer(ctx, parse(customerSchema, req.body)), 201));
rabsRouter.patch('/customers/:id', h((ctx, req) => J.updateCustomer(ctx, id(req), parse(customerSchema.innerType().partial(), req.body))));

/** One screen: new/existing customer → job number → optional appointment. */
rabsRouter.post(
  '/enquiries',
  h(async (ctx, req) => {
    const b = parse(enquirySchema, req.body);
    let customerId = b.customerId;
    if (!customerId && b.customer) {
      if (!b.allowDuplicate) {
        const dups = await J.findDuplicateCustomers(ctx, b.customer.phone, b.customer.email || null);
        if (dups.length) throw new HttpError(409, `${dups[0].name} already has this phone/email. Open the existing customer or tick "create anyway".`, { duplicates: dups });
      }
      customerId = (await J.createCustomer(ctx, b.customer)).id;
    }
    const job = await J.createJob(ctx, {
      customerId: customerId!,
      title: b.title,
      areaUnit: b.areaUnit,
      siteAddress: b.siteAddress,
      requiresFitting: b.requiresFitting,
      requiresDelivery: b.requiresDelivery,
      notes: b.notes,
      preferredDay: b.preferredDay,
      preferredSlot: b.preferredSlot,
      customerAvailability: b.customerAvailability,
      paymentDueDate: b.paymentDueDate,
      depositMode: b.depositMode,
      depositPercent: b.depositPercent,
      depositFixedAmount: b.depositFixedAmount,
      shippingMethod: b.shippingMethod,
      shippingAddress: b.shippingAddress,
      shippingCost: b.shippingCost
    });
    if (b.appointment) await J.createAppointment(ctx, job.id, b.appointment);
    return V.jobAggregate(ctx, job.id);
  }, 201)
);

// ---- Jobs ------------------------------------------------------------------------------

rabsRouter.get('/jobs', h((ctx, req) => V.listJobs(ctx, req.query as any)));
rabsRouter.get('/jobs/:id', h((ctx, req) => V.jobAggregate(ctx, id(req))));
rabsRouter.patch(
  '/jobs/:id',
  h(async (ctx, req) => {
    const b = parse(
      z.object({
        title: optStr(190),
        areaUnit: areaUnitSchema.optional().nullable(),
        siteAddress: optStr(255),
        notes: optStr(4000),
        requiresFitting: z.boolean().optional(),
        requiresDelivery: z.boolean().optional(),
        surveyorUserId: idStr.optional().nullable(),
        preferredDay: optStr(10),
        preferredSlot: optStr(60),
        customerAvailability: optStr(120),
        estimatedFittingHours: z.coerce.number().min(0.25).max(24).optional().nullable(),
        paymentDueDate: optStr(10),
        depositMode: depositModeSchema.optional().nullable(),
        depositPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        depositFixedAmount: money(100000).optional().nullable()
      }),
      req.body
    );
    await J.updateJob(ctx, id(req), b);
    return V.jobAggregate(ctx, id(req));
  })
);
rabsRouter.patch(
  '/jobs/:id/deposit',
  h(async (ctx, req) => {
    const b = parse(
      z.object({
        depositMode: depositModeSchema.optional().nullable(),
        depositPercent: z.coerce.number().min(0).max(100).optional().nullable(),
        depositFixedAmount: money(100000).optional().nullable()
      }),
      req.body
    );
    await O.updateJobDeposit(ctx, id(req), b);
    return V.jobAggregate(ctx, id(req));
  })
);
rabsRouter.get('/jobs/:id/shipping', h((ctx, req) => O.getJobShipping(ctx, id(req))));
rabsRouter.patch(
  '/jobs/:id/shipping',
  h((ctx, req) =>
    O.updateJobShipping(
      ctx,
      id(req),
      parse(
        z.object({
          requiresDelivery: z.boolean().optional(),
          shippingMethod: optStr(80),
          shippingAddress: optStr(500),
          shippingCost: money(10000).optional().nullable(),
          shippingCarrier: optStr(80),
          shippingTrackingNumber: optStr(120),
          shippingStatus: shippingStatusSchema.optional(),
          shippingNotes: optStr(2000)
        }),
        req.body
      )
    )
  )
);
rabsRouter.post('/jobs/:id/appointments', h(async (ctx, req) => (await J.createAppointment(ctx, id(req), parse(appointmentSchema, req.body)), V.jobAggregate(ctx, id(req))), 201));
rabsRouter.post(
  '/jobs/:id/visit-stage',
  h(async (ctx, req) => {
    const b = parse(z.object({ stage: visitStageSchema, appointmentId: idStr.optional().nullable(), notes: optStr(1000) }), req.body);
    return J.setVisitStage(ctx, { jobId: id(req), appointmentId: b.appointmentId ?? undefined, stage: b.stage, notes: b.notes });
  })
);
rabsRouter.post('/jobs/:id/measurement', h(async (ctx, req) => J.startMeasurement(ctx, id(req), parse(z.object({ appointmentId: idStr.optional().nullable() }), req.body).appointmentId)));
rabsRouter.post('/jobs/:id/quotes', h(async (ctx, req) => Q.createQuoteFromMeasurement(ctx, id(req)), 201));
rabsRouter.post('/jobs/:id/convert', h(async (ctx, req) => (await Q.convertToJob(ctx, id(req)), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/payments', h(async (ctx, req) => (await O.recordPayment(ctx, id(req), parse(paymentSchema, req.body)), V.jobAggregate(ctx, id(req))), 201));
rabsRouter.get('/jobs/:id/payment-reminders', h((ctx, req) => O.listPaymentReminders(ctx, id(req))));
rabsRouter.post(
  '/jobs/:id/payment-reminders',
  h(
    (ctx, req) =>
      O.createPaymentReminder(
        ctx,
        id(req),
        parse(
          z.object({
            kind: z.enum(['deposit', 'balance', 'overdue']).optional(),
            channel: z.enum(['email', 'sms', 'whatsapp', 'call', 'note']).optional(),
            dueDate: optStr(10),
            notes: optStr(2000),
            send: z.boolean().optional()
          }),
          req.body
        )
      ),
    201
  )
);
rabsRouter.post('/jobs/:id/materials/check', h(async (ctx, req) => (await O.checkMaterials(ctx, id(req)), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/bookings', h(async (ctx, req) => (await O.bookWork(ctx, id(req), parse(bookingSchema, req.body)), V.jobAggregate(ctx, id(req))), 201));
rabsRouter.post('/jobs/:id/invoice', h(async (ctx, req) => (await O.generateInvoice(ctx, id(req), parse(z.object({ dueDate: optStr(10) }), req.body).dueDate), V.jobAggregate(ctx, id(req)))));
rabsRouter.post(
  '/jobs/:id/invoice/send',
  h((ctx, req) =>
    O.sendInvoice(
      ctx,
      id(req),
      parse(
        z.object({
          sendEmail: z.boolean().optional(),
          sendWhatsapp: z.boolean().optional(),
          dueDate: optStr(10),
          hideMeasurements: z.boolean().optional(),
          hideCustomerDetails: z.boolean().optional()
        }),
        req.body
      )
    )
  )
);
rabsRouter.get('/jobs/:id/invoice/pdf', async (req: Request, res: Response) => {
  try {
    const ctx = await buildCtx(req);
    if (isScopedFieldUser(ctx)) throw new HttpError(403, 'Not authorized to access invoices');
    requireCap(ctx, 'invoices', 'payments', 'view_prices');
    const pdf = await buildInvoicePdfBuffer(ctx.orgId, id(req), printOptsFromQuery(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ error: { message: status >= 500 ? 'Failed to generate invoice PDF' : err.message, status } });
  }
});
rabsRouter.post(
  '/jobs/:id/notify',
  h((ctx, req) =>
    O.sendJobNotification(
      ctx,
      id(req),
      parse(z.object({ channel: z.enum(['email', 'whatsapp', 'both']).default('both'), subject: optStr(200).transform((v) => v || undefined), message: optStr(2000).transform((v) => v || undefined), template: optStr(80).transform((v) => v || undefined) }), req.body)
    )
  )
);
rabsRouter.post(
  '/jobs/:id/variations',
  h(async (ctx, req) => {
    const b = parse(z.object({ description: z.string().trim().min(2, 'is required').max(255), netAmount: z.coerce.number().min(-100000).max(100000), approve: z.boolean().optional() }), req.body);
    await O.addVariation(ctx, id(req), b);
    return V.jobAggregate(ctx, id(req));
  }, 201)
);
rabsRouter.post('/jobs/:id/issue', h(async (ctx, req) => (await O.raiseIssue(ctx, id(req), parse(z.object({ note: z.string().trim().min(3, 'describe the issue').max(1000) }), req.body).note), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/issue/resolve', h(async (ctx, req) => (await O.resolveIssue(ctx, id(req), parse(z.object({ note: optStr(1000) }), req.body).note), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/close', h(async (ctx, req) => (await O.closeJob(ctx, id(req), parse(z.object({ force: z.boolean().optional(), reason: optStr(500) }), req.body)), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/reopen', h(async (ctx, req) => (await O.reopenJob(ctx, id(req)), V.jobAggregate(ctx, id(req)))));
rabsRouter.post('/jobs/:id/files', photos, h(async (ctx, req) => J.addJobFiles(ctx, id(req), uploadedFiles(req), (req.body?.kind as any) || 'document', (req.body?.caption as string) || undefined), 201));

// ---- Appointments ------------------------------------------------------------------------

rabsRouter.get('/appointments', h((ctx, req) => J.listAppointments(ctx, req.query.from as string, req.query.to as string, req.query.staff as string)));
rabsRouter.patch('/appointments/:id', h((ctx, req) => J.updateAppointment(ctx, id(req), parse(appointmentSchema.partial().extend({ status: z.enum(['booked', 'done', 'cancelled']).optional() }), req.body))));
rabsRouter.post(
  '/appointments/:id/visit-stage',
  h((ctx, req) => {
    const b = parse(z.object({ stage: visitStageSchema, notes: optStr(1000) }), req.body);
    return J.setVisitStage(ctx, { appointmentId: id(req), stage: b.stage, notes: b.notes });
  })
);

// ---- Measurement & rooms --------------------------------------------------------------------

rabsRouter.patch('/measurements/:id', h((ctx, req) => J.updateMeasurementNotes(ctx, id(req), parse(z.object({ notes: optStr(4000) }), req.body).notes ?? null)));
rabsRouter.post('/measurements/:id/rooms', h(async (ctx, req) => J.addRoom(ctx, id(req), parse(roomSchema, req.body)), 201));
rabsRouter.patch('/rooms/:id', h((ctx, req) => J.updateRoom(ctx, id(req), parse(roomSchema.partial(), req.body))));
rabsRouter.delete('/rooms/:id', h((ctx, req) => J.deleteRoom(ctx, id(req))));
rabsRouter.post('/rooms/:id/photos', photos, h(async (ctx, req) => J.addRoomPhotos(ctx, id(req), uploadedFiles(req)), 201));
rabsRouter.post('/calc/room', h((ctx, req) => J.calcRoomPreview(ctx, parse(roomSchema.extend({ name: z.string().optional().default('Room') }), req.body))));
rabsRouter.delete('/files/:id', h((ctx, req) => J.deleteFile(ctx, id(req))));

// ---- Quotes & Invoices ----------------------------------------------------------------------

rabsRouter.get('/quotes/recent', h((ctx, req) => Q.listRecentQuotes(ctx, { customerId: req.query.customerId ? parseId(req.query.customerId, 'customerId') : undefined, limit: Number(req.query.limit) || 25 })));
rabsRouter.get('/quotes/:id', h((ctx, req) => Q.getQuote(ctx, id(req))));
rabsRouter.get('/quotes/:id/pdf', async (req: Request, res: Response) => {
  try {
    const ctx = await buildCtx(req);
    if (isScopedFieldUser(ctx)) throw new HttpError(403, 'Not authorized to access quotation PDFs');
    requireCap(ctx, 'quotes', 'view_prices');
    const pdf = await buildQuotePdfBuffer(ctx.orgId, id(req), printOptsFromQuery(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ error: { message: status >= 500 ? 'Failed to generate quote PDF' : err.message, status } });
  }
});
rabsRouter.patch(
  '/quotes/:id',
  h((ctx, req) =>
    Q.updateQuote(
      ctx,
      id(req),
      parse(
        z.object({
          discountType: z.enum(['none', 'percent', 'fixed']).optional(),
          discountValue: money(100000).optional(),
          deliveryCharge: money(10000).optional(),
          depositMode: depositModeSchema.optional().nullable(),
          depositPercent: z.coerce.number().min(0).max(100).optional().nullable(),
          depositFixedAmount: money(100000).optional().nullable(),
          notes: optStr(4000),
          validUntil: optStr(10)
        }),
        req.body
      )
    )
  )
);
rabsRouter.post(
  '/quotes/:id/lines',
  h((ctx, req) => {
    if (Array.isArray(req.body?.lines)) {
      const b = parse(z.object({ lines: z.array(quoteLineInputSchema).min(1).max(100) }), req.body);
      return Q.addQuoteLinesBulk(ctx, id(req), b.lines);
    }
    return Q.addQuoteLine(ctx, id(req), parse(quoteLineInputSchema, req.body));
  }, 201)
);
rabsRouter.post(
  '/quotes/:id/lines/bulk',
  h((ctx, req) => Q.addQuoteLinesBulk(ctx, id(req), parse(z.object({ lines: z.array(quoteLineInputSchema).min(1).max(100) }), req.body).lines), 201)
);
rabsRouter.post(
  '/quotes/:id/lines/quick-add',
  h((ctx, req) => {
    if (Array.isArray(req.body?.items)) {
      const b = parse(z.object({ items: z.array(quoteLineInputSchema).min(1).max(100) }), req.body);
      return Q.quickAddQuoteLines(ctx, id(req), b.items);
    }
    return Q.quickAddQuoteLines(ctx, id(req), [parse(quoteLineInputSchema, req.body)]);
  }, 201)
);
rabsRouter.post(
  '/quotes/:id/copy-from/:sourceQuoteId',
  h((ctx, req) =>
    Q.copyLinesFromQuote(
      ctx,
      id(req),
      id(req, 'sourceQuoteId'),
      parse(
        z.object({
          mode: z.enum(['append', 'replace']).optional(),
          lineIds: z.array(idStr).max(200).optional(),
          includeCustomOnly: z.boolean().optional()
        }),
        req.body
      )
    )
  )
);
rabsRouter.patch(
  '/quotes/:id/lines/:lineId',
  h((ctx, req) =>
    Q.updateQuoteLine(
      ctx,
      id(req),
      parseId(req.params.lineId),
      parse(
        z.object({
          qty: z.coerce.number().min(0.01).max(10000).optional(),
          unitPrice: z.coerce.number().min(-100000).max(100000).optional(),
          description: optStr(255).transform((v) => v || undefined),
          overrideReason: optStr(500)
        }),
        req.body
      )
    )
  )
);
rabsRouter.delete('/quotes/:id/lines/:lineId', h((ctx, req) => Q.deleteQuoteLine(ctx, id(req), parseId(req.params.lineId))));
rabsRouter.post('/quotes/:id/rebuild', h(async (ctx, req) => {
  const { quote } = await Q.getQuote(ctx, id(req));
  return Q.createQuoteFromMeasurement(ctx, quote.jobId);
}));
rabsRouter.post(
  '/quotes/:id/send',
  h((ctx, req) =>
    Q.sendQuote(
      ctx,
      id(req),
      parse(
        z.object({
          sendEmail: z.boolean().optional(),
          sendWhatsapp: z.boolean().optional(),
          hideMeasurements: z.boolean().optional(),
          hideCustomerDetails: z.boolean().optional()
        }),
        req.body
      )
    )
  )
);
rabsRouter.post('/quotes/:id/revise', h((ctx, req) => Q.reviseQuote(ctx, id(req)), 201));
rabsRouter.post('/quotes/:id/decline', h((ctx, req) => Q.declineQuote(ctx, id(req))));
rabsRouter.post(
  '/quotes/:id/accept',
  h(async (ctx, req) => {
    const b = parse(z.object({ acceptedByName: optStr(160), convert: z.boolean().optional() }), req.body);
    const job = await Q.acceptQuote(ctx, id(req), b);
    return V.jobAggregate(ctx, job.id);
  })
);

rabsRouter.get('/invoices/:id/pdf', async (req: Request, res: Response) => {
  try {
    const ctx = await buildCtx(req);
    if (isScopedFieldUser(ctx)) throw new HttpError(403, 'Not authorized to access invoices');
    requireCap(ctx, 'invoices', 'payments', 'view_prices');
    const inv = await AppDataSource.getRepository(RabsInvoice).findOne({ where: { id: id(req), organizationId: ctx.orgId } });
    if (!inv) throw new HttpError(404, 'Invoice not found');
    const pdf = await buildInvoicePdfBuffer(ctx.orgId, inv.jobId, printOptsFromQuery(req));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ error: { message: status >= 500 ? 'Failed to generate invoice PDF' : err.message, status } });
  }
});
rabsRouter.post(
  '/invoices/:id/send',
  h((ctx, req) =>
    O.sendInvoiceById(
      ctx,
      id(req),
      parse(
        z.object({
          sendEmail: z.boolean().optional(),
          sendWhatsapp: z.boolean().optional(),
          dueDate: optStr(10),
          hideMeasurements: z.boolean().optional(),
          hideCustomerDetails: z.boolean().optional()
        }),
        req.body
      )
    )
  )
);

// ---- Payments, variations, materials ------------------------------------------------------------

rabsRouter.delete('/payments/:id', h((ctx, req) => O.deletePayment(ctx, id(req))));
rabsRouter.post('/variations/:id/approve', h((ctx, req) => O.setVariationStatus(ctx, id(req), 'approved')));
rabsRouter.post('/variations/:id/reject', h((ctx, req) => O.setVariationStatus(ctx, id(req), 'rejected')));
rabsRouter.post('/materials/:id/status', h((ctx, req) => O.setMaterialStatus(ctx, id(req), parse(z.object({ status: z.enum(['ordered', 'received']) }), req.body).status)));

// ---- Fitting / delivery & field work -----------------------------------------------------------

rabsRouter.get('/my-work', h((ctx, req) => O.myWork(ctx, (['today', 'upcoming', 'all'].includes(String(req.query.scope)) ? req.query.scope : 'upcoming') as any)));
rabsRouter.get('/bookings/conflicts', h((ctx, req) => {
  requireCap(ctx, 'bookings');
  const q = parse(
    z.object({
      staffUserId: idStr.optional(),
      scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: optStr(60),
      startTime: z.string().trim().regex(/^\d{1,2}:\d{2}$/).optional(),
      estimatedDurationHours: z.coerce.number().min(0.25).max(24).optional(),
      excludeBookingId: idStr.optional()
    }),
    req.query
  );
  return O.checkBookingConflicts(ctx.orgId, q);
}));
rabsRouter.patch('/bookings/:id', h((ctx, req) => O.updateBooking(ctx, id(req), parse(bookingSchema.partial(), req.body))));
rabsRouter.post('/bookings/:id/cancel', h((ctx, req) => O.cancelBooking(ctx, id(req))));
rabsRouter.post('/bookings/:id/start', h((ctx, req) => O.startBooking(ctx, id(req))));
rabsRouter.put('/bookings/:id/checklist', h((ctx, req) => {
  const b = parse(z.object({ checklist: z.array(z.object({ label: z.string().min(1).max(200), done: z.boolean() })).max(40), notes: optStr(4000) }), req.body);
  return O.updateChecklist(ctx, id(req), b.checklist, b.notes);
}));
rabsRouter.post('/bookings/:id/photos', photos, h(async (ctx, req) => {
  const kind = parse(z.object({ kind: z.enum(['before', 'after']) }), { kind: req.body?.kind || req.query.kind }).kind;
  return O.addBookingPhotos(ctx, id(req), kind, uploadedFiles(req));
}, 201));
rabsRouter.post('/bookings/:id/signature', h((ctx, req) => {
  const b = parse(z.object({ dataUrl: z.string().max(8_000_000), signedName: z.string().trim().min(2, 'is required').max(160) }), req.body);
  return O.saveSignature(ctx, id(req), b.dataUrl, b.signedName);
}));
rabsRouter.post('/bookings/:id/complete', h((ctx, req) => O.completeBooking(ctx, id(req), parse(z.object({ notes: optStr(4000) }), req.body).notes)));

// ---- Reports -------------------------------------------------------------------------------------

rabsRouter.get('/reports/pipeline', h((ctx) => V.reportPipeline(ctx)));
rabsRouter.get('/reports/sales', h((ctx, req) => V.reportSales(ctx, req.query.from as string, req.query.to as string)));
rabsRouter.get('/reports/outstanding', h((ctx) => V.reportOutstanding(ctx)));
rabsRouter.get('/reports/schedule', h((ctx, req) => V.reportSchedule(ctx, req.query.from as string, req.query.to as string)));
rabsRouter.get('/reports/purchasing', h((ctx) => V.reportPurchasing(ctx)));

// ---- Admin -----------------------------------------------------------------------------------------

rabsRouter.use('/admin', async (req: Request, res: Response, next: NextFunction) => {
  if (req.method === 'GET') return next();
  try {
    requireCap(await buildCtx(req), 'admin');
    next();
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : 500;
    res.status(status).json({ error: { message: status >= 500 ? 'Something went wrong. Please try again.' : err.message, status } });
  }
});

rabsRouter.get('/admin/settings', h((ctx) => A.getAdminSettings(ctx)));
rabsRouter.put(
  '/admin/settings',
  h((ctx, req) =>
    A.updateSettings(
      ctx,
      parse(
        z.object({
          vatRate: z.coerce.number().min(0).max(0.5).optional(),
          pricesIncludeVat: z.boolean().optional(),
          depositMode: depositModeSchema.optional(),
          depositPercent: z.coerce.number().min(0).max(100).optional(),
          depositFixedAmount: money(100000).optional(),
          depositMinAmount: money(100000).optional(),
          autoCloseWhenPaid: z.boolean().optional(),
          defaultDeliveryCharge: money(10000).optional(),
          defaultAreaUnit: areaUnitSchema.optional(),
          quoteValidityDays: z.coerce.number().int().min(1).max(365).optional(),
          jobPrefix: z.string().trim().min(1).max(20).optional(),
          quotePrefix: z.string().trim().min(1).max(20).optional(),
          invoicePrefix: z.string().trim().min(1).max(20).optional(),
          nextJobNumber: z.coerce.number().int().min(1).optional(),
          nextQuoteNumber: z.coerce.number().int().min(1).optional(),
          nextInvoiceNumber: z.coerce.number().int().min(1).optional(),
          documentFooter: optStr(2000),
          quoteTerms: optStr(4000),
          companyDetails: z.record(z.string().max(300)).optional().nullable(),
          mediaPolicy: mediaPolicySchema.optional(),
          appointmentSlots: z.object({
            appointmentSlots: z.array(z.object({ key: z.string().min(1).max(40), label: z.string().min(1).max(100), startTime: z.string().regex(/^\d{1,2}:\d{2}$/), endTime: z.string().regex(/^\d{1,2}:\d{2}$/) })).optional(),
            fittingSlots: z.array(z.object({ key: z.string().min(1).max(40), label: z.string().min(1).max(100), startTime: z.string().regex(/^\d{1,2}:\d{2}$/), endTime: z.string().regex(/^\d{1,2}:\d{2}$/) })).optional(),
            allowCustomerSlotChoice: z.boolean().optional()
          }).optional(),
          reminderSettings: z.object({
            enabled: z.boolean().optional(),
            leadHours: z.array(z.coerce.number().positive().max(720)).max(10).optional(),
            notifyAdmin: z.boolean().optional(),
            notifyAssignee: z.boolean().optional(),
            notifyCustomer: z.boolean().optional(),
            adminEmails: z.array(z.string().email().max(190)).max(20).optional(),
            channels: z.object({ email: z.boolean().optional(), whatsapp: z.boolean().optional(), sms: z.boolean().optional() }).optional(),
            types: z.object({ appointment: z.boolean().optional(), fitting: z.boolean().optional(), delivery: z.boolean().optional(), paymentDue: z.boolean().optional() }).optional()
          }).optional(),
          printDefaults: z.object({ hideMeasurements: z.boolean().optional(), hideCustomerDetails: z.boolean().optional() }).optional(),
          letterhead: letterheadSchema.optional(),
          shippingOptions: z.array(z.object({ code: z.string().min(1).max(40), label: z.string().min(1).max(100), cost: money(10000), description: optStr(255).transform((v) => v || undefined) })).max(20).optional()
        }),
        req.body
      ) as any
    )
  )
);

// Room categories (Admin CRUD)
rabsRouter.get('/admin/room-categories', h((ctx) => (requireCap(ctx, 'admin'), A.listRoomCategories(ctx, true))));
rabsRouter.post('/admin/room-categories', h((ctx, req) => A.createRoomCategory(ctx, parse(z.object({ name: z.string().trim().min(1).max(80), sortOrder: z.coerce.number().int().min(0).max(9999).optional(), isActive: z.boolean().optional() }), req.body)), 201));
rabsRouter.patch('/admin/room-categories/:id', h((ctx, req) => A.updateRoomCategory(ctx, id(req), parse(z.object({ name: z.string().trim().min(1).max(80).optional(), sortOrder: z.coerce.number().int().min(0).max(9999).optional(), isActive: z.boolean().optional() }), req.body))));
rabsRouter.delete('/admin/room-categories/:id', h((ctx, req) => A.deleteRoomCategory(ctx, id(req))));

// Accessories catalogue (Admin CRUD)
rabsRouter.get('/admin/accessories', h((ctx) => (requireCap(ctx, 'admin'), A.listAccessories(ctx, true))));
rabsRouter.post('/admin/accessories', h((ctx, req) => A.createAccessory(ctx, parse(accessorySchema, req.body)), 201));
rabsRouter.patch('/admin/accessories/:id', h((ctx, req) => A.updateAccessory(ctx, id(req), parse(accessorySchema.partial(), req.body))));
rabsRouter.delete('/admin/accessories/:id', h((ctx, req) => A.deleteAccessory(ctx, id(req), req.query.hard === 'true')));

// Media policy (Admin)
rabsRouter.get('/admin/media-policy', h((ctx) => A.getMediaPolicy(ctx)));
rabsRouter.put(
  '/admin/media-policy',
  h((ctx, req) => {
    const raw =
      req.body?.mediaPolicy && typeof req.body.mediaPolicy === 'object'
        ? { ...req.body.mediaPolicy, ...Object.fromEntries(Object.entries(req.body).filter(([k]) => k !== 'mediaPolicy')) }
        : req.body;
    return A.updateMediaPolicy(ctx, parse(mediaPolicySchema, raw));
  })
);

// Reminders (Admin)
rabsRouter.get('/admin/reminders/settings', h((ctx) => A.getReminderConfig(ctx)));
rabsRouter.put(
  '/admin/reminders/settings',
  h((ctx, req) =>
    A.updateReminderConfig(
      ctx,
      parse(
        z.object({
          enabled: z.boolean().optional(),
          leadHours: z.array(z.coerce.number().positive().max(720)).max(10).optional(),
          notifyAdmin: z.boolean().optional(),
          notifyAssignee: z.boolean().optional(),
          notifyCustomer: z.boolean().optional(),
          adminEmails: z.array(z.string().email().max(190)).max(20).optional(),
          channels: z.object({ email: z.boolean().optional(), whatsapp: z.boolean().optional(), sms: z.boolean().optional() }).optional(),
          types: z.object({ appointment: z.boolean().optional(), fitting: z.boolean().optional(), delivery: z.boolean().optional(), paymentDue: z.boolean().optional() }).optional()
        }),
        req.body?.reminderSettings ?? req.body
      ) as any
    )
  )
);
rabsRouter.get('/admin/reminders/logs', h((ctx, req) => A.getReminderLogsAdmin(ctx, req.query.jobId ? parseId(req.query.jobId, 'jobId') : undefined, Number(req.query.limit) || 100)));
rabsRouter.post('/admin/reminders/run', h((ctx, req) => A.runRemindersNow(ctx, Boolean(req.body?.dryRun))));

// Letterhead (Admin)
rabsRouter.get('/admin/letterhead', h((ctx) => A.getLetterhead(ctx, true)));
rabsRouter.put(
  '/admin/letterhead',
  h((ctx, req) => {
    const raw =
      req.body?.letterhead && typeof req.body.letterhead === 'object'
        ? { ...req.body.letterhead, ...Object.fromEntries(Object.entries(req.body).filter(([k]) => k !== 'letterhead' && k !== 'resolved')) }
        : req.body;
    return A.updateLetterhead(ctx, parse(letterheadSchema, raw));
  })
);
rabsRouter.post('/admin/letterhead/logo', photos, h((ctx, req) => A.uploadLetterheadLogo(ctx, uploadedFiles(req)[0])));

rabsRouter.get('/admin/statuses', h((ctx) => A.listStatuses(ctx)));
rabsRouter.put(
  '/admin/statuses',
  h((ctx, req) =>
    A.updateStatuses(ctx, parse(z.object({ statuses: z.array(z.object({ code: z.string().max(40), label: z.string().trim().min(1).max(80).optional(), color: hex.optional(), textColor: hex.optional(), nextActionLabel: optStr(80), isActive: z.boolean().optional() })).max(40) }), req.body).statuses)
  )
);
rabsRouter.get('/admin/products', h((ctx) => A.listProducts(ctx)));
rabsRouter.post('/admin/products', h((ctx, req) => A.createProduct(ctx, parse(productSchema, req.body) as any), 201));
rabsRouter.patch('/admin/products/:id', h((ctx, req) => A.updateProduct(ctx, id(req), parse(productSchema.partial(), req.body) as any)));
rabsRouter.get('/admin/labour-rules', h((ctx) => A.listLabour(ctx)));
rabsRouter.post('/admin/labour-rules', h((ctx, req) => A.createLabour(ctx, parse(labourSchema, req.body) as any), 201));
rabsRouter.patch('/admin/labour-rules/:id', h((ctx, req) => A.updateLabour(ctx, id(req), parse(labourSchema.partial(), req.body) as any)));
rabsRouter.get('/admin/audit', h((ctx, req) => A.listAudit(ctx, Number(req.query.limit) || 200)));
rabsRouter.get('/admin/permissions', h((ctx) => A.getPermissions(ctx)));
rabsRouter.put('/admin/permissions', h((ctx, req) => A.updatePermissions(ctx, parse(z.object({ matrix: z.record(z.array(z.string().max(50)).max(40)) }), req.body).matrix)));
rabsRouter.get('/admin/staff', h((ctx) => A.listStaff(ctx)));
rabsRouter.post(
  '/admin/staff',
  h((ctx, req) =>
    A.createStaff(ctx, parse(z.object({ email: z.string().trim().email('enter a valid email'), firstName: z.string().trim().min(1, 'is required').max(100), lastName: optStr(100), roleCode: z.string().min(2).max(50), password: z.string().min(8, 'must be at least 8 characters').max(100) }), req.body)),
  201)
);
rabsRouter.patch('/admin/staff/:id/role', h((ctx, req) => A.setStaffRole(ctx, id(req), parse(z.object({ roleCode: z.string().min(2).max(50) }), req.body).roleCode)));
rabsRouter.get('/admin/check', h(async (ctx) => (requireCap(ctx, 'admin'), { ok: true })));
rabsRouter.delete(
  '/admin/jobs/:id',
  h((ctx, req) =>
    O.deleteJob(ctx, id(req), parse(z.object({ confirm: z.string().trim().min(1, 'type the job number to confirm').max(40), reason: optStr(255), deleteCustomer: z.boolean().optional() }), req.body))
  )
);
