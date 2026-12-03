import { notFound } from 'next/navigation';
import { StorefrontApi } from '@/lib/api';
import ProductDetailClient from '@/components/ProductDetailClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const p = await StorefrontApi.product(id);
    return { title: `${p.name} — RABS Carpets & Furniture`, description: p.description || undefined };
  } catch {
    return { title: 'Product — RABS Carpets & Furniture' };
  }
}

export default async function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let product;
  try {
    product = await StorefrontApi.product(id);
  } catch {
    notFound();
  }
  return <ProductDetailClient product={product} />;
}
