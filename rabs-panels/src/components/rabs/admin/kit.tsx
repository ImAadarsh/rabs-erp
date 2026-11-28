/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { rabs, errMsg } from '@/lib/rabs-api';

/** True when an API error means "this endpoint does not exist (yet)" rather than a real failure. */
export function isMissingEndpoint(e: any): boolean {
  const s = e?.response?.status;
  return s === 404 || s === 405 || s === 501;
}

export type Loaded<T> = {
  data: T | null;
  setData: (v: T | null) => void;
  loading: boolean;
  /** Real error message (not shown for missing endpoints). */
  error: string | null;
  /** The endpoint answered 404/405/501: the API worker has not deployed it yet. */
  unavailable: boolean;
  reload: () => Promise<void>;
};

/**
 * GET a RABS admin resource. Tries each path in order until one exists, so the panel keeps working
 * when an endpoint is renamed or has not been deployed yet.
 */
export function useAdminResource<T = any>(paths: string | string[], params?: Record<string, unknown>): Loaded<T> {
  const list = Array.isArray(paths) ? paths : [paths];
  const key = `${list.join('|')}#${JSON.stringify(params || {})}`;
  const live = useRef({ list, params });
  live.current = { list, params };
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    let missing = false;
    for (const p of live.current.list) {
      try {
        const res = await rabs.get<T>(p, live.current.params);
        setData(res);
        setUnavailable(false);
        setLoading(false);
        return;
      } catch (e) {
        if (isMissingEndpoint(e)) {
          missing = true;
          continue;
        }
        setError(errMsg(e));
        setUnavailable(false);
        setLoading(false);
        return;
      }
    }
    setUnavailable(missing);
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, setData, loading, error, unavailable, reload };
}

/** Unwrap `{ items: [...] }`, `{ data: [...] }` or a bare array into an array. */
export function asList<T = any>(v: any, ...keys: string[]): T[] {
  if (Array.isArray(v)) return v;
  for (const k of [...keys, 'items', 'data', 'rows', 'results']) if (Array.isArray(v?.[k])) return v[k];
  return [];
}

/** Try a write against several candidate paths/methods (first that exists wins). */
export async function writeFirst<T = any>(attempts: Array<{ method: 'put' | 'post' | 'patch' | 'del'; path: string; body?: unknown }>): Promise<T> {
  let lastErr: any;
  for (const a of attempts) {
    try {
      return await (rabs as any)[a.method](a.path, a.body);
    } catch (e) {
      lastErr = e;
      if (!isMissingEndpoint(e)) throw e;
    }
  }
  throw lastErr;
}

export function Notice({ tone = 'info', children, className = '' }: { tone?: 'info' | 'warn' | 'error'; children: ReactNode; className?: string }) {
  const cls =
    tone === 'error' ? 'bg-red-50 text-red-700 border-red-200' : tone === 'warn' ? 'bg-amber-50 text-amber-900 border-amber-200' : 'bg-gold-500/10 text-foreground border-gold-500/40';
  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm ${cls} ${className}`} role={tone === 'info' ? 'note' : 'alert'}>
      {tone === 'info' ? <Info size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Shown when the API for a section has not been deployed yet; the screen then runs on defaults, read-only. */
export function UnavailableNotice({ what }: { what: string }) {
  return (
    <Notice tone="warn">
      <strong>{what}</strong> isn’t available on the server yet. You’re looking at the built-in defaults; saving is disabled until the API update is live.
    </Notice>
  );
}

/** A tick/untick switch row. Uses a native checkbox for accessibility. */
export function Check({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
      <input type="checkbox" className="h-5 w-5 accent-[#A31F24]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** Minimal responsive table wrapper. */
export function ScrollTable({ children }: { children: ReactNode }) {
  return <div className="max-w-full overflow-x-auto">{children}</div>;
}

export const HEX = /^#[0-9a-fA-F]{6}$/;
