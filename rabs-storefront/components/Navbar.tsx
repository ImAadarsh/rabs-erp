'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Menu, X, ShoppingBag, User, PackageSearch, Search } from 'lucide-react';
import { useCart } from './cart-context';
import { useAuth } from './auth-context';

const NAV_LINKS = [
  { href: '/products', label: 'Shop' },
  { href: '/categories', label: 'Rooms' },
  { href: '/about', label: 'About' },
  { href: '/track', label: 'Track Order' }
];

export default function Navbar() {
  const pathname = usePathname();
  const { cart } = useCart();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);

  const count = cart?.count || 0;

  return (
    <header className="sticky top-0 z-50 border-b border-neutral-200/70 bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-8xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2" aria-label="RABS Carpets & Furniture — home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/rabs-logo-compact.png" alt="RABS Carpets & Furniture" className="h-9 w-auto rounded-md" />
        </Link>

        <nav className="hidden items-center gap-8 md:flex">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`text-sm font-medium transition-colors ${
                pathname.startsWith(l.href) ? 'text-neutral-900' : 'text-neutral-500 hover:text-neutral-900'
              }`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-1 sm:gap-2">
          <Link href="/products" className="rounded-full p-2 text-neutral-600 transition-colors hover:bg-neutral-200/60" aria-label="Search">
            <Search size={20} />
          </Link>
          <Link
            href={user ? '/account/orders' : '/auth/login'}
            className="rounded-full p-2 text-neutral-600 transition-colors hover:bg-neutral-200/60"
            aria-label="Account"
          >
            <User size={20} />
          </Link>
          <Link href="/cart" className="relative rounded-full p-2 text-neutral-600 transition-colors hover:bg-neutral-200/60" aria-label="Cart">
            <ShoppingBag size={20} />
            {count > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#a31f24] px-1 text-[10px] font-semibold text-white">
                {count}
              </span>
            )}
          </Link>
          <button
            onClick={() => setOpen(!open)}
            className="rounded-full p-2 text-neutral-600 transition-colors hover:bg-neutral-200/60 md:hidden"
            aria-label="Menu"
          >
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-neutral-200 bg-canvas md:hidden">
          <nav className="mx-auto flex max-w-8xl flex-col px-4 py-4">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                onClick={() => setOpen(false)}
                className="border-b border-neutral-100 py-3 text-base font-medium text-neutral-800 last:border-0"
              >
                {l.label}
              </Link>
            ))}
            <div className="flex items-center gap-3 py-3 text-base font-medium text-neutral-800">
              <PackageSearch size={18} />
              <Link href="/track" onClick={() => setOpen(false)}>Track an order</Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
