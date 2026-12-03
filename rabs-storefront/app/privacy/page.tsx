import { StorefrontApi } from '@/lib/api';

export const dynamic = 'force-dynamic';

export default async function PrivacyPage() {
  let settings: any = null;
  try {
    settings = await StorefrontApi.settings();
  } catch {}

  return (
    <div className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Privacy policy</h1>
      <div className="prose prose-neutral mt-8 max-w-none" dangerouslySetInnerHTML={{ __html: settings?.pages?.privacy || '<p>Your privacy matters to us. We only use your details to process orders and improve your experience. We never sell your data.</p>' }} />
    </div>
  );
}
