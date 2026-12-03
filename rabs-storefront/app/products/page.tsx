import { Suspense } from 'react';
import ProductsClient from '@/components/ProductsClient';

export const metadata = { title: 'Shop — RABS Carpets & Furniture' };

export default function ProductsPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-8xl px-6 py-20 text-neutral-500">Loading…</div>}>
      <ProductsClient />
    </Suspense>
  );
}
