'use client';

import { Menu, Search, Sun, MoonStar, ChevronRight, ChevronsUpDown, Check, Star } from 'lucide-react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useUI } from '@/lib/ui';
import { useSession } from '@/hooks/use-session';
import { allowedPagesFromSession, canAccessPath, navPageForPath } from '@/lib/page-access';
import { NAV_MODULES, type NavPage } from '@/lib/nav-pages.generated';
import { ICON_BY_MODULE, RABS_NAV_PAGES, pageMeta } from '@/lib/nav-lookup';
import { usePins } from '@/lib/pins';
import { Avatar, useIsMac } from '@/components/shell-parts';
import { togglePinWithToast } from '@/components/shell-utilities';

export type HeaderAction = {
  label: string;
  onClick: () => void;
  icon?: React.ReactNode;
  /** primary = brand CTA (default); secondary = outline muted */
  variant?: 'primary' | 'secondary';
};

/** Module crumb (label + landing page) for the current URL, from the navigation catalogue. */
function useModuleCrumb(pathname: string | null) {
  return useMemo(() => {
    if (!pathname) return null;
    if (pathname.startsWith('/rabs')) {
      const rabsPage = RABS_NAV_PAGES.find((p) => pathname === p.path || pathname.startsWith(`${p.path}/`)) ?? RABS_NAV_PAGES[0];
      return { label: 'RABS App', href: '/rabs', pages: RABS_NAV_PAGES as unknown as NavPage[], activePath: rabsPage.path };
    }
    const page = navPageForPath(pathname);
    if (!page) return null;
    const mod = NAV_MODULES.find((m) => m.pages.some((p) => p.key === page.key));
    if (!mod) return null;
    const landing = mod.pages.find((p) => /\/dashboard$/.test(p.path)) ?? mod.pages[0];
    return { label: mod.module, href: landing?.path, pages: mod.pages, activePath: page.path };
  }, [pathname]);
}

/** Module breadcrumb that doubles as a quick switcher between the module's pages. */
function ModuleSwitcher({ label, pages, activePath }: { label: string; pages: readonly NavPage[]; activePath: string }) {
  const { session, hydrated } = useSession();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const Icon = ICON_BY_MODULE[label];

  const visible = useMemo(() => {
    const allowed = hydrated ? allowedPagesFromSession(session) : null;
    const seen = new Set<string>();
    return pages.filter((p) => {
      if (seen.has(p.path) || !canAccessPath(p.path, allowed)) return false;
      seen.add(p.path);
      return true;
    });
  }, [pages, session, hydrated]);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative hidden sm:block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`Switch page in ${label}`}
        className={`-ml-1.5 inline-flex h-8 max-w-[220px] items-center gap-1.5 rounded-lg px-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${
          open ? 'bg-accent text-foreground' : ''
        }`}
      >
        {Icon && <Icon size={14} className="shrink-0" />}
        <span className="truncate">{label}</span>
        <ChevronsUpDown size={12} className="shrink-0 opacity-60" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 top-[calc(100%+6px)] z-50 w-64 animate-scale-in overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-elev-3"
        >
          <div className="px-2.5 pb-1.5 pt-2 text-[11px] font-medium text-muted-foreground">{label}</div>
          <div className="scrollbar-thin max-h-[min(60vh,380px)] overflow-y-auto">
            {visible.map((p) => {
              const active = p.path === activePath;
              return (
                <Link
                  key={p.path}
                  href={p.path}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition-colors ${
                    active ? 'bg-accent font-medium text-foreground' : 'text-foreground/80 hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                  {active && <Check size={14} className="shrink-0 text-primary" />}
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export function PinButton({ path }: { path: string }) {
  const pinned = usePins((s) => s.pins.includes(path));
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const on = mounted && pinned;
  return (
    <button
      type="button"
      onClick={() => togglePinWithToast(path)}
      aria-pressed={on}
      aria-label={on ? 'Unpin page' : 'Pin page to sidebar'}
      title={on ? 'Unpin page (S)' : 'Pin to sidebar (S)'}
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent ${
        on ? 'text-primary' : 'text-muted-foreground/70 hover:text-foreground'
      }`}
    >
      <Star size={15} className={on ? 'fill-current' : ''} />
    </button>
  );
}

export function Header({ title, actions }: { title: string; actions?: HeaderAction[] }) {
  const { resolvedTheme, setTheme } = useTheme();
  const { toggleSidebar, setCommandOpen } = useUI();
  const { session } = useSession();
  const pathname = usePathname();
  const mac = useIsMac();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const moduleCrumb = useModuleCrumb(pathname);
  const parts = title.split(' · ').map((s) => s.trim()).filter(Boolean);
  const current = parts[parts.length - 1] || title;
  const leading = parts.length > 1 ? parts.slice(0, -1).join(' · ') : null;
  const parentLabel = moduleCrumb?.label ?? leading;
  const showParent = parentLabel && parentLabel !== current;
  const pinPath = pageMeta(pathname)?.path ?? null;

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border/80 bg-background/80 px-4 backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 md:px-6 lg:rounded-t-[14px]">
      <div className="flex min-w-0 items-center gap-2">
        <button
          className="-ml-1.5 inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:hidden"
          onClick={() => toggleSidebar(true)}
          aria-label="Open menu"
        >
          <Menu size={19} />
        </button>
        <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
          {showParent && (
            <>
              {moduleCrumb ? (
                <ModuleSwitcher label={moduleCrumb.label} pages={moduleCrumb.pages} activePath={moduleCrumb.activePath} />
              ) : (
                <span className="hidden truncate text-muted-foreground sm:block">{parentLabel}</span>
              )}
              <ChevronRight size={14} className="hidden shrink-0 text-muted-foreground/60 sm:block" />
            </>
          )}
          <h1 className="truncate font-sans text-[15px] font-semibold tracking-tight text-foreground">{current}</h1>
        </nav>
        {pinPath && <PinButton path={pinPath} />}
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {actions && actions.length > 0 && (
          <div className="mr-1 flex flex-wrap items-center justify-end gap-2">
            {actions.map((action, i) => {
              const isPrimary = action.variant !== 'secondary';
              return (
                <button
                  key={i}
                  type="button"
                  onClick={action.onClick}
                  className={isPrimary ? 'btn btn-primary h-8 px-3' : 'btn btn-outline h-8 px-3'}
                >
                  {action.icon}
                  <span className="whitespace-nowrap">{action.label}</span>
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="hidden h-8 items-center gap-2 rounded-lg border border-border bg-card pl-2.5 pr-1.5 text-[13px] text-muted-foreground shadow-xs transition hover:text-foreground md:inline-flex lg:hidden"
          aria-label="Search"
        >
          <Search size={14} />
          <span>Search</span>
          <kbd className="kbd">{mac ? '⌘K' : 'Ctrl K'}</kbd>
        </button>
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:hidden"
          aria-label="Search"
        >
          <Search size={17} />
        </button>
        <button
          type="button"
          onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="Toggle theme"
          title="Toggle theme"
        >
          {mounted && resolvedTheme === 'dark' ? <Sun size={16} /> : <MoonStar size={16} />}
        </button>
        <Link href="/profile" className="ml-0.5 lg:hidden" aria-label="Profile">
          <Avatar user={session?.user} size={28} />
        </Link>
      </div>
    </header>
  );
}
