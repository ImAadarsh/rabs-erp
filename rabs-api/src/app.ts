import express from 'express';
import path from 'node:path';
import cors from 'cors';
import helmet from 'helmet';
import createError from 'http-errors';
import { env } from './config/env.js';
import { uploadsRoot } from './utils/storage.js';
import { iamRouter } from './routes/iam.js';
import { catalogRouter } from './routes/catalog.js';
import { inventoryRouter } from './routes/inventory.js';
import { ordersRouter } from './routes/orders.js';
import { financeRouter } from './routes/finance.js';
import { hrRouter } from './routes/hr.js';
import { crmRouter } from './routes/crm.js';
import { marketingRouter } from './routes/marketing.js';
import { socialRouter } from './routes/social.js';
import { analyticsRouter } from './routes/analytics.js';
import { b2bRouter } from './routes/b2b.js';
import { integrationsRouter } from './routes/integrations.js';
import { pmRouter } from './routes/pm.js';
import { fulfillmentRouter } from './routes/fulfillment.js';
import { rabsRouter } from './routes/rabs.js';
import { storefrontRouter, storefrontWebhookHandler } from './routes/storefront.js';
import { driverRouter } from './routes/driver.js';
import { requirePageAccess, registerApiRouters } from './middlewares/rbac.js';
import { secretStrippingReplacer } from './utils/responseSanitizer.js';

const app = express();
app.set('json replacer', secretStrippingReplacer);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
);
app.use(cors({
  origin: true,
  credentials: true
}));
app.use('/api/social/meta/callback', (_req, res, next) => {
  res.removeHeader('X-Frame-Options');
  res.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; form-action *; frame-ancestors *"
  );
  next();
});
app.use(
  '/uploads',
  cors({ origin: true, credentials: true }),
  express.static(uploadsRoot, {
    maxAge: '30d',
    index: false,
    dotfiles: 'deny',
    setHeaders: (res, filePath) => {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      // Some send/mime-db versions do not map modern image formats; with
      // nosniff set, a wrong Content-Type stops the browser rendering them.
      const ext = path.extname(filePath).toLowerCase();
      if (ext === '.avif') res.setHeader('Content-Type', 'image/avif');
      else if (ext === '.webp') res.setHeader('Content-Type', 'image/webp');
      if (/\.(html?|svg|xml|js|mjs)$/i.test(filePath)) res.setHeader('Content-Disposition', 'attachment');
    }
  })
);
// Stripe webhook must read the raw body, so mount it before the JSON parser.
app.post('/api/storefront/webhook', express.raw({ type: 'application/json' }), storefrontWebhookHandler);

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', env: env.NODE_ENV });
});

app.get('/api', (_req, res) => {
  res.json({
    message: 'Welcome to RABS API',
    version: '1.0.0',
    status: 'operational',
    documentation: `${env.PUBLIC_API_URL}/health`,
    endpoints: {
      health: '/api/health',
      iam: '/api/iam',
      catalog: '/api/catalog',
      inventory: '/api/inventory',
      orders: '/api/orders',
      finance: '/api/finance',
      hr: '/api/hr',
      crm: '/api/crm',
      marketing: '/api/marketing',
      social: '/api/social',
      analytics: '/api/analytics',
      b2b: '/api/b2b',
      integrations: '/api/integrations',
      pm: '/api/pm',
      fulfillment: '/api/fulfillment',
      rabs: '/api/rabs',
      storefront: '/api/storefront',
      driver: '/api/driver'
    }
  });
});

const apiRouter = express.Router();
apiRouter.use(requirePageAccess);
apiRouter.use('/iam', iamRouter);
apiRouter.use('/catalog', catalogRouter);
apiRouter.use('/inventory', inventoryRouter);
apiRouter.use('/orders', ordersRouter);
apiRouter.use('/finance', financeRouter);
apiRouter.use('/crm', crmRouter);
apiRouter.use('/hr', hrRouter);
apiRouter.use('/marketing', marketingRouter);
apiRouter.use('/social', socialRouter);
apiRouter.use('/analytics', analyticsRouter);
apiRouter.use('/b2b', b2bRouter);
apiRouter.use('/integrations', integrationsRouter);
apiRouter.use('/pm', pmRouter);
apiRouter.use('/fulfillment', fulfillmentRouter);
apiRouter.use('/rabs', rabsRouter);
apiRouter.use('/storefront', storefrontRouter);
apiRouter.use('/driver', driverRouter);

registerApiRouters({
  iam: iamRouter,
  catalog: catalogRouter,
  inventory: inventoryRouter,
  orders: ordersRouter,
  finance: financeRouter,
  crm: crmRouter,
  hr: hrRouter,
  marketing: marketingRouter,
  social: socialRouter,
  analytics: analyticsRouter,
  b2b: b2bRouter,
  integrations: integrationsRouter,
  pm: pmRouter,
  fulfillment: fulfillmentRouter,
  rabs: rabsRouter,
  storefront: storefrontRouter,
  driver: driverRouter
});

app.use('/api', apiRouter);

app.use((_req, _res, next) => {
  next(createError(404, 'Route not found'));
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = err.status || 500;
  res.status(status).json({
    error: {
      message: err.message || 'Internal Server Error',
      status
    }
  });
});

export default app;
