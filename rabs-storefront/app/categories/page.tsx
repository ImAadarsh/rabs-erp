import Link from 'next/link';
import { StorefrontApi } from '@/lib/api';
import { Sofa, BedDouble, Armchair, Table, Lamp, Ruler, UtensilsCrossed, Boxes } from 'lucide-react';

export const dynamic = 'force-dynamic';

const ICONS: Record<string, any> = {
  Sofa, Bed: BedDouble, Beds: BedDouble, Bedroom: BedDouble, Lounge: Sofa, 'Living Room': Sofa,
  Dining: UtensilsCrossed, Table, Storage: Boxes, Kitchen: UtensilsCrossed, Lighting: Lamp,
  Chairs: Armchair, Seating: Armchair, Flooring: Ruler, Carpet: Ruler
};

function iconFor(name: string) {
  const n = name || '';
  for (const [k, Icon] of Object.entries(ICONS)) {
    if (n.toLowerCase().includes(k.toLowerCase())) return Icon;
  }
  return Sofa;
}

export default async function CategoriesPage() {
  let categories: any[] = [];
  try {
    categories = await StorefrontApi.categories();
  } catch {}

  return (
    <div className="mx-auto max-w-8xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="mb-12">
        <p className="micro-label">Browse</p>
        <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight text-neutral-900 sm:text-5xl">Shop by room</h1>
      </div>

      {categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 p-12 text-center text-neutral-500">
          No categories are live yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((c) => {
            const Icon = iconFor(c.subCategory || c.category);
            return (
              <Link
                key={`${c.category}-${c.subCategory}`}
                href={`/products?category=${encodeURIComponent(c.category || '')}&subCategory=${encodeURIComponent(c.subCategory || '')}`}
                className="group flex items-center justify-between rounded-2xl border border-neutral-200 bg-white p-8 transition-all hover:border-neutral-900 hover:shadow-sm"
              >
                <div>
                  <p className="micro-label">{c.category}</p>
                  <h3 className="mt-2 font-serif text-2xl font-semibold text-neutral-900">{c.subCategory || c.category}</h3>
                  <p className="mt-2 text-sm text-neutral-500">{c.count} {c.count === 1 ? 'piece' : 'pieces'}</p>
                </div>
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-neutral-100 text-neutral-600 transition-colors group-hover:bg-[#a31f24] group-hover:text-white">
                  <Icon size={24} />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
