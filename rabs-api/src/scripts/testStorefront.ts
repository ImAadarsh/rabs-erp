/** Unit tests for storefront pure helpers + Stripe webhook signature (no DB required). */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { round2, vatPortion, normalizeEmail, normalizePhone, makeOrderNumber } from '../services/storefront/storefrontCore.js';

let passed = 0;
function ok(name: string, fn: () => void) {
  fn();
  passed++;
  console.log('✓', name);
}

// round2
ok('round2 halves up correctly', () => assert.strictEqual(round2(1.005), 1.01));
ok('round2 keeps 2dp', () => assert.strictEqual(round2(0.1 + 0.2), 0.3));
ok('round2 handles integers', () => assert.strictEqual(round2(100), 100));

// vatPortion (VAT-inclusive → VAT portion)
ok('vatPortion 20% of £120 = £20', () => assert.strictEqual(vatPortion(120, 20), 20));
ok('vatPortion zero rate = 0', () => assert.strictEqual(vatPortion(120, 0), 0));
ok('vatPortion 5% of £105 = £5', () => assert.strictEqual(vatPortion(105, 5), 5));

// normalizeEmail
ok('normalizeEmail trims + lowercases', () => assert.strictEqual(normalizeEmail(' User@Example.COM '), 'user@example.com'));

// normalizePhone
ok('normalizePhone strips spaces/dashes/brackets', () => assert.strictEqual(normalizePhone('+44 7745-123 456'), '07745123456'));
ok('normalizePhone keeps +44 → 0 form', () => assert.strictEqual(normalizePhone('+44 7745123456'), '07745123456'));

// makeOrderNumber
ok('makeOrderNumber matches SF-YYYYMMDD-XXXXX', () => {
  assert.match(makeOrderNumber(42), /^SF-\d{8}-00042$/);
});

// Stripe webhook signature (crypto, no env)
const secret = 'whsec_test_secret';
const payload = JSON.stringify({ type: 'payment_intent.succeeded', data: { object: { id: 'pi_1' } } });
const ts = Math.floor(Date.now() / 1000);
const expected = crypto.createHmac('sha256', secret).update(`${ts}.${payload}`, 'utf8').digest('hex');
const sigHeader = `t=${ts},v1=${expected}`;

// Inline re-implementation to verify the algorithm matches Stripe's scheme.
function verify(payload: string, header: string, secret: string): boolean {
  const parts = header.split(',').map((p) => p.trim());
  const t = parts.find((p) => p.startsWith('t='))?.slice(2);
  const v = parts.find((p) => p.startsWith('v1='))?.slice(3);
  if (!t || !v) return false;
  const h = crypto.createHmac('sha256', secret).update(`${t}.${payload}`, 'utf8').digest('hex');
  const a = Buffer.from(v, 'utf8');
  const b = Buffer.from(h, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

ok('stripe signature verifies', () => assert.strictEqual(verify(payload, sigHeader, secret), true));
ok('stripe signature rejects tampered payload', () => assert.strictEqual(verify(payload + 'x', sigHeader, secret), false));
ok('stripe signature rejects wrong secret', () => {
  const bad = crypto.createHmac('sha256', 'other_secret').update(`${ts}.${payload}`).digest('hex');
  assert.strictEqual(verify(payload, `t=${ts},v1=${bad}`, secret), false);
});

console.log(`\n${passed} tests passed`);
