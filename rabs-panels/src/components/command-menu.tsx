'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  ArrowRight,
  Briefcase,
  CornerDownLeft,
  FilePlus2,
  Handshake,
  History,
  Keyboard,
  LifeBuoy,
  LogOut,
  MoonStar,
  Plus,
  Search,
  Star,
  StarOff,
  User,
  UserPlus,
  type LucideIcon
} from 'lucide-react';
import { startNavProgress, useUI } from '@/lib/ui';
import { usePins } from '@/lib/pins';
import { readRecent, recordVisit } from '@/lib/recent-pages';
import { RABS_NAV_PAGES, pageMeta } from '@/lib/nav-lookup';
import { useSession } from '@/hooks/use-session';
import { clearSession } from '@/lib/auth';
import { NAV_MODULES } from '@/lib/nav-pages.generated';
import { allowedPagesFromSession, canAccessPath } from '@/lib/page-access';

type Entry = { id: string; label: string; group: string; hint?: string; icon: LucideIcon; run: () => void; keywords: string };

const QUICK_CREATE: { path: string; label: string; icon: LucideIcon; keywords: string }[] = [
  { path: '/rabs/new', label: 'New RABS enquiry', icon: Plus, keywords: 'create enquiry job measure quote rabs' },
  { path: '/crm/leads?new=true', label: 'New lead', icon: UserPlus, keywords: 'create lead prospect crm add' },
  { path: '/crm/pipeline?new=true', label: 'New deal', icon: Handshake, keywords: 'create deal opportunity pipeline crm add' },
  { path: '/crm/tickets?new=true', label: 'New support ticket', icon: LifeBuoy, keywords: 'create ticket support case crm add' }
];

function score(entry: Entry, q: string): number {
  const label = entry.label.toLowerCase();
  if (label.startsWith(q)) return 3;
  if (label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
  if (entry.keywords.includes(q)) return 1;
  return 0;
}

export function CommandMenu() {
  const router = useRouter();
  const pathname = usePathname();
  const { commandOpen, setCommandOpen, setShortcutsOpen } = useUI();
  const { session, hydrated } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const pins = usePins((s) => s.pins);
  const togglePin = usePins((s) => s.toggle);
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pathname) recordVisit(pathname);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen(!useUI.getState().commandOpen);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [setCommandOpen]);

  useEffect(() => {
    if (!commandOpen) return;
    setQuery('');
    setCursor(0);
    setRecent(readRecent());
    const t = setTimeout(() => inputRef.current?.focus(), 10);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prev;
    };
  }, [commandOpen]);

  const allowed = useMemo(() => (hydrated ? allowedPagesFromSession(session) : null), [hydrated, session]);

  const go = useMemo(
    () => (path: string) => {
      startNavProgress();
      router.push(path);
    },
    [router]
  );

  const pages = useMemo<Entry[]>(() => {
    if (!hydrated || !session) return [];
    const seen = new Set<string>();
    const out: Entry[] = [];

    for (const p of RABS_NAV_PAGES) {
      if (seen.has(p.path)) continue;
      seen.add(p.path);
      const meta = pageMeta(p.path);
      if (!meta) continue;
      out.push({
        id: p.path,
        label: meta.label,
        group: 'RABS App',
        hint: 'RABS App',
        icon: meta.icon || Briefcase,
        keywords: `${p.label} rabs flooring carpets furniture ${p.path}`.toLowerCase(),
        run: () => go(p.path)
      });
    }

    for (const m of NAV_MODULES) {
      for (const p of m.pages) {
        if (seen.has(p.path) || !canAccessPath(p.path, allowed)) continue;
        seen.add(p.path);
        const meta = pageMeta(p.path);
        if (!meta) continue;
        out.push({
          id: p.path,
          label: meta.label,
          group: m.module,
          hint: m.module,
          icon: meta.icon,
          keywords: `${p.label} ${m.module} ${p.path}`.toLowerCase(),
          run: () => go(p.path)
        });
      }
    }
    return out;
  }, [hydrated, session, allowed, go]);

  const creates = useMemo<Entry[]>(() => {
    if (!hydrated || !session) return [];
    return QUICK_CREATE.filter((c) => canAccessPath(c.path.split('?')[0], allowed)).map((c) => ({
      id: `create:${c.path}`,
      label: c.label,
      group: 'Create',
      icon: c.icon,
      keywords: c.keywords,
      run: () => go(c.path)
    }));
  }, [hydrated, session, allowed, go]);

  const currentMeta = pageMeta(pathname);
  const currentPinned = !!currentMeta && pins.includes(currentMeta.path);

  const actions = useMemo<Entry[]>(() => {
    const list: Entry[] = [];
    if (currentMeta) {
      list.push({
        id: 'act:pin',
        label: currentPinned ? `Unpin “${currentMeta.label}”` : `Pin “${currentMeta.label}” to sidebar`,
        group: 'Actions',
        icon: currentPinned ? StarOff : Star,
        keywords: 'pin favourite favorite star bookmark',
        run: () => togglePin(currentMeta.path)
      });
    }
    list.push(
      { id: 'act:rabs', label: 'Open RABS Dashboard', group: 'Actions', icon: Briefcase, keywords: 'rabs home dashboard', run: () => go('/rabs') },
      { id: 'act:profile', label: 'Open profile', group: 'Actions', icon: User, keywords: 'profile account me', run: () => go('/profile') },
      {
        id: 'act:theme',
        label: resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        group: 'Actions',
        icon: MoonStar,
        keywords: 'theme dark light appearance',
        run: () => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')
      },
      { id: 'act:keys', label: 'Keyboard shortcuts', group: 'Actions', icon: Keyboard, keywords: 'shortcuts keys hotkeys help', run: () => setShortcutsOpen(true) },
      {
        id: 'act:logout',
        label: 'Log out',
        group: 'Actions',
        icon: LogOut,
        keywords: 'logout sign out exit',
        run: () => {
          clearSession();
          router.replace('/login');
        }
      }
    );
    return list;
  }, [currentMeta, currentPinned, togglePin, go, router, resolvedTheme, setTheme, setShortcutsOpen]);

  const results = useMemo<Entry[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      const byPath = new Map(pages.map((p) => [p.id, p]));
      const pinnedEntries = pins
        .map((path) => byPath.get(path))
        .filter((e): e is Entry => !!e)
        .map((e) => ({ ...e, id: `pin:${e.id}`, group: 'Pinned', icon: Star }));
      const recentEntries = recent
        .filter((path) => path !== pathname && !pins.includes(path))
        .slice(0, 5)
        .map((path) => byPath.get(path))
        .filter((e): e is Entry => !!e)
        .map((e) => ({ ...e, id: `recent:${e.id}`, group: 'Recent', icon: History }));
      return [...pinnedEntries, ...recentEntries, ...creates, ...pages, ...actions];
    }
    return [...creates, ...pages, ...actions]
      .map((e) => ({ e, s: score(e, q) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.e)
      .slice(0, 40);
  }, [query, pages, creates, actions, recent, pins, pathname]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  if (!commandOpen) return null;

  const close = () => setCommandOpen(false);
  const choose = (e?: Entry) => {
    if (!e) return;
    close();
    e.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => Math.min(results.length - 1, c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[cursor]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };

  let lastGroup = '';

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Command menu">
      <div className="absolute inset-0 animate-fade-in bg-black/30 backdrop-blur-[3px] dark:bg-black/60" onClick={close} />
      <div className="relative w-full max-w-[600px] animate-scale-in overflow-hidden rounded-2xl border border-border bg-popover shadow-elev-3" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search size={17} className="shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, create records, run actions…"
            className="h-[52px] flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground/80"
            aria-label="Search"
            aria-activedescendant={results[cursor] ? `cmd-${cursor}` : undefined}
          />
          <kbd className="kbd">Esc</kbd>
        </div>

        <div ref={listRef} role="listbox" className="scrollbar-thin max-h-[min(60vh,440px)] overflow-y-auto p-2">
          {results.length === 0 && (
            <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-sm text-muted-foreground">
              <FilePlus2 size={20} className="text-muted-foreground/60" />
              <span>
                No matches for <span className="font-medium text-foreground">“{query}”</span>
              </span>
            </div>
          )}
          {results.map((e, i) => {
            const header = e.group !== lastGroup ? e.group : null;
            lastGroup = e.group;
            const Icon = e.icon;
            const selected = i === cursor;
            return (
              <div key={e.id}>
                {header && <div className="px-2.5 pb-1 pt-2.5 text-[11px] font-medium text-muted-foreground first:pt-1">{header}</div>}
                <button
                  id={`cmd-${i}`}
                  data-idx={i}
                  role="option"
                  aria-selected={selected}
                  type="button"
                  onMouseMove={() => cursor !== i && setCursor(i)}
                  onClick={() => choose(e)}
                  className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm transition-colors ${
                    selected ? 'bg-accent text-foreground' : 'text-foreground/85'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card ${
                      selected || e.group === 'Pinned' ? 'text-primary' : 'text-muted-foreground'
                    }`}
                  >
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{e.label}</span>
                  {(query || e.group === 'Pinned' || e.group === 'Recent') && e.hint && (
                    <span className="hidden shrink-0 truncate text-xs text-muted-foreground sm:block">{e.hint}</span>
                  )}
                  {selected && <ArrowRight size={14} className="shrink-0 text-muted-foreground" />}
                </button>
              </div>
            );
          })}
        </div>

        <div className="flex items-center gap-4 border-t border-border bg-muted/40 px-4 py-2 text-[11.5px] text-muted-foreground">
          <span className="flex items-center gap-1.5"><kbd className="kbd">↑</kbd><kbd className="kbd">↓</kbd> Navigate</span>
          <span className="flex items-center gap-1.5"><kbd className="kbd"><CornerDownLeft size={11} /></kbd> Open</span>
          <span className="ml-auto hidden sm:block">
            Press <kbd className="kbd">?</kbd> for all shortcuts
          </span>
        </div>
      </div>
    </div>
  );
}
