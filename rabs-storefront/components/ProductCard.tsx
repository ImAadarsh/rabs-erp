'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Plus, Check } from 'lucide-react';
import { useCart } from './cart-context';
import { formatPrice } from '@/lib/format';
import type { Product } from '@/lib/types';

export default function ProductCard({ product }: { product: Product }) {
  const { addItem } = useCart();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);

  const price = product.hasVariants ? product.fromPrice : product.price;
  const hasCompareAt = product.compareAtPrice && product.compareAtPrice > (product.hasVariants ? product.fromPrice : product.price);

  async function quickAdd() {
    setAdding(true);
    try {
      await addItem(product.id, null, 1, null);
      setAdded(true);
      setTimeout(() => setAdded(false), 1600);
    } catch (e: any) {
      alert(e?.message || 'Could not add to cart');
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="group relative">
      <Link href={`/products/${product.id}`} className="block">
        <div className="hover-zoom relative aspect-[3/4] overflow-hidden rounded-2xl bg-neutral-100">
          {product.primaryImage ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={product.primaryImage} alt={product.name} className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-neutral-300">No image</div>
          )}
          {product.compareAtPrice && product.compareAtPrice > product.price && (
            <span className="absolute left-3 top-3 rounded-full bg-[#a31f24] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-white">
              Sale
            </span>
          )}
        </div>
        <div className="mt-4 flex items-start justify-between gap-3">
          <div>
            <p className="micro-label">{product.category || product.subCategory || 'Furniture'}</p>
            <h3 className="mt-1 text-sm font-medium text-neutral-900 transition-colors group-hover:text-[#a31f24]">
              {product.name}
            </h3>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="text-sm font-semibold text-neutral-900">
                {product.hasVariants && <span className="mr-0.5 text-xs font-normal text-neutral-500">from </span>}
                {formatPrice(price, product.currency)}
              </span>
              {hasCompareAt && (
                <span className="text-xs text-neutral-400 line-through">{formatPrice(product.compareAtPrice!, product.currency)}</span>
              )}
            </div>
          </div>
        </div>
      </Link>

      <button
        onClick={quickAdd}
        disabled={adding || !product.inStock}
        aria-label={product.hasVariants ? 'View options' : 'Add to cart'}
        className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-neutral-900 shadow-sm transition-all hover:bg-neutral-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {added ? <Check size={16} className="text-green-600" /> : <Plus size={16} />}
      </button>
    </div>
  );
}
