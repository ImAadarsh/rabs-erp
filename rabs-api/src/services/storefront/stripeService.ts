/**
 * Stripe client implemented directly against the Stripe REST API (form-encoded),
 * so no extra SDK dependency is required. Webhook signature verification uses HMAC-SHA256.
 * Keys come from env (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET) — never hardcoded or logged.
 */
import crypto from 'crypto';
import { env } from '@config/env.js';

const API = 'https://api.stripe.com/v1';

function authHeader(): string {
  return `Basic ${Buffer.from(`${env.STRIPE_SECRET_KEY}:`).toString('base64')}`;
}

function formEncode(params: Record<string, any>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const v of value) parts.push(`${encodeURIComponent(key)}[]=${encodeURIComponent(String(v))}`);
    } else {
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.join('&');
}

async function request<T>(method: 'GET' | 'POST', path: string, params?: Record<string, any>): Promise<T> {
  if (!env.STRIPE_SECRET_KEY) throw new Error('Stripe is not configured (STRIPE_SECRET_KEY)');
  const opts: RequestInit = {
    method,
    headers: {
      Authorization: authHeader(),
      'Content-Type': 'application/x-www-form-urlencoded'
    }
  };
  if (params && method === 'POST') opts.body = formEncode(params);

  const res = await fetch(`${API}${path}`, opts);
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = { error: { message: text || res.statusText } };
  }
  if (!res.ok) {
    const message = json?.error?.message || `Stripe request failed (${res.status})`;
    const err: any = new Error(message);
    err.stripe = json?.error;
    err.status = res.status;
    throw err;
  }
  return json as T;
}

export interface PaymentIntent {
  id: string;
  client_secret: string;
  amount: number;
  currency: string;
  status: string;
  metadata?: Record<string, string>;
}

export async function createPaymentIntent(input: {
  amountMinor: number;
  currency: string;
  orderNumber: string;
  metadata?: Record<string, string>;
  description?: string;
  customerEmail?: string;
}): Promise<PaymentIntent> {
  return request<PaymentIntent>('POST', '/payment_intents', {
    amount: input.amountMinor,
    currency: input.currency.toLowerCase(),
    'payment_method_types[]': ['card'],
    description: input.description || `Order ${input.orderNumber}`,
    'metadata[order_number]': input.orderNumber,
    ...(input.customerEmail ? { receipt_email: input.customerEmail } : {}),
    ...Object.fromEntries(Object.entries(input.metadata || {}).map(([k, v]) => [`metadata[${k}]`, v]))
  });
}

export async function retrievePaymentIntent(id: string): Promise<PaymentIntent> {
  return request<PaymentIntent>('GET', `/payment_intents/${encodeURIComponent(id)}`);
}

export async function confirmPaymentIntent(id: string): Promise<PaymentIntent> {
  return request<PaymentIntent>('POST', `/payment_intents/${encodeURIComponent(id)}/confirm`);
}

export function verifyWebhookSignature(rawBody: string, signatureHeader: string | undefined): any {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new Error('Stripe webhook secret not configured (STRIPE_WEBHOOK_SECRET)');
  if (!signatureHeader) throw new Error('Missing Stripe-Signature header');

  const elements = signatureHeader.split(',').map((p) => p.trim());
  const ts = elements.find((e) => e.startsWith('t='))?.slice(2);
  const v1 = elements.find((e) => e.startsWith('v1='))?.slice(3);
  if (!ts || !v1) throw new Error('Invalid Stripe-Signature header');

  const signedPayload = `${ts}.${rawBody}`;
  const expected = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(signedPayload, 'utf8').digest('hex');

  const a = Buffer.from(v1, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new Error('Stripe webhook signature verification failed');
  }

  const toleranceSec = 300;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > toleranceSec) {
    throw new Error('Stripe webhook timestamp outside tolerance');
  }

  return JSON.parse(rawBody);
}
