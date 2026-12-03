import Link from 'next/link';
import { StorefrontApi } from '@/lib/api';

export default async function Footer() {
  let settings: any = null;
  try {
    settings = await StorefrontApi.settings();
  } catch {
    settings = null;
  }
  const store = settings?.store || { name: 'RABS Carpets & Furniture', address: '', phone: '', email: '' };
  const social = settings?.social || {};

  return (
    <footer className="mt-24 border-t border-neutral-200 bg-white">
      <div className="mx-auto grid max-w-8xl grid-cols-1 gap-10 px-4 py-14 sm:px-6 md:grid-cols-4 lg:px-8">
        <div className="md:col-span-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/rabs-logo.png" alt="RABS Carpets & Furniture" className="h-14 w-auto rounded-lg" />
          <p className="mt-3 max-w-sm text-sm text-neutral-500">
            {store.tagline || 'Beautiful floors and furniture for every room.'}
          </p>
          {store.address && <p className="mt-4 text-sm text-neutral-500">{store.address}</p>}
          {store.phone && <p className="mt-1 text-sm text-neutral-500">{store.phone}</p>}
          {store.email && <p className="mt-1 text-sm text-neutral-500">{store.email}</p>}
        </div>

        <div>
          <h4 className="micro-label mb-4">Shop</h4>
          <ul className="space-y-2 text-sm text-neutral-600">
            <li><Link className="hover:text-neutral-900" href="/products">All products</Link></li>
            <li><Link className="hover:text-neutral-900" href="/categories">Browse by room</Link></li>
            <li><Link className="hover:text-neutral-900" href="/track">Track an order</Link></li>
            <li><Link className="hover:text-neutral-900" href="/cart">Your cart</Link></li>
          </ul>
        </div>

        <div>
          <h4 className="micro-label mb-4">Company</h4>
          <ul className="space-y-2 text-sm text-neutral-600">
            <li><Link className="hover:text-neutral-900" href="/about">About us</Link></li>
            <li><Link className="hover:text-neutral-900" href="/privacy">Privacy policy</Link></li>
            <li><Link className="hover:text-neutral-900" href="/terms">Terms &amp; conditions</Link></li>
            <li><Link className="hover:text-neutral-900" href="/returns">Returns &amp; exchanges</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-neutral-100">
        <div className="mx-auto flex max-w-8xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-neutral-400 sm:flex-row sm:px-6 lg:px-8">
          <span>© {new Date().getFullYear()} {store.name}. All rights reserved.</span>
          <span>Pay securely with card, bank transfer or cash on delivery.</span>
        </div>
      </div>
    </footer>
  );
}
