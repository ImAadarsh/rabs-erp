import Link from 'next/link';
import { StorefrontApi } from '@/lib/api';
import Hero from '@/components/Hero';
import SectionHeading from '@/components/SectionHeading';
import ProductCard from '@/components/ProductCard';
import { Truck, Ruler, ShieldCheck, Wrench } from 'lucide-react';

export const dynamic = 'force-dynamic';

const VALUE_PROPS = [
  { icon: Truck, title: 'Free delivery over £500', text: 'Our own two-man team delivers and places your furniture.' },
  { icon: Ruler, title: 'Free measure & estimate', text: 'Book a free home measurement for carpets and flooring.' },
  { icon: Wrench, title: 'Professional fitting', text: 'Fitted by our experienced team, guaranteed.' },
  { icon: ShieldCheck, title: 'Quality guaranteed', text: 'Every piece is checked before it leaves our showroom.' }
];

export default async function HomePage() {
  let settings: any = null;
  let categories: any[] = [];
  let featured: any = { items: [] };

  try {
    settings = await StorefrontApi.settings();
  } catch {}
  try {
    categories = await StorefrontApi.categories();
  } catch {}
  try {
    featured = await StorefrontApi.products({ sort: 'featured', limit: 8 });
  } catch {}

  return (
    <>
      <Hero settings={settings} />

      {/* Value props */}
      <section className="border-y border-neutral-200 bg-white">
        <div className="mx-auto grid max-w-8xl grid-cols-1 gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
          {VALUE_PROPS.map((v) => (
            <div key={v.title} className="flex gap-4">
              <v.icon className="mt-0.5 h-6 w-6 shrink-0 text-[#a31f24]" />
              <div>
                <h3 className="text-sm font-semibold text-neutral-900">{v.title}</h3>
                <p className="mt-1 text-sm text-neutral-500">{v.text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Categories / rooms */}
      {categories.length > 0 && (
        <section className="mx-auto max-w-8xl px-4 py-16 sm:px-6 lg:px-8">
          <SectionHeading eyebrow="Browse" title="Shop by room" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {categories.slice(0, 8).map((c) => (
              <Link
                key={`${c.category}-${c.subCategory}`}
                href={`/products?category=${encodeURIComponent(c.category || '')}&subCategory=${encodeURIComponent(c.subCategory || '')}`}
                className="group flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-6 transition-all hover:border-neutral-900 hover:shadow-sm"
              >
                <div>
                  <p className="micro-label">{c.category}</p>
                  <h3 className="mt-2 font-serif text-xl font-semibold text-neutral-900">{c.subCategory || c.category}</h3>
                </div>
                <p className="mt-6 text-xs text-neutral-400">{c.count} {c.count === 1 ? 'piece' : 'pieces'}</p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Featured products */}
      <section className="mx-auto max-w-8xl px-4 pb-16 sm:px-6 lg:px-8">
        <SectionHeading eyebrow="The collection" title="Featured pieces" actionHref="/products" actionLabel="View all" />
        {featured.items.length > 0 ? (
          <div className="grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">
            {featured.items.map((p: any) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
            No products are live yet. Add products in the RABS admin (Catalog) and mark them &quot;Storefront visible&quot;.
          </div>
        )}
      </section>
    </>
  );
}
