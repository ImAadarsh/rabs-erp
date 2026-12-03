/** Delivery-driver router: driver-facing (DRIVER role) + admin (ADMIN/SUPER_ADMIN). Staff JWT. */
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import multer from 'multer';
import { authMiddleware } from '@middlewares/auth.js';
import { requireRoles } from '@middlewares/rbac.js';
import { uploadFile } from '@utils/storage.js';
import * as Driver from '@services/delivery/driverService.js';
import { StorefrontError } from '@services/storefront/storefrontCore.js';

export const driverRouter = Router();

function sendErr(res: Response, err: any) {
  if (err instanceof StorefrontError) {
    res.status(err.status).json({ error: { message: err.message, status: err.status } });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: { message: err.issues[0]?.message || 'Invalid input', status: 400 } });
    return;
  }
  console.error('[driver]', err);
  res.status(500).json({ error: { message: 'Something went wrong. Please try again.', status: 500 } });
}

const h = (fn: (req: Request) => Promise<unknown>, status = 200) => async (req: Request, res: Response) => {
  try {
    const out = await fn(req);
    res.status(status).json(out === undefined ? { ok: true } : out);
  } catch (err) {
    sendErr(res, err);
  }
};

const orgIdOf = (req: Request) => String((req as any).auth?.orgId || process.env.STOREFRONT_ORG_ID || '1');
const userIdOf = (req: Request) => String((req as any).auth?.sub);

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });

// All driver routes are staff-JWT protected.
driverRouter.use(authMiddleware);

// ---- Driver-facing ------------------------------------------------------------------

const driverOnly = requireRoles('DRIVER');

driverRouter.post('/upload', driverOnly, (req: Request, res: Response, next: NextFunction) =>
  upload.single('file')(req, res, (err: any) => {
    if (err) return sendErr(res, new StorefrontError(400, err.message || 'Upload failed'));
    next();
  }), async (req: Request, res: Response) => {
  try {
    if (!req.file) throw new StorefrontError(400, 'No file uploaded');
    const result = await uploadFile({ file: req.file, folder: `delivery/${orgIdOf(req)}`, allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/gif', 'image/heif', 'image/avif'] });
    res.status(201).json({ url: result.url, key: result.key, fileName: result.fileName });
  } catch (err) {
    sendErr(res, err);
  }
});

driverRouter.get('/me', driverOnly, h(async (req) => Driver.driverProfile(orgIdOf(req), userIdOf(req))));

driverRouter.patch('/me', driverOnly, h(async (req) => {
  const b = z.object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    vehicleType: z.string().trim().max(100).optional().nullable(),
    vehicleRegistration: z.string().trim().max(50).optional().nullable()
  }).parse(req.body);
  return Driver.updateDriverProfile(orgIdOf(req), userIdOf(req), b);
}));

driverRouter.get('/stats', driverOnly, h(async (req) => Driver.driverProfile(orgIdOf(req), userIdOf(req))));

driverRouter.get('/shift', driverOnly, h(async (req) => Driver.shiftStatus(orgIdOf(req), userIdOf(req))));
driverRouter.post('/shift/clock-in', driverOnly, h(async (req) => Driver.clockIn(orgIdOf(req), userIdOf(req))));
driverRouter.post('/shift/clock-out', driverOnly, h(async (req) => Driver.clockOut(orgIdOf(req), userIdOf(req))));

driverRouter.get('/routes', driverOnly, h(async (req) => Driver.listDriverRoutes(orgIdOf(req), userIdOf(req), req.query.date ? String(req.query.date) : undefined)));
driverRouter.get('/routes/:id', driverOnly, h(async (req) => Driver.getDriverRoute(orgIdOf(req), userIdOf(req), String(req.params.id))));
driverRouter.get('/stops/:id', driverOnly, h(async (req) => Driver.getDriverStop(orgIdOf(req), userIdOf(req), String(req.params.id))));
driverRouter.post('/routes/:id/start', driverOnly, h(async (req) => Driver.startRoute(orgIdOf(req), userIdOf(req), String(req.params.id))));
driverRouter.post('/routes/:id/complete', driverOnly, h(async (req) => Driver.completeRoute(orgIdOf(req), userIdOf(req), String(req.params.id))));

driverRouter.patch('/stops/:id/status', driverOnly, h(async (req) => {
  const b = z.object({
    status: z.enum(['en_route', 'arrived', 'in_progress', 'delivered', 'failed', 'skipped']),
    reason: z.string().trim().max(2000).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable()
  }).parse(req.body);
  return Driver.updateStopStatus(orgIdOf(req), userIdOf(req), String(req.params.id), b);
}));

driverRouter.post('/stops/:id/photos', driverOnly, h(async (req) => {
  const b = z.object({
    photoUrl: z.string().trim().min(1).max(500),
    kind: z.enum(['before', 'after', 'signature']).optional()
  }).parse(req.body);
  return Driver.addStopPhoto(orgIdOf(req), userIdOf(req), String(req.params.id), b.photoUrl, b.kind || 'after');
}, 201));

driverRouter.post('/stops/:id/signature', driverOnly, h(async (req) => {
  const b = z.object({ signatureUrl: z.string().trim().min(1).max(500) }).parse(req.body);
  return Driver.addStopSignature(orgIdOf(req), userIdOf(req), String(req.params.id), b.signatureUrl);
}));

driverRouter.post('/location', driverOnly, h(async (req) => {
  const b = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    bearing: z.number().optional().nullable(),
    speed: z.number().optional().nullable(),
    accuracy: z.number().optional().nullable()
  }).parse(req.body);
  return Driver.postLocation(orgIdOf(req), userIdOf(req), b);
}));

// ---- Admin --------------------------------------------------------------------------

const adminOnly = requireRoles('ADMIN', 'SUPER_ADMIN');

driverRouter.get('/admin/drivers', adminOnly, h(async (req) => Driver.listDrivers(orgIdOf(req))));

driverRouter.post('/admin/drivers', adminOnly, h(async (req) => {
  const b = z.object({
    userId: z.string().min(1),
    firstName: z.string().trim().max(100).optional(),
    lastName: z.string().trim().max(100).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    email: z.string().trim().max(255).optional().nullable(),
    licenseNumber: z.string().trim().max(100).optional().nullable(),
    vehicleType: z.string().trim().max(100).optional().nullable(),
    vehicleRegistration: z.string().trim().max(50).optional().nullable()
  }).parse(req.body);
  return Driver.createDriver(orgIdOf(req), b);
}, 201));

driverRouter.patch('/admin/drivers/:id', adminOnly, h(async (req) => {
  const b = z.object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    email: z.string().trim().max(255).optional().nullable(),
    licenseNumber: z.string().trim().max(100).optional().nullable(),
    vehicleType: z.string().trim().max(100).optional().nullable(),
    vehicleRegistration: z.string().trim().max(50).optional().nullable(),
    status: z.enum(['active', 'inactive', 'suspended']).optional()
  }).parse(req.body);
  return Driver.updateDriver(orgIdOf(req), String(req.params.id), b);
}));

driverRouter.get('/admin/routes', adminOnly, h(async (req) => Driver.listRoutes(orgIdOf(req), req.query.driverId ? String(req.query.driverId) : undefined)));
driverRouter.get('/admin/routes/:id', adminOnly, h(async (req) => Driver.adminRouteDetail(orgIdOf(req), String(req.params.id))));

driverRouter.post('/admin/routes', adminOnly, h(async (req) => {
  const b = z.object({
    driverId: z.string().min(1),
    routeDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().trim().max(200).optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable()
  }).parse(req.body);
  return Driver.createRoute(orgIdOf(req), b);
}, 201));

driverRouter.delete('/admin/routes/:id', adminOnly, h(async (req) => Driver.deleteRoute(orgIdOf(req), String(req.params.id))));

driverRouter.post('/admin/routes/:id/stops', adminOnly, h(async (req) => {
  const b = z.object({
    orderId: z.string().optional().nullable(),
    storefrontOrderId: z.string().optional().nullable(),
    customerName: z.string().trim().max(200).optional().nullable(),
    addressLine1: z.string().trim().max(255).optional().nullable(),
    addressLine2: z.string().trim().max(255).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    postalCode: z.string().trim().max(20).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    latitude: z.number().optional().nullable(),
    longitude: z.number().optional().nullable(),
    scheduledTime: z.string().optional().nullable(),
    sequence: z.number().int().optional()
  }).parse(req.body);
  return Driver.addStopToRoute(orgIdOf(req), String(req.params.id), b);
}, 201));

driverRouter.patch('/admin/stops/:id', adminOnly, h(async (req) => {
  const b = z.object({
    sequence: z.number().int().optional(),
    status: z.enum(['pending', 'assigned', 'en_route', 'arrived', 'in_progress', 'delivered', 'failed', 'skipped', 'cancelled']).optional(),
    customerName: z.string().trim().max(200).optional().nullable(),
    addressLine1: z.string().trim().max(255).optional().nullable(),
    addressLine2: z.string().trim().max(255).optional().nullable(),
    city: z.string().trim().max(100).optional().nullable(),
    postalCode: z.string().trim().max(20).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    latitude: z.number().optional().nullable(),
    longitude: z.number().optional().nullable(),
    scheduledTime: z.string().optional().nullable(),
    reason: z.string().trim().max(2000).optional().nullable()
  }).parse(req.body);
  return Driver.updateStop(orgIdOf(req), String(req.params.id), b);
}));

driverRouter.delete('/admin/stops/:id', adminOnly, h(async (req) => Driver.deleteStop(orgIdOf(req), String(req.params.id))));

driverRouter.get('/admin/live', adminOnly, h(async (req) => Driver.liveDriverLocations(orgIdOf(req))));
