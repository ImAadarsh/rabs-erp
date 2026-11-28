import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { HttpError } from '@services/rabs/rabsCore.js';
import * as P from '@services/rabs/rabsPortal.js';

export const rabsPortalRouter = Router();

function sendErr(res: Response, err: any) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { message: err.message, status: err.status } });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: { message: err.issues[0]?.message || 'Invalid input', status: 400 } });
    return;
  }
  console.error('[rabs-portal]', err);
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

const portalAuth = (req: Request, res: Response, next: NextFunction) => {
  try {
    (req as any).portal = P.parsePortalAuth(req);
    next();
  } catch (err) {
    sendErr(res, err);
  }
};

function parseBoolOpt(v: unknown): boolean | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const s = String(v).toLowerCase();
  if (['1', 'true', 'yes'].includes(s)) return true;
  if (['0', 'false', 'no'].includes(s)) return false;
  return undefined;
}

rabsPortalRouter.post(
  '/request-otp',
  h(async (req) => {
    const { identifier } = z.object({ identifier: z.string().trim().min(3).max(160) }).parse(req.body);
    return P.requestOtp(identifier);
  })
);

rabsPortalRouter.post(
  '/verify-otp',
  h(async (req) => {
    const b = z.object({ identifier: z.string().trim().min(3).max(160), code: z.string().trim().min(4).max(12) }).parse(req.body);
    return P.verifyOtp(b.identifier, b.code);
  })
);

rabsPortalRouter.get('/me', portalAuth, h(async (req) => P.portalMe((req as any).portal)));
rabsPortalRouter.get('/slots', portalAuth, h(async (req) => P.portalGetSlots((req as any).portal)));
rabsPortalRouter.get('/jobs', portalAuth, h(async (req) => P.portalListJobs((req as any).portal)));
rabsPortalRouter.get('/jobs/:id', portalAuth, h(async (req) => P.portalGetJob((req as any).portal, String(req.params.id))));

const slotReqHandler = h(async (req) => {
  const b = z
    .object({
      preferredDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a valid date (YYYY-MM-DD)'),
      preferredSlot: z.string().trim().min(1).max(60),
      purpose: z.string().trim().max(40).optional(),
      notes: z.string().trim().max(2000).optional().nullable(),
      customerAvailability: z.string().trim().max(120).optional().nullable()
    })
    .parse(req.body);
  return P.portalRequestAppointmentSlot((req as any).portal, String(req.params.id), b);
}, 201);

rabsPortalRouter.post('/jobs/:id/appointment-request', portalAuth, slotReqHandler);
rabsPortalRouter.post('/jobs/:id/preferred-slot', portalAuth, slotReqHandler);

rabsPortalRouter.post('/quotes/:id/accept', portalAuth, h(async (req) => P.portalAcceptQuote((req as any).portal, String(req.params.id))));
rabsPortalRouter.post('/quotes/:id/decline', portalAuth, h(async (req) => P.portalDeclineQuote((req as any).portal, String(req.params.id))));

rabsPortalRouter.get('/quotes/:id/pdf', portalAuth, async (req: Request, res: Response) => {
  try {
    const pdf = await P.portalQuotePdf((req as any).portal, String(req.params.id), {
      hideMeasurements: parseBoolOpt(req.query.hideMeasurements),
      hideCustomerDetails: parseBoolOpt(req.query.hideCustomerDetails)
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err) {
    sendErr(res, err);
  }
});

rabsPortalRouter.get('/jobs/:id/invoice/pdf', portalAuth, async (req: Request, res: Response) => {
  try {
    const pdf = await P.portalInvoicePdf((req as any).portal, String(req.params.id), {
      hideMeasurements: parseBoolOpt(req.query.hideMeasurements),
      hideCustomerDetails: parseBoolOpt(req.query.hideCustomerDetails)
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${pdf.filename}"`);
    res.send(pdf.buffer);
  } catch (err) {
    sendErr(res, err);
  }
});

// Orders & shipping
rabsPortalRouter.get('/orders', portalAuth, h(async (req) => P.portalListOrders((req as any).portal)));
rabsPortalRouter.get('/orders/:id', portalAuth, h(async (req) => P.portalGetOrder((req as any).portal, String(req.params.id))));

const portalShippingHandler = h(async (req) => {
  const b = z
    .object({
      shippingAddress: z.string().trim().max(500).optional().nullable(),
      shippingMethod: z.string().trim().max(80).optional().nullable(),
      shippingNotes: z.string().trim().max(2000).optional().nullable()
    })
    .parse(req.body);
  return P.portalUpdateShipping((req as any).portal, String(req.params.id), b);
});
rabsPortalRouter.patch('/orders/:id/shipping', portalAuth, portalShippingHandler);
rabsPortalRouter.patch('/jobs/:id/shipping', portalAuth, portalShippingHandler);
