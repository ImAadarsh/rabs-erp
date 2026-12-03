/** Shared helpers for the storefront + delivery modules (lightweight, no RABS deps). */
import { env } from '@config/env.js';

export class StorefrontError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}
export const bad = (msg: string, details?: unknown) => new StorefrontError(400, msg, details);
export const notFound = (what = 'Record') => new StorefrontError(404, `${what} not found`);
export const conflict = (msg: string) => new StorefrontError(409, msg);
export const unauthorized = (msg = 'Unauthorized') => new StorefrontError(401, msg);
export const forbidden = (msg = 'Forbidden') => new StorefrontError(403, msg);

export function storefrontOrgId(): string {
  return env.STOREFRONT_ORG_ID || '1';
}

export function round2(n: number): number {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/** VAT portion of a VAT-inclusive amount. */
export function vatPortion(vatInclusive: number, vatRatePercent: number): number {
  const rate = Number(vatRatePercent || 0);
  if (rate <= 0) return 0;
  return round2((Number(vatInclusive) * rate) / (100 + rate));
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function normalizePhone(raw: string): string {
  let p = raw.replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  // Normalise UK numbers to a leading 0 form.
  if (p.startsWith('44') && p.length === 12) p = `0${p.slice(2)}`;
  return p;
}

/** Deterministic order number: SF-YYYYMMDD-XXXXX (uniqueness enforced by retry). */
export function makeOrderNumber(seq: number): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `SF-${ymd}-${String(seq % 100000).padStart(5, '0')}`;
}
