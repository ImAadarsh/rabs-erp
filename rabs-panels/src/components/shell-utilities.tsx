'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowUp, Keyboard, X } from 'lucide-react';
import { onNavStart, startNavProgress, useUI } from '@/lib/ui';
import { usePins } from '@/lib/pins';
import { pageMeta } from '@/lib/nav-lookup';
import { useIsMac } from '@/components/shell-parts';

/* ------------------------------------------------------------------ */
/* Pins: load from storage after mount and stay in sync across tabs    */
/* ------------------------------------------------------------------ */

export function PinsHydrator() {
  useEffect(() => {
    usePins.persist.rehydrate();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'rabs.pins') usePins.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  return null;
}

/** Pins or unpins a page and confirms with a toast. */
export function togglePinWithToast(path: string) {
  const meta = pageMeta(path);
  if (!meta) return;
  const pinned = usePins.getState().toggle(path);
  toast.success(pinned ? `Pinned “${meta.label}”` : `Unpinned “${meta.label}”`, {
    id: 'pin',
    description: pinned ? 'Find it at the top of the sidebar.' : undefined,
    duration: 2200
  });
}

/* ------------------------------------------------------------------ */
/* Route progress bar                                                  */
/* ------------------------------------------------------------------ */

type Phase = 'idle' | 'loading' | 'done';

export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const routeKey = `${pathname}?${search?.toString() ?? ''}`;
  const [phase, setPhase] = useState<Phase>('idle');
  const phaseRef = useRef<Phase>('idle');
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const finish = useCallback(() => {
    if (phaseRef.current !== 'loading') return;
    clearTimers();
    phaseRef.current = 'done';
    setPhase('done');
    timers.current.push(
      window.setTimeout(() => {
        phaseRef.current = 'idle';
        setPhase('idle');
      }, 420)
    );
  }, []);

  const start = useCallback(() => {
    clearTimers();
    phaseRef.current = 'loading';
    setPhase('loading');
    timers.current.push(window.setTimeout(finish, 12000));
  }, [finish]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || !a.href || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    };
    document.addEventListener('click', onClick, true);
    const off = onNavStart(start);
    return () => {
      document.removeEventListener('click', onClick, true);
      off();
      clearTimers();
    };
  }, [start]);

  useEffect(() => {
    finish();
  }, [routeKey, finish]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[2.5px] print:hidden">
      <div
        className="h-full rounded-r-full bg-primary shadow-[0_0_10px_rgb(var(--zaam-500)/0.55)]"
        style={{
          width: phase === 'idle' ? '0%' : phase === 'loading' ? '82%' : '100%',
          opacity: phase === 'done' ? 0 : 1,
          transition:
            phase === 'loading'
              ? 'width 9s cubic-bezier(.08,.82,.17,1)'
              : phase === 'done'
                ? 'width 180ms ease-out, opacity 260ms ease 160ms'
                : 'none'
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

const GOTO: Record<string, string> = { d: '/rabs', j: '/rabs/jobs', p: '/profile' };

export function GlobalShortcuts() {
  const router = useRouter();
  const pathname = usePathname();
  const pendingG = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || isTypingTarget(e.target)) return;
      const ui = useUI.getState();
      if (ui.commandOpen) return;
      const key = e.key;

      if (key === '?') {
        e.preventDefault();
        ui.setShortcutsOpen(!ui.shortcutsOpen);
        return;
      }
      if (ui.shortcutsOpen) return;

      if (pendingG.current !== null) {
        window.clearTimeout(pendingG.current);
        pendingG.current = null;
        const dest = GOTO[key.toLowerCase()];
        if (dest) {
          e.preventDefault();
          if (dest !== pathname) {
            startNavProgress();
            router.push(dest);
          }
        }
        return;
      }

      if (key === '/') {
        e.preventDefault();
        ui.setCommandOpen(true);
      } else if (key === 'g' || key === 'G') {
        pendingG.current = window.setTimeout(() => (pendingG.current = null), 1200);
      } else if ((key === 's' || key === 'S') && pathname && pageMeta(pathname)) {
        e.preventDefault();
        togglePinWithToast(pathname);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [router, pathname]);

  return null;
}

export function ShortcutsDialog() {
  const { shortcutsOpen, setShortcutsOpen } = useUI();
  const mac = useIsMac();
  const mod = mac ? '⌘' : 'Ctrl';

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shortcutsOpen, setShortcutsOpen]);

  if (!shortcutsOpen) return null;

  const groups: { title: string; items: { keys: string[]; label: string; then?: boolean }[] }[] = [
    {
      title: 'Find anything',
      items: [
        { keys: [mod, 'K'], label: 'Open command menu' },
        { keys: ['/'], label: 'Search pages and actions' }
      ]
    },
    {
      title: 'Go to',
      items: [
        { keys: ['G', 'D'], label: 'RABS dashboard', then: true },
        { keys: ['G', 'J'], label: 'Jobs & pipeline', then: true },
        { keys: ['G', 'P'], label: 'Your profile', then: true }
      ]
    },
    {
      title: 'Workspace',
      items: [
        { keys: ['S'], label: 'Pin or unpin current page' },
        { keys: [mod, 'B'], label: 'Collapse or expand sidebar' },
        { keys: ['?'], label: 'Show this cheat sheet' },
        { keys: ['Esc'], label: 'Close menus and dialogs' }
      ]
    }
  ];

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title">
      <div className="absolute inset-0 animate-fade-in bg-black/30 backdrop-blur-[3px] dark:bg-black/60" onClick={() => setShortcutsOpen(false)} />
      <div className="relative w-full max-w-[520px] animate-scale-in overflow-hidden rounded-2xl border border-border bg-popover shadow-elev-3">
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-zaam-50 text-primary dark:bg-zaam-100">
            <Keyboard size={16} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="shortcuts-title" className="text-[15px] font-semibold">Keyboard shortcuts</h2>
            <p className="text-xs text-muted-foreground">Move around RABS workspace without reaching for the mouse.</p>
          </div>
          <button type="button" onClick={() => setShortcutsOpen(false)} className="btn-ghost h-8 w-8 p-0" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="grid gap-5 px-5 py-4 sm:grid-cols-2">
          {groups.map((g) => (
            <section key={g.title} className={g.title === 'Workspace' ? 'sm:col-span-2' : undefined}>
              <h3 className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{g.title}</h3>
              <ul className={`grid gap-1 ${g.title === 'Workspace' ? 'sm:grid-cols-2 sm:gap-x-6' : ''}`}>
                {g.items.map((it) => (
                  <li key={it.label} className="flex items-center justify-between gap-3 py-1 text-[13px]">
                    <span className="text-foreground/85">{it.label}</span>
                    <span className="flex shrink-0 items-center gap-1">
                      {it.keys.map((k, i) => (
                        <span key={k} className="flex items-center gap-1">
                          {it.then && i > 0 && <span className="text-[10.5px] text-muted-foreground">then</span>}
                          <kbd className="kbd">{k}</kbd>
                        </span>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Connectivity + back-to-top                                          */
/* ------------------------------------------------------------------ */

export function NetworkStatus() {
  useEffect(() => {
    const offline = () =>
      toast.error('You’re offline', {
        id: 'network',
        description: 'Changes won’t be saved until your connection is back.',
        duration: Infinity
      });
    const online = () => toast.success('Back online', { id: 'network', duration: 2500 });
    if (!navigator.onLine) offline();
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    return () => {
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);
  return null;
}

export function BackToTop() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setVisible(window.scrollY > 720));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  return (
    <button
      type="button"
      aria-label="Back to top"
      title="Back to top"
      tabIndex={visible ? 0 : -1}
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      className={`fixed bottom-24 right-5 z-30 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-elev-2 transition-all duration-200 hover:-translate-y-0.5 hover:text-primary print:hidden lg:bottom-5 ${
        visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'
      }`}
    >
      <ArrowUp size={17} />
    </button>
  );
}
