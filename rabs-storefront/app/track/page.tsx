'use client';

import { useState } from 'react';
import { PackageSearch } from 'lucide-react';
import { StorefrontApi } from '@/lib/api';
import { formatDateTime, statusLabel } from '@/lib/format';

export default function TrackPage() {
  const [orderNumber, setOrderNumber] = useState('');
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function track(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setBusy(true);
    try {
      setResult(await StorefrontApi.track(orderNumber.trim()));
    } catch (err: any) {
      setError(err?.message || 'Order not found');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <div className="text-center">
        <PackageSearch size={48} className="mx-auto text-neutral-300" />
        <h1 className="mt-6 font-serif text-4xl font-semibold text-neutral-900">Track your order</h1>
        <p className="mt-2 text-neutral-500">Enter your order number (e.g. SF-20260101-12345).</p>
      </div>

      <form onSubmit={track} className="mt-8 flex gap-2">
        <input className="input" value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} placeholder="Order number" required />
        <button type="submit" disabled={busy} className="btn-brand shrink-0">{busy ? '…' : 'Track'}</button>
      </form>

      {error && <p className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}

      {result && (
        <div className="mt-6 rounded-2xl border border-neutral-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="micro-label">{formatDateTime(result.createdAt)}</p>
              <p className="mt-1 text-lg font-semibold text-neutral-900">{result.orderNumber}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-sm font-medium ${result.paymentStatus === 'paid' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
              {statusLabel(result.paymentStatus)}
            </span>
          </div>
          <div className="mt-4 space-y-2 border-t border-neutral-100 pt-4">
            {result.items?.map((i: any, idx: number) => (
              <div key={idx} className="flex justify-between text-sm text-neutral-600">
                <span>{i.name}{i.variantName ? ` — ${i.variantName}` : ''}</span>
                <span>× {i.quantity}</span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-neutral-500">Status: <span className="font-medium text-neutral-900">{statusLabel(result.status)}</span></p>
        </div>
      )}
    </div>
  );
}
