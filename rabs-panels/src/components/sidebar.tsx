'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  ChevronRight,
  ChevronsUpDown,
  Clock,
  Columns3,
  FileCheck,
  FileClock,
  FileText,
  HardHat,
  Headset,
  HeartHandshake,
  Home,
  Keyboard,
  KeySquare,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
  PackageCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  PhoneCall,
  PiggyBank,
  Plug,
  Plus,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  Star,
  Store,
  Target,
  TrendingUp,
  Truck,
  User,
  UserCheck,
  Users,
  Wallet,
  Webhook,
  X,
  type LucideIcon
} from 'lucide-react';
import { usePins } from '@/lib/pins';
import { pageMeta, type PageMeta } from '@/lib/nav-lookup';
import { clearSession } from '@/lib/auth';
import { useSession } from '@/hooks/use-session';
import { readSidebarCollapsed, useUI } from '@/lib/ui';
import { allowedPagesFromSession, canAccessPath, hasModuleAccess, type AllowedPages } from '@/lib/page-access';
import { isSettingsOwnedPath } from '@/lib/nav-module-slugs';
import { rabs, type RabsMeta } from '@/lib/rabs-api';
import { Avatar, BrandTile, ThemeSwitch, displayName, useIsMac } from '@/components/shell-parts';

type IconType = LucideIcon;

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

let cachedCapsUserId: string | null = null;
let cachedCapsPromise: Promise<string[] | null> | null = null;

export function broadcastRabsMeta(meta: RabsMeta | null) {
  if (typeof window !== 'undefined' && meta) {
    window.dispatchEvent(new CustomEvent('rabs:meta', { detail: meta.me.permissions }));
  }
}

function loadRabsCaps(userId: string): Promise<string[] | null> {
  if (cachedCapsPromise && cachedCapsUserId === userId) return cachedCapsPromise;
  cachedCapsUserId = userId;
  cachedCapsPromise = rabs
    .get<RabsMeta>('/meta')
    .then((m) => m?.me?.permissions ?? null)
    .catch(() => null);
  return cachedCapsPromise;
}

type SidebarState = {
  allowed: AllowedPages;
  hydrated: boolean;
  rail: boolean;
  activeSlug: string | null;
  openSlug: string | null;
  setOpenSlug: (slug: string | null) => void;
  expandTo: (slug: string) => void;
  rabsCaps: string[] | null;
  roleCodes: string[];
};

const SidebarCtx = createContext<SidebarState>({
  allowed: null,
  hydrated: false,
  rail: false,
  activeSlug: null,
  openSlug: null,
  setOpenSlug: () => {},
  expandTo: () => {},
  rabsCaps: null,
  roleCodes: []
});

const InGroupCtx = createContext(false);

type NavCtx = {
  hasRole: (roles: string[]) => boolean;
};

/** Module slug owning the current URL. */
function activeModuleSlug(pathname: string | null): string | null {
  const path = pathname || '/';
  if (path.startsWith('/rabs')) return 'rabs';
  if (isSettingsOwnedPath(path) || path.startsWith('/system')) return 'settings';
  if (path.startsWith('/crm') || path.startsWith('/marketing')) return 'crm';
  if (path.startsWith('/hr')) return 'hr';
  if (path.startsWith('/iam') || path.startsWith('/orders/customers')) return 'users';
  return 'rabs';
}

function NavSubHeader({ label }: { label: string }) {
  return (
    <div className="select-none px-3 pb-1 pt-3 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/60 first:pt-1.5">
      {label}
    </div>
  );
}

function NavSection({ label, slugs, children }: { label: string; slugs: string[]; children: ReactNode }) {
  const { allowed, hydrated } = useContext(SidebarCtx);
  if (!hydrated || !slugs.some((s) => hasModuleAccess(s, allowed))) return null;
  return (
    <div className="pt-4 rail:pt-2">
      <div className="px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground/75 rail:hidden">{label}</div>
      <div className="mx-auto mb-2 hidden h-px w-6 bg-border rail:block" />
      <div className="space-y-px">{children}</div>
    </div>
  );
}

function ModuleGroup({ slug, label, icon: Icon, children }: { slug: string; label: string; icon: IconType; children: ReactNode }) {
  const { allowed, hydrated, rail, activeSlug, openSlug, setOpenSlug, expandTo } = useContext(SidebarCtx);
  const pathname = usePathname();
  const [flyoutTop, setFlyoutTop] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => setFlyoutTop(null), [pathname, rail]);
  useEffect(() => () => clearTimeout(timer.current), []);

  useIsomorphicLayoutEffect(() => {
    const el = flyoutRef.current;
    if (flyoutTop == null || !el) return;
    const max = window.innerHeight - el.offsetHeight - 8;
    if (flyoutTop > max) setFlyoutTop(Math.max(8, max));
  }, [flyoutTop]);

  if (!hydrated || !hasModuleAccess(slug, allowed)) return null;

  const active = activeSlug === slug;
  const open = !rail && openSlug === slug;

  const showFlyout = () => {
    if (!rail) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r) setFlyoutTop(r.top - 6);
    }, 90);
  };
  const hideFlyout = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setFlyoutTop(null), 160);
  };

  return (
    <div onMouseEnter={showFlyout} onMouseLeave={hideFlyout}>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={rail ? undefined : open}
        aria-label={rail ? label : undefined}
        onClick={() => (rail ? expandTo(slug) : setOpenSlug(open ? null : slug))}
        className={`group/mod relative flex h-9 w-full items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] transition-colors rail:justify-center rail:px-0 ${
          active
            ? 'font-semibold text-foreground'
            : 'font-medium text-foreground/70 hover:bg-foreground/[0.045] hover:text-foreground'
        } ${active && rail ? 'bg-card shadow-xs ring-1 ring-border/80' : ''}`}
      >
        <Icon
          size={17}
          strokeWidth={1.8}
          className={`shrink-0 transition-colors ${active ? 'text-primary' : 'text-muted-foreground group-hover/mod:text-foreground'}`}
        />
        <span className="flex-1 truncate text-left rail:hidden">{label}</span>
        {active && !open && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary rail:hidden" />}
        <ChevronRight
          size={15}
          className={`shrink-0 text-muted-foreground/70 transition-transform duration-200 rail:hidden ${open ? 'rotate-90' : ''}`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="items"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 0.61, 0.36, 1] }}
            className="overflow-hidden rail:hidden"
          >
            <div className="mb-2 ml-[19px] mt-0.5 space-y-px border-l border-border pl-2.5">
              <InGroupCtx.Provider value>{children}</InGroupCtx.Provider>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {rail && flyoutTop != null && (
        <div
          ref={flyoutRef}
          className="fixed z-50 pl-3"
          style={{ top: flyoutTop, left: 'calc(var(--sidebar-w) - 10px)' }}
        >
          <div className="w-60 animate-scale-in rounded-xl border border-border bg-popover p-1.5 shadow-elev-3">
            <div className="flex items-center gap-2 px-2.5 pb-1.5 pt-1.5 text-[13px] font-semibold">
              <Icon size={15} strokeWidth={1.9} className="text-primary" />
              {label}
            </div>
            <div className="scrollbar-thin max-h-[min(70vh,520px)] space-y-px overflow-y-auto border-t border-border/70 pt-1">
              <InGroupCtx.Provider value>{children}</InGroupCtx.Provider>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Item({
  href,
  icon,
  label,
  active,
  rabsCap
}: {
  href: string;
  icon: ReactNode;
  label: string;
  active?: boolean;
  rabsCap?: string;
}) {
  const { allowed, rabsCaps, roleCodes } = useContext(SidebarCtx);
  const inGroup = useContext(InGroupCtx);
  const isSuperAdmin = roleCodes.includes('SUPER_ADMIN');

  if (rabsCap) {
    if (rabsCaps && !rabsCaps.includes(rabsCap)) return null;
    if (!rabsCaps && !isSuperAdmin && !roleCodes.includes('ADMIN')) return null;
  }
  if (!href.startsWith('/rabs') && !canAccessPath(href.split('?')[0], allowed)) return null;

  if (inGroup) {
    return (
      <Link
        href={href}
        aria-current={active ? 'page' : undefined}
        className={`relative flex h-8 items-center rounded-lg px-3 text-[13px] transition-colors ${
          active
            ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-border/80'
            : 'text-muted-foreground hover:bg-foreground/[0.045] hover:text-foreground'
        }`}
      >
        {active && <span className="absolute -left-[11px] top-1.5 bottom-1.5 w-[2px] rounded-full bg-primary" />}
        <span className="truncate">{label}</span>
      </Link>
    );
  }

  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      title={label}
      className={`group/top flex h-9 items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] font-medium transition-colors rail:justify-center rail:px-0 ${
        active
          ? 'bg-card text-foreground shadow-xs ring-1 ring-border/80'
          : 'text-foreground/70 hover:bg-foreground/[0.045] hover:text-foreground'
      }`}
    >
      <span className={`shrink-0 [&>svg]:h-[17px] [&>svg]:w-[17px] ${active ? 'text-primary' : 'text-muted-foreground group-hover/top:text-foreground'}`}>
        {icon}
      </span>
      <span className="truncate rail:hidden">{label}</span>
    </Link>
  );
}

/** User-pinned pages (stored per browser); permissions are re-checked on every render. */
function PinnedSection() {
  const { allowed, hydrated } = useContext(SidebarCtx);
  const pathname = usePathname();
  const pins = usePins((s) => s.pins);
  const remove = usePins((s) => s.remove);
  if (!hydrated) return null;

  const pinned = pins
    .map((path) => pageMeta(path))
    .filter((m): m is PageMeta => !!m && canAccessPath(m.path, allowed));

  if (pinned.length === 0) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-[9px] border border-dashed border-border px-2.5 py-2 text-[11.5px] leading-snug text-muted-foreground rail:hidden">
        <Star size={13} className="shrink-0" />
        <span>Star any page to pin it here for quick access.</span>
      </div>
    );
  }

  return (
    <div className="pt-4 rail:pt-2">
      <div className="flex items-center gap-1.5 px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground/75 rail:hidden">
        <Star size={11} className="fill-current" />
        Pinned
      </div>
      <div className="mx-auto mb-2 hidden h-px w-6 bg-border rail:block" />
      <div className="space-y-px">
        {pinned.map((m) => {
          const Icon = m.icon;
          const active = pathname === m.path;
          return (
            <div key={m.path} className="group/pin relative">
              <Link
                href={m.path}
                aria-current={active ? 'page' : undefined}
                title={`${m.label} · ${m.module}`}
                className={`flex h-9 items-center gap-2.5 rounded-[9px] pl-2.5 pr-8 text-[13.5px] font-medium transition-colors rail:justify-center rail:px-0 ${
                  active
                    ? 'bg-card text-foreground shadow-xs ring-1 ring-border/80'
                    : 'text-foreground/70 hover:bg-foreground/[0.045] hover:text-foreground'
                }`}
              >
                <Icon size={17} strokeWidth={1.8} className={`shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
                <span className="truncate rail:hidden">{m.label}</span>
              </Link>
              <button
                type="button"
                onClick={() => remove(m.path)}
                aria-label={`Unpin ${m.label}`}
                title="Unpin"
                className="absolute right-1.5 top-1/2 hidden h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground focus-visible:flex group-hover/pin:flex rail:!hidden"
              >
                <X size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ModuleNavSections({ hasRole }: NavCtx) {
  const pathname = usePathname() || '/rabs';
  return (
    <>
      <Item href="/rabs" icon={<Home size={18} />} label="RABS Dashboard" active={pathname === '/rabs'} />
      <PinnedSection />

      <NavSection label="Workspace" slugs={['rabs', 'crm', 'hr']}>
        <ModuleGroup slug="rabs" label="RABS App" icon={Briefcase}>
          <Item href="/rabs" icon={<Home size={18} />} label="Dashboard" active={pathname === '/rabs'} />
          <NavSubHeader label="Jobs & Customers" />
          <Item href="/rabs/jobs" icon={<Briefcase size={18} />} label="Jobs & Pipeline" active={pathname.startsWith('/rabs/jobs')} />
          <Item href="/rabs/new" icon={<Plus size={18} />} label="New Enquiry" active={pathname === '/rabs/new'} rabsCap="customers" />
          <Item href="/rabs/diary" icon={<CalendarDays size={18} />} label="Diary & Visits" active={pathname.startsWith('/rabs/diary')} rabsCap="appointments" />
          <Item href="/rabs/work" icon={<HardHat size={18} />} label="My Work" active={pathname.startsWith('/rabs/work')} rabsCap="fieldwork" />
          <Item href="/rabs/customers" icon={<Users size={18} />} label="RABS Customers" active={pathname.startsWith('/rabs/customers')} rabsCap="customers" />
          <NavSubHeader label="Management" />
          <Item href="/rabs/reports" icon={<BarChart3 size={18} />} label="Reports" active={pathname.startsWith('/rabs/reports')} rabsCap="reports" />
          <Item href="/rabs/admin" icon={<Sliders size={18} />} label="RABS Admin" active={pathname.startsWith('/rabs/admin')} rabsCap="admin" />
          <NavSubHeader label="Online & Delivery" />
          <Item href="/rabs/storefront" icon={<Store size={18} />} label="Online Store" active={pathname.startsWith('/rabs/storefront')} rabsCap="admin" />
          <Item href="/rabs/delivery" icon={<Truck size={18} />} label="Delivery" active={pathname.startsWith('/rabs/delivery')} rabsCap="admin" />
        </ModuleGroup>

        <ModuleGroup slug="crm" label="CRM & Leads" icon={Headset}>
          <Item href="/crm/dashboard" icon={<LayoutDashboard size={18} />} label="CRM Overview" active={pathname === '/crm/dashboard'} />
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE']) && (
            <>
              <NavSubHeader label="Sales & Pipeline" />
              <Item href="/crm/leads" icon={<Target size={18} />} label="Leads" active={pathname.startsWith('/crm/leads')} />
              <Item href="/crm/accounts" icon={<Building2 size={18} />} label="Accounts" active={pathname.startsWith('/crm/accounts')} />
              <Item href="/crm/pipeline" icon={<Columns3 size={18} />} label="Pipeline & Deals" active={pathname.startsWith('/crm/pipeline') || pathname.startsWith('/crm/deals')} />
              <Item href="/crm/forecast" icon={<TrendingUp size={18} />} label="Forecast" active={pathname.startsWith('/crm/forecast')} />
              <Item href="/crm/activities" icon={<PhoneCall size={18} />} label="Activities" active={pathname.startsWith('/crm/activities')} />
            </>
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE', 'SALES_REP']) && (
            <>
              <NavSubHeader label="Customer Service" />
              <Item href="/crm/tickets" icon={<MessageSquare size={18} />} label="Support Tickets" active={pathname.startsWith('/crm/tickets')} />
              {hasRole(['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE']) && (
                <Item href="/crm/canned-responses" icon={<FileText size={18} />} label="Canned Responses" active={pathname.startsWith('/crm/canned-responses')} />
              )}
            </>
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'MARKETING']) && (
            <>
              <NavSubHeader label="Email Marketing" />
              <Item href="/marketing/email-campaigns" icon={<Mail size={18} />} label="Email Campaigns" active={pathname.startsWith('/marketing/email-campaigns')} />
              <Item href="/marketing/segments" icon={<Percent size={18} />} label="Lead Segments" active={pathname.startsWith('/marketing/segments')} />
              <Item href="/marketing/email-connectors" icon={<Plug size={18} />} label="Email Connectors" active={pathname.startsWith('/marketing/email-connectors')} />
            </>
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN']) && (
            <>
              <NavSubHeader label="Integrations" />
              <Item href="/crm/customer-tiers" icon={<Star size={18} />} label="Customer Tiers" active={pathname.startsWith('/crm/customer-tiers')} />
              <Item href="/crm/integrations" icon={<Activity size={18} />} label="Lead Webhooks" active={pathname.startsWith('/crm/integrations')} />
            </>
          )}
        </ModuleGroup>

        <ModuleGroup slug="hr" label="HR & Payroll" icon={Users}>
          <Item href="/hr/dashboard" icon={<LayoutDashboard size={18} />} label="HR Overview" active={pathname === '/hr/dashboard'} />
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN']) && (
            <>
              <NavSubHeader label="People & Talent" />
              <Item href="/hr/employees" icon={<Users size={18} />} label="Employees" active={pathname.startsWith('/hr/employees')} />
              <Item href="/hr/recruitment" icon={<PackageCheck size={18} />} label="Recruitment" active={pathname.startsWith('/hr/recruitment')} />
              <Item href="/hr/onboarding" icon={<UserCheck size={18} />} label="Onboarding" active={pathname.startsWith('/hr/onboarding')} />
              <Item href="/hr/documents" icon={<FileCheck size={18} />} label="Documents" active={pathname.startsWith('/hr/documents')} />

              <NavSubHeader label="Time & Leave" />
              <Item href="/hr/attendance" icon={<Clock size={18} />} label="Attendance" active={pathname.startsWith('/hr/attendance') || pathname.startsWith('/hr/time-entries')} />
              <Item href="/hr/leave" icon={<Calendar size={18} />} label="Leave" active={pathname.startsWith('/hr/leave')} />
            </>
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'FINANCE', 'HR_MANAGER', 'HR_ADMIN']) && (
            <>
              <NavSubHeader label="Payroll & Pension" />
              <Item href="/hr/payroll" icon={<Wallet size={18} />} label="Payroll" active={pathname === '/hr/payroll' || pathname.startsWith('/hr/payroll-runs')} />
            </>
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN']) && (
            <Item href="/hr/pension" icon={<PiggyBank size={18} />} label="Pension" active={pathname.startsWith('/hr/pension')} />
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE']) && (
            <NavSubHeader label="Compliance & Reports" />
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN']) && (
            <Item href="/hr/immigration" icon={<ShieldCheck size={18} />} label="Immigration & RTW" active={pathname.startsWith('/hr/immigration')} />
          )}
          {hasRole(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE']) && (
            <Item href="/hr/reports" icon={<BarChart3 size={18} />} label="HR Reports" active={pathname.startsWith('/hr/reports')} />
          )}
          <NavSubHeader label="Employee Portal" />
          <Item href="/hr/self-service" icon={<HeartHandshake size={18} />} label="Self-service" active={pathname.startsWith('/hr/self-service')} />
        </ModuleGroup>
      </NavSection>

      <NavSection label="Administration" slugs={['users', 'settings']}>
        <ModuleGroup slug="users" label="Users & Customers" icon={Shield}>
          <Item href="/orders/customers" icon={<Users size={18} />} label="Customers Directory" active={pathname.startsWith('/orders/customers')} />
          {hasRole(['ADMIN', 'SUPER_ADMIN']) && (
            <>
              <NavSubHeader label="Access Control" />
              <Item href="/iam/dashboard" icon={<LayoutDashboard size={18} />} label="Access Overview" active={pathname === '/iam/dashboard'} />
              <Item href="/iam/users" icon={<User size={18} />} label="Staff Users" active={pathname.startsWith('/iam/users')} />
              <Item href="/iam/roles" icon={<Shield size={18} />} label="Roles & Permissions" active={pathname.startsWith('/iam/roles')} />
              <Item href="/iam/audit-logs" icon={<FileClock size={18} />} label="Audit Logs" active={pathname.startsWith('/iam/audit-logs')} />
            </>
          )}
        </ModuleGroup>

        <ModuleGroup slug="settings" label="Settings" icon={Settings}>
          <Item href="/system/settings" icon={<Settings size={18} />} label="Settings Hub" active={pathname.startsWith('/system/settings')} />
          {hasRole(['ADMIN', 'SUPER_ADMIN']) && (
            <>
              <NavSubHeader label="Organization & CRM" />
              <Item href="/iam/organizations" icon={<Building2 size={18} />} label="Organization & Sites" active={pathname.startsWith('/iam/organizations')} />
              <Item href="/crm/settings/pipelines" icon={<Columns3 size={18} />} label="CRM Pipelines" active={pathname.startsWith('/crm/settings')} />

              <NavSubHeader label="Platform & Security" />
              <Item href="/system/templates" icon={<FileText size={18} />} label="Templates" active={pathname.startsWith('/system/templates')} />
              <Item href="/system/webhooks" icon={<Webhook size={18} />} label="Webhooks" active={pathname.startsWith('/system/webhooks')} />
            </>
          )}
          {hasRole(['SUPER_ADMIN']) && (
            <Item href="/iam/api-keys" icon={<KeySquare size={18} />} label="API Keys" active={pathname.startsWith('/iam/api-keys')} />
          )}
        </ModuleGroup>
      </NavSection>
    </>
  );
}

function IconButton({ label, onClick, children, className = '' }: { label: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground ${className}`}
    >
      {children}
    </button>
  );
}

function SearchTrigger({ onOpen }: { onOpen: () => void }) {
  const mac = useIsMac();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Search pages"
      className="group flex h-9 w-full items-center gap-2 rounded-[10px] border border-border bg-card px-2.5 text-[13px] text-muted-foreground shadow-xs transition hover:border-input hover:text-foreground rail:w-9 rail:justify-center rail:px-0 rail:mx-auto"
    >
      <Search size={15} className="shrink-0" />
      <span className="flex-1 text-left rail:hidden">Search or jump to…</span>
      <span className="flex items-center gap-0.5 rail:hidden">
        <kbd className="kbd">{mac ? '⌘' : 'Ctrl'}</kbd>
        <kbd className="kbd">K</kbd>
      </span>
    </button>
  );
}

function AccountMenu({ onNavigate }: { onNavigate?: () => void }) {
  const router = useRouter();
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const user = session?.user;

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

  const go = (href: string) => {
    setOpen(false);
    onNavigate?.();
    router.push(href);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex w-full items-center gap-2.5 rounded-[10px] p-1.5 text-left transition-colors hover:bg-foreground/[0.045] rail:justify-center"
      >
        <Avatar user={user} />
        <span className="min-w-0 flex-1 rail:hidden">
          <span className="block truncate text-[13px] font-semibold leading-tight">{displayName(user)}</span>
          <span className="block truncate text-[11.5px] leading-tight text-muted-foreground">{user?.email || ' '}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-muted-foreground rail:hidden" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-50 mb-2 w-[244px] animate-scale-in rounded-xl border border-border bg-popover p-1.5 shadow-elev-3 rail:bottom-0 rail:left-full rail:mb-0 rail:ml-3"
        >
          <div className="flex items-center gap-2.5 px-2 py-2">
            <Avatar user={user} size={34} />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold">{displayName(user)}</div>
              <div className="truncate text-xs text-muted-foreground">{user?.email}</div>
            </div>
          </div>
          <div className="my-1 h-px bg-border" />
          <button role="menuitem" type="button" onClick={() => go('/profile')} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] hover:bg-accent">
            <User size={15} className="text-muted-foreground" /> Profile
          </button>
          <button role="menuitem" type="button" onClick={() => go('/rabs')} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] hover:bg-accent">
            <Briefcase size={15} className="text-muted-foreground" /> RABS Dashboard
          </button>
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              onNavigate?.();
              useUI.getState().setShortcutsOpen(true);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] hover:bg-accent"
          >
            <Keyboard size={15} className="text-muted-foreground" />
            <span className="flex-1 text-left">Keyboard shortcuts</span>
            <kbd className="kbd">?</kbd>
          </button>
          <div className="px-2 pb-1 pt-2 text-[11px] font-medium text-muted-foreground">Appearance</div>
          <div className="px-1 pb-1">
            <ThemeSwitch />
          </div>
          <div className="my-1 h-px bg-border" />
          <button
            role="menuitem"
            type="button"
            onClick={() => {
              setOpen(false);
              cachedCapsUserId = null;
              cachedCapsPromise = null;
              clearSession();
              router.replace('/login');
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-red-600 hover:bg-red-500/10 dark:text-red-400"
          >
            <LogOut size={15} /> Log out
          </button>
        </div>
      )}
    </div>
  );
}

function SidebarBody({ mobile, hasRole }: { mobile?: boolean; hasRole: (roles: string[]) => boolean }) {
  const { sidebarCollapsed, setSidebarCollapsed, toggleSidebar, setCommandOpen } = useUI();
  const navRef = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const t = setTimeout(() => {
      navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
    }, 260);
    return () => clearTimeout(t);
  }, [pathname]);

  return (
    <>
      <div className="flex h-14 shrink-0 items-center gap-2 px-3.5 rail:justify-center rail:px-0">
        <Link href="/rabs" className="flex min-w-0 flex-1 items-center gap-2.5 rail:flex-none" aria-label="RABS home">
          <BrandTile size={30} />
          <span className="min-w-0 rail:hidden">
            <span className="block font-display text-[15px] font-bold tracking-[0.14em] text-foreground leading-none">RABS</span>
            <span className="mt-1 block text-[10px] font-semibold tracking-[0.12em] uppercase text-[#A31F24] dark:text-[#D4AF37] leading-none truncate">
              Carpets &amp; Furniture
            </span>
          </span>
        </Link>
        {mobile ? (
          <IconButton label="Close menu" onClick={() => toggleSidebar(false)}>
            <X size={17} />
          </IconButton>
        ) : (
          <IconButton label="Collapse sidebar (⌘B)" onClick={() => setSidebarCollapsed(true)} className="rail:hidden">
            <PanelLeftClose size={17} />
          </IconButton>
        )}
      </div>

      <div className="shrink-0 px-3 pb-2 rail:px-0">
        <SearchTrigger
          onOpen={() => {
            if (mobile) toggleSidebar(false);
            setCommandOpen(true);
          }}
        />
      </div>

      <nav ref={navRef} aria-label="Main" className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-1 rail:px-2">
        <ModuleNavSections hasRole={hasRole} />
      </nav>

      <div className="shrink-0 space-y-1 border-t border-border/70 p-2.5">
        {!mobile && sidebarCollapsed && (
          <div className="flex justify-center">
            <IconButton label="Expand sidebar (⌘B)" onClick={() => setSidebarCollapsed(false)}>
              <PanelLeftOpen size={17} />
            </IconButton>
          </div>
        )}
        <AccountMenu onNavigate={mobile ? () => toggleSidebar(false) : undefined} />
      </div>
    </>
  );
}

/**
 * Application sidebar. Rendered once by AppShell so open groups, scroll position
 * and rail collapse state survive page navigation.
 */
export function AppSidebar() {
  const pathname = usePathname();
  const { sidebarOpen, toggleSidebar, sidebarCollapsed, setSidebarCollapsed } = useUI();
  const { session, hydrated } = useSession();
  const userRoles = session?.user?.roles || [];
  const allowedPages = useMemo(() => (hydrated ? allowedPagesFromSession(session) : null), [hydrated, session]);
  const activeSlug = activeModuleSlug(pathname);
  const [openSlug, setOpenSlug] = useState<string | null>(activeSlug);
  const [rabsCaps, setRabsCaps] = useState<string[] | null>(null);

  useEffect(() => {
    if (activeSlug) setOpenSlug(activeSlug);
  }, [activeSlug]);

  useEffect(() => {
    setSidebarCollapsed(readSidebarCollapsed());
  }, [setSidebarCollapsed]);

  useEffect(() => {
    if (!hydrated || !session?.accessToken || !session.user?.id) return;
    let cancelled = false;
    void loadRabsCaps(session.user.id).then((caps) => {
      if (!cancelled) setRabsCaps(caps);
    });
    const onMeta = (e: Event) => {
      const detail = (e as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) setRabsCaps(detail);
    };
    window.addEventListener('rabs:meta', onMeta);
    return () => {
      cancelled = true;
      window.removeEventListener('rabs:meta', onMeta);
    };
  }, [hydrated, session?.accessToken, session?.user?.id]);

  const roleCodes = useMemo(
    () =>
      userRoles
        .map((r: any) => (typeof r === 'string' ? r : r?.code || r?.name || ''))
        .map((r: string) => r.toUpperCase())
        .filter(Boolean),
    [userRoles]
  );

  const hasRole = useCallback(
    (requiredRoles: string[]) => {
      if (!hydrated) return false;
      if (roleCodes.includes('SUPER_ADMIN') || requiredRoles.some((role) => roleCodes.includes(role.toUpperCase()))) {
        return true;
      }
      const pages = session?.user?.pages;
      if (pages === null) return true;
      return Array.isArray(pages) && pages.length > 0;
    },
    [hydrated, roleCodes, session?.user?.pages]
  );

  const expandTo = useCallback(
    (slug: string) => {
      setSidebarCollapsed(false);
      setOpenSlug(slug);
    },
    [setSidebarCollapsed]
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') toggleSidebar(false);
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const t = e.target as HTMLElement | null;
        if (t?.isContentEditable) return;
        e.preventDefault();
        setSidebarCollapsed(!readSidebarCollapsed());
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [toggleSidebar, setSidebarCollapsed]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sidebarOpen]);

  useEffect(() => {
    toggleSidebar(false);
  }, [pathname, toggleSidebar]);

  const base = { allowed: allowedPages, hydrated, activeSlug, openSlug, setOpenSlug, expandTo, rabsCaps, roleCodes };

  return (
    <>
      <SidebarCtx.Provider value={{ ...base, rail: sidebarCollapsed }}>
        <aside
          className="sb-desktop fixed inset-y-0 left-0 z-40 hidden flex-col bg-canvas transition-[width] duration-200 ease-smooth lg:flex"
          style={{ width: 'var(--sidebar-w)' }}
        >
          <SidebarBody hasRole={hasRole} />
        </aside>
      </SidebarCtx.Provider>

      {sidebarOpen && (
        <SidebarCtx.Provider value={{ ...base, rail: false }}>
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={() => toggleSidebar(false)} />
            <aside className="absolute inset-y-0 left-0 flex w-[86%] max-w-[300px] animate-slide-in-left flex-col border-r border-border bg-canvas shadow-elev-3">
              <SidebarBody mobile hasRole={hasRole} />
            </aside>
          </div>
        </SidebarCtx.Provider>
      )}
    </>
  );
}

/** Legacy no-op export so any residual imports compile safely while AppShell owns the single sidebar. */
export function Sidebar() {
  return null;
}
