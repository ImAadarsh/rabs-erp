import Link from 'next/link';

export default function Hero({ settings }: { settings: any }) {
  const hero = settings?.hero || {};
  const store = settings?.store || {};
  return (
    <section className="relative overflow-hidden">
      <div className="mx-auto grid max-w-8xl grid-cols-1 items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24 lg:px-8">
        <div className="animate-fade-in">
          <p className="micro-label">{store.name || 'RABS Carpets & Furniture'}</p>
          <h1 className="mt-4 font-serif text-5xl font-semibold leading-[1.05] tracking-tight text-neutral-900 sm:text-6xl lg:text-7xl">
            {hero.title || 'Furniture & floors, made for living'}
          </h1>
          <p className="mt-6 max-w-lg text-lg text-neutral-600">
            {hero.subtitle || 'Curated sofas, tables, carpets and flooring — delivered and fitted by our own team.'}
          </p>
          <div className="mt-8 flex flex-wrap gap-4">
            <Link href="/products" className="btn-brand">{hero.ctaLabel || 'Shop the collection'}</Link>
            <Link href="/categories" className="btn-outline">Browse by room</Link>
          </div>
        </div>

        <div className="relative hidden lg:block">
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl bg-neutral-200">
            {hero.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={hero.imageUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-neutral-200 to-neutral-300 font-serif text-6xl text-neutral-400">
                RABS
              </div>
            )}
          </div>
          <div className="absolute -bottom-6 -left-6 rounded-2xl border border-neutral-200 bg-white p-6 card-shadow">
            <p className="micro-label">Delivered &amp; fitted</p>
            <p className="mt-1 font-serif text-2xl font-semibold text-neutral-900">By our own team</p>
          </div>
        </div>
      </div>
    </section>
  );
}
