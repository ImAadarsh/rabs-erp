import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-24 text-center">
      <p className="micro-label">404</p>
      <h1 className="mt-3 font-serif text-5xl font-semibold text-neutral-900">Page not found</h1>
      <p className="mt-3 text-neutral-500">The page you&apos;re looking for doesn&apos;t exist or has moved.</p>
      <Link href="/" className="btn-brand mt-8 inline-flex">Back to home</Link>
    </div>
  );
}
