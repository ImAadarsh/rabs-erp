'use client';

import { Monitor, MoonStar, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useState } from 'react';
import { Toaster } from 'sonner';
import type { Session } from '@/lib/auth';

export function displayName(user?: Session['user'] | null): string {
  if (!user) return 'Guest';
  const full = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return full || user.email?.split('@')[0] || 'User';
}

function initials(user?: Session['user'] | null): string {
  const name = displayName(user);
  const parts = name.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || 'R';
}

export function Avatar({ user, size = 30 }: { user?: Session['user'] | null; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-zaam-400 to-zaam-700 font-semibold text-white ring-2 ring-card dark:from-zaam-500 dark:to-zaam-400"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {initials(user)}
    </span>
  );
}

/** The RABS crest tile used in the sidebar header, rail, and login screen. */
export function BrandTile({ size = 30 }: { size?: number }) {
  return (
    <span
      aria-hidden
      className="relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#141111] shadow-xs ring-2 ring-[#D4AF37]"
      style={{ width: size, height: size }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/rabs-circle.png" alt="RABS" className="h-full w-full object-cover" />
    </span>
  );
}

const THEMES = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: MoonStar },
  { value: 'system', label: 'System', Icon: Monitor }
] as const;

/** Segmented Light / Dark / System control. */
export function ThemeSwitch() {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
      {THEMES.map(({ value, label, Icon }) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(value)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition ${
              active ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Icon size={13} />
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      richColors
      position="top-right"
      offset={{ top: 68, right: 24 }}
      mobileOffset={{ top: 64 }}
      theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
    />
  );
}

export function useIsMac() {
  const [mac, setMac] = useState(true);
  useEffect(() => {
    setMac(/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent));
  }, []);
  return mac;
}
