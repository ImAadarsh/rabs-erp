import { pageMeta } from '@/lib/nav-lookup';

const RECENT_KEY = 'rabs.recent-pages';
const MAX_RECENT = 6;

export function readRecent(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((p): p is string => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

/** Records a visit to a known navigation page (detail pages are ignored). */
export function recordVisit(path: string) {
  if (!pageMeta(path)) return;
  try {
    const next = [path, ...readRecent().filter((p) => p !== path)].slice(0, MAX_RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {}
}
