import { StorefrontApi } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function TermsPage() {
  let settings: any = null;
  try {
    settings = await StorefrontApi.settings();
  } catch {}

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Terms &amp; conditions</h1>
      <div className="prose prose-neutral mt-8 max-w-none" dangerouslySetInnerHTML={{ __html: settings?.pages?.terms || '<p>By placing an order you agree to our terms of sale. Prices include VAT unless stated otherwise.</p>' }} />
    </div>
  );
}
