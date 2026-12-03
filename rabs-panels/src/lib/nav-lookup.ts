import {
  Briefcase,
  Headset,
  Home,
  LayoutGrid,
  Mail,
  Settings,
  Shield,
  Users,
  type LucideIcon
} from 'lucide-react';
import { NAV_MODULES, type NavPage } from '@/lib/nav-pages.generated';

export const ICON_BY_MODULE: Record<string, LucideIcon> = {
  'RABS App': Briefcase,
  'CRM & Leads': Headset,
  'CRM Email Marketing': Mail,
  'HR & Payroll': Users,
  'Users & Customers': Shield,
  'System & Config': Settings
};

export type PageMeta = { path: string; label: string; module: string; icon: LucideIcon };

/** RABS App pages for command menu, breadcrumbs, pinning, and recent pages (capability-gated in UI). */
export const RABS_NAV_PAGES: { key: string; path: string; label: string; rabsCap?: string }[] = [
  { key: 'rabs.dashboard', path: '/rabs', label: 'RABS Dashboard' },
  { key: 'rabs.jobs', path: '/rabs/jobs', label: 'Jobs & Pipeline' },
  { key: 'rabs.new', path: '/rabs/new', label: 'New Enquiry', rabsCap: 'customers' },
  { key: 'rabs.diary', path: '/rabs/diary', label: 'Diary & Visits', rabsCap: 'appointments' },
  { key: 'rabs.work', path: '/rabs/work', label: 'My Work', rabsCap: 'fieldwork' },
  { key: 'rabs.customers', path: '/rabs/customers', label: 'RABS Customers', rabsCap: 'customers' },
  { key: 'rabs.reports', path: '/rabs/reports', label: 'RABS Reports', rabsCap: 'reports' },
  { key: 'rabs.admin', path: '/rabs/admin', label: 'RABS Admin', rabsCap: 'admin' },
  { key: 'rabs.storefront', path: '/rabs/storefront', label: 'Online Store', rabsCap: 'admin' },
  { key: 'rabs.delivery', path: '/rabs/delivery', label: 'Delivery', rabsCap: 'admin' }
];

/** Human label for a nav page; module overviews are named after their module. */
export function pageLabel(page: Pick<NavPage, 'label'>, module: string): string {
  if (module === 'General' || module === 'RABS App') return page.label;
  return page.label === 'Overview' || page.label === 'Dashboard' ? `${module} overview` : page.label;
}

const META_BY_PATH = new Map<string, PageMeta>();

for (const p of RABS_NAV_PAGES) {
  META_BY_PATH.set(p.path, {
    path: p.path,
    label: p.label,
    module: 'RABS App',
    icon: p.path === '/rabs' ? Home : Briefcase
  });
}

for (const m of NAV_MODULES) {
  for (const p of m.pages) {
    if (META_BY_PATH.has(p.path)) continue;
    META_BY_PATH.set(p.path, {
      path: p.path,
      label: pageLabel(p, m.module),
      module: m.module,
      icon: ICON_BY_MODULE[m.module] ?? LayoutGrid
    });
  }
}

/** Metadata for an exact navigation page path, or null for detail / unknown routes. */
export function pageMeta(path: string | null | undefined): PageMeta | null {
  if (!path) return null;
  return META_BY_PATH.get(path.split('?')[0]) ?? null;
}
