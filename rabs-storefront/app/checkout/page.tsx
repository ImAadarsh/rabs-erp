'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, CardElement, useStripe, useElements } from '@stripe/react-stripe-js';
import { Lock, CreditCard, Banknote, Landmark } from 'lucide-react';
import { useAuth } from '@/components/auth-context';
import { useCart } from '@/components/cart-context';
import { StorefrontApi } from '@/lib/api';
import { formatPrice } from '@/lib/format';
import type { StoreSettings, Address, ShippingMethod } from '@/lib/types';

const PAYMENT_METHODS = [
  { value: 'stripe', label: 'Pay by card', icon: CreditCard },
  { value: 'bank_transfer', label: 'Bank transfer', icon: Landmark },
  { value: 'cod', label: 'Cash on delivery', icon: Banknote }
];

const EMPTY_ADDRESS = {
  firstName: '',
  lastName: '',
  company: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  stateProvince: '',
  postalCode: '',
  countryCode: 'GB',
  phone: '',
  email: ''
};

function StripeCardForm({ clientSecret, onResult }: { clientSecret: string; onResult: (ok: boolean, error?: string) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (!stripe || !elements) return;
    setSubmitting(true);
    setError(null);
    const card = elements.getElement(CardElement);
    if (!card) {
      setError('Card details are required.');
      setSubmitting(false);
      return;
    }
    const result = await stripe.confirmCardPayment(clientSecret, { payment_method: { card } });
    if (result.error) {
      setError(result.error.message || 'Payment failed');
      setSubmitting(false);
      onResult(false, result.error.message);
      return;
    }
    if (result.paymentIntent?.status === 'succeeded') {
      setSubmitting(false);
      onResult(true);
    } else {
      setError('Payment is still processing. Please check your orders.');
      setSubmitting(false);
      onResult(false, 'processing');
    }
  }

  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-5">
      <div className="rounded-xl border border-neutral-300 p-3">
        <CardElement options={{ style: { base: { fontSize: '15px', color: '#1a1816' } } }} />
      </div>
      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      <button type="button" onClick={confirm} disabled={submitting || !stripe} className="btn-brand mt-4 w-full">
        <Lock size={16} /> {submitting ? 'Processing…' : 'Pay now'}
      </button>
    </div>
  );
}

export default function CheckoutPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { cart, loading: cartLoading } = useCart();

  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [shippingMethod, setShippingMethod] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('stripe');
  const [useSavedAddress, setUseSavedAddress] = useState(true);
  const [shippingAddressId, setShippingAddressId] = useState('');
  const [inlineAddress, setInlineAddress] = useState(EMPTY_ADDRESS);
  const [notes, setNotes] = useState('');
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    StorefrontApi.settings().then((s) => {
      setSettings(s);
      setShippingMethod(s.shipping.methods[0]?.code || '');
      setPaymentMethod(s.payment.methods.includes('stripe') ? 'stripe' : s.payment.methods[0] || 'cod');
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      StorefrontApi.addresses().then((a) => {
        setAddresses(a);
        const def = a.find((x) => x.isDefault) || a[0];
        if (def) setShippingAddressId(def.id);
        else setUseSavedAddress(false);
      }).catch(() => setUseSavedAddress(false));
    }
  }, [user]);

  const methods = settings?.shipping?.methods || [];
  const stripePublishableKey = settings?.payment?.stripePublishableKey || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
  const stripePromise = useMemo(() => (stripePublishableKey ? loadStripe(stripePublishableKey) : null), [stripePublishableKey]);

  const selectedMethod: ShippingMethod | undefined = methods.find((m) => m.code === shippingMethod);
  const shippingCost = selectedMethod ? (selectedMethod.freeOverAmount !== null && cart && cart.subtotal >= selectedMethod.freeOverAmount ? 0 : selectedMethod.price) : 0;
  const total = (cart?.subtotal || 0) + shippingCost;

  async function placeOrder() {
    setError(null);
    setSubmitting(true);
    try {
      const body: any = {
        paymentMethod,
        shippingMethod,
        notes,
        shippingAddressId: useSavedAddress ? shippingAddressId : null,
        shippingAddress: useSavedAddress ? null : inlineAddress
      };
      const res = await StorefrontApi.checkout(body);
      if (paymentMethod === 'stripe') {
        setClientSecret(res.clientSecret);
        setPlacedOrderId(res.order?.id || null);
        // StripeCardForm will call handlePaymentResult.
      } else {
        router.push(`/account/orders/${res.order.id}?placed=1`);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not place your order.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePaymentResult(ok: boolean, err?: string) {
    if (ok && placedOrderId) {
      try {
        await StorefrontApi.confirmPayment(placedOrderId);
      } catch {}
      router.push(`/account/orders/${placedOrderId}?placed=1`);
    } else if (err) {
      setError(err);
    }
  }

  if (authLoading || cartLoading) {
    return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading…</div>;
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-24 text-center">
        <h1 className="font-serif text-3xl font-semibold text-neutral-900">Sign in to checkout</h1>
        <p className="mt-2 text-neutral-500">You&apos;ll need an account to place your order.</p>
        <div className="mt-8 flex justify-center gap-4">
          <Link href="/auth/login?next=/checkout" className="btn-brand">Sign in</Link>
          <Link href="/auth/register?next=/checkout" className="btn-outline">Create account</Link>
        </div>
      </div>
    );
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-24 text-center">
        <h1 className="font-serif text-3xl font-semibold text-neutral-900">Your cart is empty</h1>
        <Link href="/products" className="btn-brand mt-6 inline-flex">Shop the collection</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Checkout</h1>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_360px]">
        <div className="space-y-8">
          {/* Delivery */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="font-serif text-xl font-semibold text-neutral-900">1. Delivery</h2>
            <div className="mt-4 space-y-3">
              {methods.map((m) => (
                <label key={m.code} className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-colors ${shippingMethod === m.code ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200'}`}>
                  <div className="flex items-center gap-3">
                    <input type="radio" name="shippingMethod" checked={shippingMethod === m.code} onChange={() => setShippingMethod(m.code)} />
                    <div>
                      <p className="text-sm font-medium text-neutral-900">{m.name}</p>
                      {m.etaLabel && <p className="text-xs text-neutral-500">{m.etaLabel}</p>}
                    </div>
                  </div>
                  <span className="text-sm font-semibold text-neutral-900">
                    {m.freeOverAmount !== null && cart.subtotal >= m.freeOverAmount ? 'Free' : formatPrice(m.price)}
                  </span>
                </label>
              ))}
            </div>
          </section>

          {/* Address */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="font-serif text-xl font-semibold text-neutral-900">2. Delivery address</h2>
            {addresses.length > 0 && (
              <div className="mt-4 flex items-center gap-3">
                <input type="radio" id="saved" checked={useSavedAddress} onChange={() => setUseSavedAddress(true)} />
                <label htmlFor="saved" className="text-sm">Use a saved address</label>
              </div>
            )}
            {addresses.length > 0 && useSavedAddress && (
              <select value={shippingAddressId} onChange={(e) => setShippingAddressId(e.target.value)} className="input mt-3">
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>{a.firstName} {a.lastName}, {a.addressLine1}, {a.city} {a.postalCode}</option>
                ))}
              </select>
            )}
            {addresses.length > 0 && (
              <div className="mt-4 flex items-center gap-3">
                <input type="radio" id="new" checked={!useSavedAddress} onChange={() => setUseSavedAddress(false)} />
                <label htmlFor="new" className="text-sm">Use a new address</label>
              </div>
            )}
            {(!addresses.length || !useSavedAddress) && (
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(
                  [
                    ['firstName', 'First name'], ['lastName', 'Last name'],
                    ['addressLine1', 'Address line 1'], ['addressLine2', 'Address line 2'],
                    ['city', 'City'], ['postalCode', 'Postcode'],
                    ['phone', 'Phone'], ['countryCode', 'Country code']
                  ] as [keyof typeof EMPTY_ADDRESS, string][]
                ).map(([key, label]) => (
                  <div key={key} className={key === 'addressLine1' || key === 'addressLine2' ? 'sm:col-span-2' : ''}>
                    <label className="label">{label}</label>
                    <input
                      className="input"
                      value={inlineAddress[key]}
                      onChange={(e) => setInlineAddress((s) => ({ ...s, [key]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Payment */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="font-serif text-xl font-semibold text-neutral-900">3. Payment</h2>
            <div className="mt-4 space-y-3">
              {(settings?.payment?.methods || ['stripe', 'bank_transfer', 'cod']).map((m) => {
                const meta = PAYMENT_METHODS.find((p) => p.value === m) || PAYMENT_METHODS[0];
                return (
                  <label key={m} className={`flex cursor-pointer items-center justify-between rounded-xl border p-4 transition-colors ${paymentMethod === m ? 'border-neutral-900 bg-neutral-50' : 'border-neutral-200'}`}>
                    <div className="flex items-center gap-3">
                      <input type="radio" name="paymentMethod" checked={paymentMethod === m} onChange={() => { setPaymentMethod(m); setClientSecret(null); }} />
                      <meta.icon size={18} className="text-neutral-500" />
                      <span className="text-sm font-medium text-neutral-900">{meta.label}</span>
                    </div>
                  </label>
                );
              })}
            </div>

            {paymentMethod === 'bank_transfer' && settings?.payment?.bankDetails && (
              <div className="mt-4 rounded-xl bg-neutral-50 p-4 text-sm text-neutral-600">
                <p className="font-medium text-neutral-900">Bank details</p>
                {Object.entries(settings.payment.bankDetails).map(([k, v]) => (
                  <p key={k} className="mt-1 capitalize">{k.replace(/([A-Z])/g, ' $1')}: <span className="font-medium">{String(v)}</span></p>
                ))}
              </div>
            )}

            <div className="mt-4">
              <label className="label">Order notes (optional)</label>
              <textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Any delivery instructions…" />
            </div>

            {clientSecret && stripePromise && (
              <div className="mt-5">
                <Elements stripe={stripePromise} options={{ clientSecret }}>
                  <StripeCardForm clientSecret={clientSecret} onResult={handlePaymentResult} />
                </Elements>
              </div>
            )}
          </section>
        </div>

        {/* Summary */}
        <div className="h-fit rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="font-serif text-xl font-semibold text-neutral-900">Order summary</h2>
          <div className="mt-4 max-h-64 space-y-3 overflow-y-auto">
            {cart.items.map((line) => (
              <div key={line.id} className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                  {line.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={line.image} alt="" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="flex-1 text-sm">
                  <p className="text-neutral-900">{line.name}{line.variantName ? ` — ${line.variantName}` : ''}</p>
                  <p className="text-neutral-500">× {line.quantity}</p>
                </div>
                <span className="text-sm font-medium">{formatPrice(line.lineTotal)}</span>
              </div>
            ))}
          </div>
          <div className="mt-4 space-y-2 border-t border-neutral-100 pt-4 text-sm">
            <div className="flex justify-between text-neutral-600"><span>Subtotal</span><span>{formatPrice(cart.subtotal)}</span></div>
            <div className="flex justify-between text-neutral-600"><span>Delivery</span><span>{shippingCost === 0 ? 'Free' : formatPrice(shippingCost)}</span></div>
            <div className="flex justify-between border-t border-neutral-100 pt-3 text-base font-semibold text-neutral-900">
              <span>Total</span><span>{formatPrice(total)}</span>
            </div>
          </div>

          {error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          {paymentMethod !== 'stripe' && (
            <button onClick={placeOrder} disabled={submitting || !shippingMethod} className="btn-brand mt-6 w-full">
              {submitting ? 'Placing order…' : 'Place order'}
            </button>
          )}
          {paymentMethod === 'stripe' && !clientSecret && (
            <button onClick={placeOrder} disabled={submitting || !shippingMethod} className="btn-brand mt-6 w-full">
              {submitting ? 'Preparing…' : 'Continue to payment'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
