/** Public storefront router: catalog, auth, cart, checkout, orders, settings + Stripe webhook. */
import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authMiddleware } from '@middlewares/auth.js';
import { requireRoles } from '@middlewares/rbac.js';
import * as Auth from '@services/storefront/storefrontAuth.js';
import * as Catalog from '@services/storefront/storefrontCatalog.js';
import * as Cart from '@services/storefront/storefrontCart.js';
import * as Checkout from '@services/storefront/storefrontCheckout.js';
import * as Settings from '@services/storefront/storefrontSettings.js';
import { verifyWebhookSignature } from '@services/storefront/stripeService.js';
import { StorefrontError, storefrontOrgId } from '@services/storefront/storefrontCore.js';

export const storefrontRouter = Router();

function sendErr(res: Response, err: any) {
  if (err instanceof StorefrontError) {
    res.status(err.status).json({ error: { message: err.message, status: err.status } });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: { message: err.issues[0]?.message || 'Invalid input', status: 400 } });
    return;
  }
  console.error('[storefront]', err);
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

const sfAuth = (req: Request, res: Response, next: NextFunction) => {
  try {
    (req as any).sf = Auth.parseAuth(req.headers.authorization);
    next();
  } catch (err) {
    sendErr(res, err);
  }
};

const org = () => storefrontOrgId();

// ---- Public catalog & settings -----------------------------------------------------

storefrontRouter.get('/settings', h(async () => Settings.getPublicSettings(org())));

storefrontRouter.get('/categories', h(async () => Catalog.listCategories(org())));

storefrontRouter.get('/products', h(async (req) => {
  const q = req.query;
  const num = (v: unknown) => (v === undefined || v === '' ? undefined : Number(v));
  return Catalog.listProducts(org(), {
    category: q.category ? String(q.category) : undefined,
    subCategory: q.subCategory ? String(q.subCategory) : undefined,
    brand: q.brand ? String(q.brand) : undefined,
    q: q.q ? String(q.q) : undefined,
    minPrice: num(q.minPrice) as number | undefined,
    maxPrice: num(q.maxPrice) as number | undefined,
    sort: (q.sort as any) || 'featured',
    page: num(q.page) as number | undefined,
    limit: num(q.limit) as number | undefined
  });
}));

storefrontRouter.get('/products/:id', h(async (req) => Catalog.getProduct(org(), String(req.params.id))));

storefrontRouter.get('/search', h(async (req) => Catalog.searchProducts(org(), String(req.query.q || ''), 12)));

storefrontRouter.get('/track/:orderNumber', h(async (req) => Checkout.trackOrder(org(), String(req.params.orderNumber))));

// ---- Auth ---------------------------------------------------------------------------

storefrontRouter.post('/auth/register', h(async (req) => {
  const b = z.object({
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().max(100).optional().nullable(),
    email: z.string().trim().max(255).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    password: z.string().min(8).max(200),
    marketingOptIn: z.boolean().optional()
  }).parse(req.body);
  return Auth.register(b);
}, 201));

storefrontRouter.post('/auth/login', h(async (req) => {
  const b = z.object({ identifier: z.string().trim().min(3).max(255), password: z.string().min(1).max(200) }).parse(req.body);
  return Auth.login(b);
}));

storefrontRouter.post('/auth/otp/request', h(async (req) => {
  const b = z.object({
    identifier: z.string().trim().min(3).max(255),
    purpose: z.enum(['login', 'register', 'password_reset']).optional()
  }).parse(req.body);
  return Auth.requestOtp({ identifier: b.identifier, purpose: b.purpose });
}));

storefrontRouter.post('/auth/otp/verify', h(async (req) => {
  const b = z.object({
    identifier: z.string().trim().min(3).max(255),
    code: z.string().trim().min(4).max(12),
    purpose: z.enum(['login', 'register', 'password_reset']).optional()
  }).parse(req.body);
  return Auth.verifyOtp({ identifier: b.identifier, code: b.code, purpose: b.purpose });
}));

storefrontRouter.post('/auth/google', h(async (req) => {
  const b = z.object({ credential: z.string().min(10).max(10000) }).parse(req.body);
  const { verifyGoogleIdToken } = await import('@services/storefront/storefrontGoogle.js');
  const payload = await verifyGoogleIdToken(b.credential);
  return Auth.googleLogin({
    googleId: payload.sub,
    email: payload.email,
    name: payload.name,
    avatarUrl: payload.picture
  });
}));

// ---- Customer (storefront JWT) ------------------------------------------------------

storefrontRouter.get('/me', sfAuth, h(async (req) => Auth.me((req as any).sf)));
storefrontRouter.patch('/me', sfAuth, h(async (req) => {
  const b = z.object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional().nullable(),
    phone: z.string().trim().max(50).optional().nullable(),
    marketingOptIn: z.boolean().optional(),
    avatarUrl: z.string().trim().max(500).optional().nullable()
  }).parse(req.body);
  return Auth.updateMe((req as any).sf, b);
}));

storefrontRouter.get('/addresses', sfAuth, h(async (req) => Auth.listAddresses((req as any).sf)));
storefrontRouter.post('/addresses', sfAuth, h(async (req) => {
  const b = z.object({
    addressType: z.enum(['shipping', 'billing']).optional(),
    firstName: z.string().trim().min(1).max(100),
    lastName: z.string().trim().max(100).optional().nullable(),
    company: z.string().trim().max(255).optional().nullable(),
    addressLine1: z.string().trim().min(1).max(255),
    addressLine2: z.string().trim().max(255).optional().nullable(),
    city: z.string().trim().min(1).max(100),
    stateProvince: z.string().trim().max(100).optional().nullable(),
    postalCode: z.string().trim().min(1).max(20),
    countryCode: z.string().trim().max(2).optional(),
    phone: z.string().trim().max(50).optional().nullable(),
    email: z.string().trim().max(255).optional().nullable(),
    isDefault: z.boolean().optional()
  }).parse(req.body);
  return Auth.createAddress((req as any).sf, b);
}, 201));
storefrontRouter.patch('/addresses/:id', sfAuth, h(async (req) => {
  const b = z.object({
    addressType: z.enum(['shipping', 'billing']).optional(),
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().max(100).optional().nullable(),
    company: z.string().trim().max(255).optional().nullable(),
    addressLine1: z.string().trim().min(1).max(255).optional(),
    addressLine2: z.string().trim().max(255).optional().nullable(),
    city: z.string().trim().min(1).max(100).optional(),
    stateProvince: z.string().trim().max(100).optional().nullable(),
    postalCode: z.string().trim().min(1).max(20).optional(),
    countryCode: z.string().trim().max(2).optional(),
    phone: z.string().trim().max(50).optional().nullable(),
    email: z.string().trim().max(255).optional().nullable(),
    isDefault: z.boolean().optional()
  }).parse(req.body);
  return Auth.updateAddress((req as any).sf, String(req.params.id), b);
}));
storefrontRouter.delete('/addresses/:id', sfAuth, h(async (req) => Auth.deleteAddress((req as any).sf, String(req.params.id))));

// ---- Cart ---------------------------------------------------------------------------
// Cart works for guests (x-session-id header) and signed-in customers (Bearer token).

function cartIdentityOf(req: Request): Cart.CartIdentity {
  const orgId = org();
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const auth = Auth.parseAuth(header);
      return { orgId, userId: auth.userId };
    } catch {
      /* fall through to guest */
    }
  }
  const sessionId = (req.headers['x-session-id'] as string) || (req.body?.sessionId as string) || null;
  return { orgId, sessionId };
}

storefrontRouter.get('/cart', h(async (req) => Cart.getCart(cartIdentityOf(req))));
storefrontRouter.post('/cart/items', h(async (req) => {
  const b = z.object({
    catalogItemId: z.string().min(1),
    variantId: z.string().optional().nullable(),
    quantity: z.number().int().min(1).max(999).optional(),
    options: z.record(z.any()).optional().nullable()
  }).parse(req.body);
  return Cart.addItem(cartIdentityOf(req), { catalogItemId: b.catalogItemId, variantId: b.variantId, quantity: b.quantity, options: b.options });
}, 201));
storefrontRouter.patch('/cart/items/:id', h(async (req) => {
  const b = z.object({ quantity: z.number().int().min(0).max(999) }).parse(req.body);
  return Cart.updateItemQuantity(cartIdentityOf(req), String(req.params.id), b.quantity);
}));
storefrontRouter.delete('/cart/items/:id', h(async (req) => Cart.removeItem(cartIdentityOf(req), String(req.params.id))));
storefrontRouter.delete('/cart', h(async (req) => Cart.clearCart(cartIdentityOf(req))));

// Merge a guest cart into the signed-in customer's cart after login.
storefrontRouter.post('/cart/merge', sfAuth, h(async (req) => {
  const sf = (req as any).sf;
  const sessionId = (req.headers['x-session-id'] as string) || (req.body?.sessionId as string) || null;
  await Cart.mergeCart(sf.orgId, sf.userId, sessionId);
  return Cart.getCart({ orgId: sf.orgId, userId: sf.userId });
}));

// ---- Checkout & orders --------------------------------------------------------------

storefrontRouter.post('/checkout', sfAuth, h(async (req) => {
  const b = z.object({
    paymentMethod: z.enum(['stripe', 'cod', 'bank_transfer']),
    shippingMethod: z.string().trim().min(1).max(80),
    shippingAddressId: z.string().optional().nullable(),
    shippingAddress: z.object({
      firstName: z.string().trim().min(1),
      lastName: z.string().trim().optional().nullable(),
      company: z.string().trim().optional().nullable(),
      addressLine1: z.string().trim().min(1),
      addressLine2: z.string().trim().optional().nullable(),
      city: z.string().trim().min(1),
      stateProvince: z.string().trim().optional().nullable(),
      postalCode: z.string().trim().min(1),
      countryCode: z.string().trim().max(2).optional(),
      phone: z.string().trim().optional().nullable(),
      email: z.string().trim().optional().nullable()
    }).optional().nullable(),
    billingAddressId: z.string().optional().nullable(),
    billingAddress: z.any().optional().nullable(),
    notes: z.string().trim().max(2000).optional().nullable()
  }).parse(req.body);
  return Checkout.checkout((req as any).sf, b);
}, 201));

storefrontRouter.post('/orders/:id/confirm-payment', sfAuth, h(async (req) => Checkout.confirmStripePayment((req as any).sf, String(req.params.id))));

storefrontRouter.get('/orders', sfAuth, h(async (req) => Checkout.listOrders((req as any).sf)));
storefrontRouter.get('/orders/:id', sfAuth, h(async (req) => Checkout.getOrderById((req as any).sf, String(req.params.id))));

// ---- Admin (staff) ------------------------------------------------------------------

const storefrontAdmin = requireRoles('ADMIN', 'SUPER_ADMIN');

storefrontRouter.get('/admin/orders', authMiddleware, storefrontAdmin, h(async (req) => {
  const q = req.query;
  return Checkout.adminListOrders(storefrontOrgId(), {
    paymentStatus: q.paymentStatus ? String(q.paymentStatus) : undefined,
    status: q.status ? String(q.status) : undefined
  });
}));

storefrontRouter.get('/admin/orders/:id', authMiddleware, storefrontAdmin, h(async (req) => Checkout.adminGetOrder(storefrontOrgId(), String(req.params.id))));

storefrontRouter.patch('/admin/orders/:id', authMiddleware, storefrontAdmin, h(async (req) => {
  const b = z.object({
    status: z.enum(['pending', 'confirmed', 'processing', 'completed', 'cancelled', 'refunded', 'on_hold']).optional(),
    paymentStatus: z.enum(['pending', 'awaiting_payment', 'authorized', 'paid', 'failed', 'refunded']).optional(),
    notes: z.string().trim().max(2000).optional().nullable()
  }).parse(req.body);
  return Checkout.adminUpdateOrder(storefrontOrgId(), String(req.params.id), b);
}));

storefrontRouter.get('/admin/settings', authMiddleware, storefrontAdmin, h(async () => Settings.getSettingsMap(storefrontOrgId())));

storefrontRouter.put('/admin/settings', authMiddleware, storefrontAdmin, h(async (req) => {
  const b = z.record(z.string(), z.string()).parse(req.body);
  const orgId = storefrontOrgId();
  for (const [key, value] of Object.entries(b)) {
    await Settings.setSetting(orgId, key, value);
  }
  return Settings.getSettingsMap(orgId);
}));

storefrontRouter.get('/admin/settings/public', authMiddleware, storefrontAdmin, h(async () => Settings.getPublicSettings(storefrontOrgId())));

// ---- Stripe webhook (raw body — mounted in app.ts before express.json) --------------

export async function storefrontWebhookHandler(req: Request, res: Response) {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body || {});
    const event = verifyWebhookSignature(rawBody, req.headers['stripe-signature'] as string | undefined);
    const result = await Checkout.handleStripeWebhook(event);
    res.status(200).json(result);
  } catch (err: any) {
    console.error('[storefront webhook]', err?.message || err);
    res.status(400).json({ error: { message: err?.message || 'Webhook error' } });
  }
}
