'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Home, Briefcase, Plus, CalendarDays, HardHat, Search, Menu, Loader2 } from 'lucide-react';
import clsx from 'clsx';
import { useSession } from '@/hooks/use-session';
import { useUI } from '@/lib/ui';
import { Sidebar } from '@/components/sidebar';
import { rabs, errMsg, unitOf, type AreaUnit, type RabsMeta } from '@/lib/rabs-api';
import { StatusBadge } from './ui';

type MetaCtx = { meta: RabsMeta | null; can: (cap: string) => boolean; reload: () => Promise<void> };
const Ctx = createContext<MetaCtx>({ meta: null, can: () => false, reload: async () => {} });
export const useRabs = () => useContext(Ctx);

/** Area unit to display: the job's own unit if it has one, else the organisation default (m² unless changed in Admin). */
export function useAreaUnit(jobUnit?: string | null): AreaUnit {
  const { meta } = useRabs();
  return unitOf(jobUnit, meta?.settings?.defaultAreaUnit);
}

type BottomNavItem = { href: string; label: string; icon: typeof Home; cap?: string; match?: (p: string) => boolean };

const BOTTOM_NAV: BottomNavItem[] = [
  { href: '/rabs', label: 'Home', icon: Home, match: (p) => p === '/rabs' },
  { href: '/rabs/jobs', label: 'Jobs', icon: Briefcase, match: (p) => p.startsWith('/rabs/jobs') },
  { href: '/rabs/new', label: 'New', icon: Plus, cap: 'customers' },
  { href: '/rabs/diary', label: 'Diary', icon: CalendarDays, cap: 'appointments' },
  { href: '/rabs/work', label: 'My work', icon: HardHat, cap: 'fieldwork' },
];

export function RabsShell({ children }: { children: ReactNode }) {
  const { session, hydrated } = useSession();
  const router = useRouter();
  const pathname = usePathname() || '/rabs';
  const [meta, setMeta] = useState<RabsMeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMeta(await rabs.get<RabsMeta>('/meta'));
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!session) {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      return;
    }
    load();
  }, [hydrated, session, router, pathname, load]);

  const can = useCallback((cap: string) => !!meta?.me.permissions.includes(cap), [meta]);
  const printView = pathname.endsWith('/print');

  if (!hydrated || !session) return null;
  if (printView) return <Ctx.Provider value={{ meta, can, reload: load }}>{children}</Ctx.Provider>;

  const items = BOTTOM_NAV.filter((n) => !n.cap || can(n.cap));
  const fieldOnly = !!meta && !can('customers') && can('fieldwork');
  const bottom = fieldOnly
    ? items.filter((n) => ['/rabs', '/rabs/work', '/rabs/jobs'].includes(n.href))
    : items.slice(0, 5);
  const isActive = (n: BottomNavItem) => (n.match ? n.match(pathname) : pathname.startsWith(n.href));

  return (
    <Ctx.Provider value={{ meta, can, reload: load }}>
      <div className="min-h-screen bg-muted/40 dark:bg-background">
        <Sidebar rabsCaps={meta?.me.permissions ?? null} />

        <div className="w-full min-w-0 max-w-full overflow-x-clip lg:pl-[280px]">
          <TopBar fieldOnly={fieldOnly} />
          <main className="w-full min-w-0 max-w-6xl mx-auto px-3 md:px-6 py-4 md:py-6 pb-28 lg:pb-10">
            {error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 text-red-700 p-4 text-sm">
                {error}{' '}
                <button className="underline font-semibold" onClick={load}>
                  Try again
                </button>
              </div>
            ) : !meta ? (
              <div className="flex items-center justify-center py-24 text-muted-foreground gap-2">
                <Loader2 className="h-5 w-5 animate-spin" /> Loading…
              </div>
            ) : (
              children
            )}
          </main>
        </div>

        {/* Mobile bottom quick bar */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-border pb-[env(safe-area-inset-bottom)]">
          <div className="grid" style={{ gridTemplateColumns: `repeat(${bottom.length || 1}, minmax(0, 1fr))` }}>
            {bottom.map((n) => {
              const active = isActive(n);
              const isNew = n.href === '/rabs/new';
              return (
                <Link key={n.href} href={n.href} className="flex min-w-0 flex-col items-center justify-center h-16 gap-0.5 px-0.5">
                  {isNew ? (
                    <span className="h-11 w-11 -mt-5 rounded-full bg-[#A31F24] text-white ring-2 ring-[#D4AF37]/80 flex items-center justify-center shadow-lg shadow-brand/40">
                      <Plus size={24} />
                    </span>
                  ) : (
                    <n.icon size={22} className={active ? 'text-[#A31F24]' : 'text-muted-foreground'} />
                  )}
                  <span className={clsx('max-w-full truncate text-[11px] font-medium', active ? 'text-[#A31F24]' : 'text-muted-foreground')}>
                    {n.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </nav>
      </div>
    </Ctx.Provider>
  );
}

function TopBar({ fieldOnly }: { fieldOnly: boolean }) {
  const router = useRouter();
  const { toggleSidebar } = useUI();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<{ jobs: any[]; customersWithoutJobs: any[] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setRes(null);
      return;
    }
    timer.current = setTimeout(async () => {
      setLoading(true);
      try {
        setRes(await rabs.get('/search', { q: q.trim() }));
      } catch {
        setRes(null);
      } finally {
        setLoading(false);
      }
    }, 250);
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setQ('');
    router.push(href);
  };

  return (
    <header className="sticky top-0 z-20 max-w-full bg-card/90 backdrop-blur border-b border-border">
      <div className="mx-auto flex h-16 w-full min-w-0 max-w-6xl items-center gap-2.5 px-3 md:gap-3 md:px-6">
        <button
          type="button"
          onClick={() => toggleSidebar(true)}
          className="lg:hidden h-10 w-10 rounded-xl border border-border flex items-center justify-center text-foreground hover:bg-muted shrink-0"
          aria-label="Open menu"
        >
          <Menu size={19} />
        </button>

        <Link href="/rabs" className="lg:hidden shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/rabs-circle.png" alt="RABS" className="h-9 w-9 rounded-full ring-1 ring-[#D4AF37]" />
        </Link>

        <div className="relative min-w-0 flex-1">
          <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && res?.jobs?.[0]) go(`/rabs/jobs/${res.jobs[0].id}`);
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder={fieldOnly ? 'Search my jobs' : 'Search customer, phone, postcode, job #…'}
            className="w-full min-w-0 h-11 rounded-xl border border-border bg-background pl-10 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
            aria-label="Search"
          />
          {open && q.trim().length >= 2 && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
              <div className="absolute z-40 mt-2 w-full max-h-[70vh] overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl">
                {loading && !res && <div className="p-4 text-sm text-muted-foreground">Searching…</div>}
                {res && res.jobs.length === 0 && res.customersWithoutJobs.length === 0 && (
                  <div className="p-4 text-sm text-muted-foreground">No matches for “{q}”.</div>
                )}
                {res?.jobs.map((j) => (
                  <button
                    key={j.id}
                    onClick={() => go(`/rabs/jobs/${j.id}`)}
                    className="w-full text-left px-4 py-3 hover:bg-muted border-b border-border/60 last:border-0"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="font-semibold truncate min-w-0">
                        {j.customerName} <span className="text-muted-foreground font-normal">· {j.jobNumber}</span>
                      </div>
                      <StatusBadge size="sm" label={j.statusLabel} color={j.statusColor} textColor={j.statusTextColor} />
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {[j.customerPhone, j.address, j.quoteNumber, j.invoiceNumber].filter(Boolean).join(' · ')}
                    </div>
                  </button>
                ))}
                {res?.customersWithoutJobs.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => go(`/rabs/new?customer=${c.id}`)}
                    className="w-full text-left px-4 py-3 text-sm border-t border-border/60 hover:bg-muted"
                  >
                    {c.name} · <span className="text-muted-foreground">{c.phone || c.address}</span>
                    <span className="block text-xs text-brand font-semibold">No job yet — start a new enquiry</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
