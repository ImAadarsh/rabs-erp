'use client';

import Link from 'next/link';
import { Minus, Plus, Trash2, ShoppingBag } from 'lucide-react';
import { useCart } from '@/components/cart-context';
import { formatPrice } from '@/lib/format';

export default function CartPage() {
  const { cart, loading, updateQuantity, removeItem } = useCart();

  if (loading) {
    return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading cart…</div>;
  }

  if (!cart || cart.items.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-24 text-center">
        <ShoppingBag size={48} className="mx-auto text-neutral-300" />
        <h1 className="mt-6 font-serif text-3xl font-semibold text-neutral-900">Your cart is empty</h1>
        <p className="mt-2 text-neutral-500">Browse the collection and add something beautiful to your home.</p>
        <Link href="/products" className="btn-brand mt-8 inline-flex">Shop the collection</Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Your cart</h1>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {cart.items.map((line) => (
            <div key={line.id} className="flex gap-4 rounded-2xl border border-neutral-200 bg-white p-4">
              <Link href={`/products/${line.catalogItemId}`} className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-neutral-100">
                {line.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={line.image} alt={line.name} className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center text-neutral-300">—</div>
                )}
              </Link>
              <div className="flex flex-1 flex-col justify-between">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <Link href={`/products/${line.catalogItemId}`} className="font-medium text-neutral-900 hover:text-[#a31f24]">
                      {line.name}
                    </Link>
                    {line.variantName && <p className="mt-0.5 text-sm text-neutral-500">{line.variantName}</p>}
                    <p className="mt-0.5 text-sm text-neutral-500">{formatPrice(line.unitPrice)} each</p>
                    {!line.inStock && <p className="mt-1 text-xs font-medium text-red-600">Out of stock</p>}
                  </div>
                  <button onClick={() => removeItem(line.id)} className="p-1 text-neutral-400 hover:text-red-600" aria-label="Remove">
                    <Trash2 size={18} />
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <div className="flex items-center rounded-full border border-neutral-300">
                    <button onClick={() => updateQuantity(line.id, line.quantity - 1)} className="p-2 text-neutral-600" aria-label="Decrease"><Minus size={14} /></button>
                    <span className="w-8 text-center text-sm font-semibold">{line.quantity}</span>
                    <button onClick={() => updateQuantity(line.id, line.quantity + 1)} className="p-2 text-neutral-600" aria-label="Increase"><Plus size={14} /></button>
                  </div>
                  <span className="text-sm font-semibold text-neutral-900">{formatPrice(line.lineTotal)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="h-fit rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="font-serif text-xl font-semibold text-neutral-900">Summary</h2>
          <div className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between text-neutral-600"><span>Subtotal</span><span>{formatPrice(cart.subtotal)}</span></div>
            <div className="flex justify-between text-neutral-600"><span>Delivery</span><span>Calculated at checkout</span></div>
          </div>
          <div className="mt-4 flex justify-between border-t border-neutral-100 pt-4 text-base font-semibold text-neutral-900">
            <span>Total</span><span>{formatPrice(cart.subtotal)}</span>
          </div>
          <Link href="/checkout" className="btn-brand mt-6 w-full">Proceed to checkout</Link>
          <Link href="/products" className="mt-3 block text-center text-sm text-neutral-500 underline-offset-4 hover:underline">Continue shopping</Link>
        </div>
      </div>
    </div>
  );
}
