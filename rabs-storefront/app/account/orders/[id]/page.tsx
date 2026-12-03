'use client';

import { useEffect, useState, Suspense } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from '@/components/auth-context';
import { StorefrontApi } from '@/lib/api';
import { formatPrice, formatDateTime, statusLabel } from '@/lib/format';
import type { Order } from '@/lib/types';

function OrderDetail() {
  const { id } = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const justPlaced = searchParams.get('placed') === '1';
  const { user, loading } = useAuth();
  const [order, setOrder] = useState<Order | null>(null);
  const [fetching, setFetching] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.push('/auth/login?next=/account/orders/' + id);
      return;
    }
    StorefrontApi.order(String(id))
      .then(setOrder)
      .catch((e) => setError(e?.message || 'Order not found'))
      .finally(() => setFetching(false));
  }, [id, user, loading, router]);

  if (fetching) return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading…</div>;
  if (error || !order) return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">{error || 'Order not found'}</div>;

  const ship = order.shippingAddress as any;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      {justPlaced && (
        <div className="mb-8 flex items-center gap-3 rounded-2xl border border-green-200 bg-green-50 p-5 text-green-800">
          <CheckCircle2 size={22} />
          <div>
            <p className="font-semibold">Thank you for your order!</p>
            <p className="text-sm">We&apos;ll be in touch shortly to confirm your delivery.</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="micro-label">Placed {formatDateTime(order.createdAt)}</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-neutral-900">{order.orderNumber}</h1>
        </div>
        <span className={`rounded-full px-3 py-1 text-sm font-medium ${order.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : order.paymentStatus === 'failed' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
          {statusLabel(order.paymentStatus)}
        </span>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
        <div className="rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="font-serif text-xl font-semibold text-neutral-900">Items</h2>
          <div className="mt-4 space-y-4">
            {order.items.map((item, i) => (
              <div key={i} className="flex items-center justify-between border-b border-neutral-100 pb-4 last:border-0">
                <div>
                  <p className="font-medium text-neutral-900">{item.name}{item.variantName ? ` — ${item.variantName}` : ''}</p>
                  <p className="text-sm text-neutral-500">{formatPrice(item.unitPrice, order.currency)} × {item.quantity}</p>
                </div>
                <span className="font-medium">{formatPrice(item.lineTotal, order.currency)}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="font-serif text-xl font-semibold text-neutral-900">Summary</h2>
            <div className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between text-neutral-600"><span>Subtotal</span><span>{formatPrice(order.subtotal, order.currency)}</span></div>
              <div className="flex justify-between text-neutral-600"><span>Delivery</span><span>{formatPrice(order.shippingAmount, order.currency)}</span></div>
              {order.discountAmount > 0 && <div className="flex justify-between text-neutral-600"><span>Discount</span><span>-{formatPrice(order.discountAmount, order.currency)}</span></div>}
              <div className="flex justify-between border-t border-neutral-100 pt-3 font-semibold text-neutral-900"><span>Total</span><span>{formatPrice(order.total, order.currency)}</span></div>
              <p className="pt-2 text-xs text-neutral-400">Includes VAT {formatPrice(order.taxAmount, order.currency)}</p>
            </div>
            <p className="mt-4 text-sm text-neutral-500">Payment method: <span className="font-medium text-neutral-900">{statusLabel(order.paymentMethod)}</span></p>
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-6">
            <h2 className="font-serif text-xl font-semibold text-neutral-900">Delivery address</h2>
            <div className="mt-3 text-sm text-neutral-600">
              <p className="font-medium text-neutral-900">{ship?.firstName} {ship?.lastName}</p>
              <p>{ship?.addressLine1}</p>
              {ship?.addressLine2 && <p>{ship.addressLine2}</p>}
              <p>{ship?.city} {ship?.postalCode}</p>
              {ship?.phone && <p>{ship.phone}</p>}
            </div>
            {order.notes && (
              <div className="mt-4 rounded-lg bg-neutral-50 p-3 text-sm text-neutral-600">
                <p className="font-medium text-neutral-900">Notes</p>
                <p>{order.notes}</p>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-8 text-center">
        <Link href="/products" className="text-sm text-neutral-500 underline-offset-4 hover:underline">Continue shopping</Link>
      </div>
    </div>
  );
}

export default function OrderDetailPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading…</div>}>
      <OrderDetail />
    </Suspense>
  );
}
