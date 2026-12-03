import { StorefrontApi } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function ReturnsPage() {
  let settings: any = null;
  try {
    settings = await StorefrontApi.settings();
  } catch {}

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Returns &amp; exchanges</h1>
      <div className="prose prose-neutral mt-8 max-w-none" dangerouslySetInnerHTML={{ __html: settings?.pages?.returns || '<p>If something is not right, contact us within 14 days of delivery and we will put it right — exchange, refund or repair.</p>' }} />
    </div>
  );
}
