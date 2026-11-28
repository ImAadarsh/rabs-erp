'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getSession } from '@/lib/auth';

export default function NotFound() {
  const router = useRouter();

  useEffect(() => {
    const s = getSession();
    router.replace(s?.accessToken ? '/rabs' : '/login');
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="max-w-sm w-full rounded-2xl border border-border bg-card p-6 text-center shadow-sm space-y-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/rabs-circle.png" alt="RABS" className="h-14 w-14 rounded-full mx-auto ring-2 ring-[#D4AF37]" />
        <h1 className="text-lg font-bold">Redirecting to RABS Dashboard…</h1>
        <p className="text-sm text-muted-foreground">That page is unavailable or has been removed from this panel.</p>
        <Link href="/rabs" className="btn btn-primary inline-flex w-full justify-center">
          Go to RABS Dashboard
        </Link>
      </div>
    </div>
  );
}
