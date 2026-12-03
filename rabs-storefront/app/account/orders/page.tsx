'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth-context';
import { StorefrontApi } from '@/lib/api';
import { formatPrice, formatDateTime, statusLabel } from '@/lib/format';
import type { Order } from '@/lib/types';

export default function OrdersPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.push('/auth/login?next=/account/orders');
      return;
    }
    StorefrontApi.orders()
      .then(setOrders)
      .catch(() => setOrders([]))
      .finally(() => setFetching(false));
  }, [user, loading, router]);

  if (loading || fetching) {
    return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading orders…</div>;
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Your orders</h1>

      {orders.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          You haven&apos;t placed any orders yet.
          <div className="mt-6">
            <Link href="/products" className="btn-brand">Shop the collection</Link>
          </div>
        </div>
      ) : (
        <div className="mt-8 space-y-4">
          {orders.map((o) => (
            <Link key={o.id} href={`/account/orders/${o.id}`} className="block rounded-2xl border border-neutral-200 bg-white p-6 transition-all hover:border-neutral-900">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="micro-label">{formatDateTime(o.createdAt)}</p>
                  <p className="mt-1 text-lg font-semibold text-neutral-900">{o.orderNumber}</p>
                  <p className="mt-1 text-sm text-neutral-500">{o.items.length} {o.items.length === 1 ? 'item' : 'items'}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-semibold text-neutral-900">{formatPrice(o.total, o.currency)}</p>
                  <span className={`mt-1 inline-block rounded-full px-3 py-1 text-xs font-medium ${o.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : o.paymentStatus === 'failed' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`}>
                    {statusLabel(o.paymentStatus)}
                  </span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
