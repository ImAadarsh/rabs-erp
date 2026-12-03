import { StorefrontApi } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function AboutPage() {
  let settings: any = null;
  try {
    settings = await StorefrontApi.settings();
  } catch {}
  const store = settings?.store || {};

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <p className="micro-label">About us</p>
      <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight text-neutral-900 sm:text-5xl">{store.name || 'RABS Carpets & Furniture'}</h1>
      {settings?.pages?.about ? (
        <div className="prose prose-neutral mt-8 max-w-none" dangerouslySetInnerHTML={{ __html: settings.pages.about }} />
      ) : (
        <div className="mt-8 space-y-4 text-neutral-600">
          <p>We are a family-run carpets and furniture business. From a single room to a whole home, our team measures, supplies and fits flooring and furniture — all under one roof.</p>
          <p>{store.address}</p>
          <p>{store.phone}</p>
          <p>{store.email}</p>
        </div>
      )}
    </div>
  );
}
