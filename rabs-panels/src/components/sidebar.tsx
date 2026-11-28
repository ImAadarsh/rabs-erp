'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns3,
  FileCheck,
  FileClock,
  FileText,
  HardHat,
  HeartHandshake,
  Home,
  KeySquare,
  LayoutDashboard,
  LogOut,
  Mail,
  MessageSquare,
  PackageCheck,
  Percent,
  PhoneCall,
  PiggyBank,
  Plug,
  Plus,
  Settings,
  Shield,
  ShieldCheck,
  Sliders,
  Star,
  Target,
  TrendingUp,
  User as UserIcon,
  UserCheck,
  Users,
  Wallet,
  Webhook,
  X,
} from 'lucide-react';
import { clearSession } from '@/lib/auth';
import { useSession } from '@/hooks/use-session';
import { useUI } from '@/lib/ui';
import { allowedPagesFromSession, canAccessPath, type AllowedPages } from '@/lib/page-access';
import { rabs, type RabsMeta } from '@/lib/rabs-api';

type NavItemDef = {
  href: string;
  label: string;
  icon: ReactNode;
  roles?: string[];
  rabsCap?: string;
  exact?: boolean;
};

type NavGroupDef = {
  id: string;
  label: string;
  items: NavItemDef[];
};

let cachedCapsUserId: string | null = null;
let cachedCapsPromise: Promise<string[] | null> | null = null;

function loadRabsCaps(userId: string): Promise<string[] | null> {
  if (cachedCapsPromise && cachedCapsUserId === userId) return cachedCapsPromise;
  cachedCapsUserId = userId;
  cachedCapsPromise = rabs
    .get<RabsMeta>('/meta')
    .then((m) => m?.me?.permissions ?? null)
    .catch(() => null);
  return cachedCapsPromise;
}

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'rabs',
    label: 'RABS App',
    items: [
      { href: '/rabs', label: 'Dashboard', icon: <Home size={17} />, exact: true },
      { href: '/rabs/jobs', label: 'Jobs & Pipeline', icon: <Briefcase size={17} /> },
      { href: '/rabs/new', label: 'New Enquiry', icon: <Plus size={17} />, rabsCap: 'customers' },
      { href: '/rabs/diary', label: 'Diary & Visits', icon: <CalendarDays size={17} />, rabsCap: 'appointments' },
      { href: '/rabs/work', label: 'My Work', icon: <HardHat size={17} />, rabsCap: 'fieldwork' },
      { href: '/rabs/customers', label: 'RABS Customers', icon: <Users size={17} />, rabsCap: 'customers' },
      { href: '/rabs/reports', label: 'Reports', icon: <BarChart3 size={17} />, rabsCap: 'reports' },
      { href: '/rabs/admin', label: 'RABS Admin', icon: <Sliders size={17} />, rabsCap: 'admin' },
    ],
  },
  {
    id: 'crm',
    label: 'CRM & Leads',
    items: [
      { href: '/crm/dashboard', label: 'CRM Overview', icon: <LayoutDashboard size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'], exact: true },
      { href: '/crm/leads', label: 'Leads', icon: <Target size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/crm/accounts', label: 'Accounts', icon: <Building2 size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/crm/pipeline', label: 'Pipeline & Deals', icon: <Columns3 size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/crm/forecast', label: 'Forecast', icon: <TrendingUp size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/crm/activities', label: 'Activities', icon: <PhoneCall size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/crm/tickets', label: 'Support Tickets', icon: <MessageSquare size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE', 'SALES_REP'] },
      { href: '/crm/canned-responses', label: 'Canned Responses', icon: <FileText size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE'] },
      { href: '/crm/customer-tiers', label: 'Customer Tiers', icon: <Star size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/marketing/email-campaigns', label: 'Email Campaigns', icon: <Mail size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
      { href: '/marketing/segments', label: 'Lead Segments', icon: <Percent size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
      { href: '/marketing/email-connectors', label: 'Email Connectors', icon: <Plug size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
      { href: '/crm/integrations', label: 'Lead Webhooks', icon: <Activity size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
    ],
  },
  {
    id: 'hr',
    label: 'HR & Payroll',
    items: [
      { href: '/hr/dashboard', label: 'HR Overview', icon: <LayoutDashboard size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE'], exact: true },
      { href: '/hr/employees', label: 'Employees', icon: <Users size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/immigration', label: 'Immigration & RTW', icon: <ShieldCheck size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/leave', label: 'Leave', icon: <Calendar size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/attendance', label: 'Attendance', icon: <Clock size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/payroll', label: 'Payroll', icon: <Wallet size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'FINANCE', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/pension', label: 'Pension', icon: <PiggyBank size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/documents', label: 'Documents', icon: <FileCheck size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/recruitment', label: 'Recruitment', icon: <PackageCheck size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/onboarding', label: 'Onboarding', icon: <UserCheck size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { href: '/hr/self-service', label: 'Self-service', icon: <HeartHandshake size={17} /> },
      { href: '/hr/reports', label: 'HR Reports', icon: <BarChart3 size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE'] },
    ],
  },
  {
    id: 'users',
    label: 'Users & Customers',
    items: [
      { href: '/orders/customers', label: 'Customers Directory', icon: <Users size={17} />, roles: ['ADMIN', 'SUPER_ADMIN', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { href: '/iam/dashboard', label: 'Access Overview', icon: <LayoutDashboard size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'], exact: true },
      { href: '/iam/users', label: 'Staff Users', icon: <UserIcon size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/iam/roles', label: 'Roles & Permissions', icon: <Shield size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/iam/audit-logs', label: 'Audit Logs', icon: <FileClock size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    items: [
      { href: '/system/settings', label: 'Settings Hub', icon: <Settings size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/iam/organizations', label: 'Organization & Sites', icon: <Building2 size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/crm/settings/pipelines', label: 'CRM Pipelines', icon: <Columns3 size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/system/templates', label: 'Templates', icon: <FileText size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/system/webhooks', label: 'Webhooks', icon: <Webhook size={17} />, roles: ['ADMIN', 'SUPER_ADMIN'] },
      { href: '/iam/api-keys', label: 'API Keys', icon: <KeySquare size={17} />, roles: ['SUPER_ADMIN'] },
    ],
  },
];

function isItemActive(pathname: string, item: NavItemDef): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function groupForPath(pathname: string): string {
  if (pathname.startsWith('/rabs')) return 'rabs';
  if (pathname.startsWith('/crm/settings/pipelines') || pathname.startsWith('/system') || pathname.startsWith('/iam/organizations') || pathname.startsWith('/iam/api-keys')) return 'settings';
  if (pathname.startsWith('/crm') || pathname.startsWith('/marketing')) return 'crm';
  if (pathname.startsWith('/hr')) return 'hr';
  if (pathname.startsWith('/iam') || pathname.startsWith('/orders/customers')) return 'users';
  return 'rabs';
}

export function Sidebar({ rabsCaps }: { rabsCaps?: string[] | null }) {
  const pathname = usePathname() || '/rabs';
  const router = useRouter();
  const { sidebarOpen, toggleSidebar } = useUI();
  const { session, hydrated } = useSession();

  const [fetchedCaps, setFetchedCaps] = useState<string[] | null>(null);
  const effectiveCaps = rabsCaps !== undefined ? rabsCaps : fetchedCaps;

  useEffect(() => {
    if (rabsCaps !== undefined || !hydrated || !session?.accessToken || !session.user?.id) return;
    let cancelled = false;
    void loadRabsCaps(session.user.id).then((caps) => {
      if (!cancelled) setFetchedCaps(caps);
    });
    return () => {
      cancelled = true;
    };
  }, [rabsCaps, hydrated, session?.accessToken, session?.user?.id]);

  const roleCodes = useMemo(() => {
    const raw = session?.user?.roles || [];
    return raw
      .map((r: any) => (typeof r === 'string' ? r : r?.code || r?.name || ''))
      .map((r: string) => r.toUpperCase())
      .filter(Boolean);
  }, [session?.user?.roles]);

  const allowedPages: AllowedPages = useMemo(
    () => (hydrated ? allowedPagesFromSession(session) : null),
    [hydrated, session]
  );

  const visibleGroups = useMemo(() => {
    const isSuperAdmin = roleCodes.includes('SUPER_ADMIN');
    return NAV_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!hydrated) return false;
        if (item.rabsCap) {
          if (effectiveCaps && !effectiveCaps.includes(item.rabsCap)) return false;
          if (!effectiveCaps && !isSuperAdmin && !roleCodes.includes('ADMIN')) return false;
        }
        if (item.roles && !isSuperAdmin && !item.roles.some((r) => roleCodes.includes(r.toUpperCase()))) {
          return false;
        }
        if (!item.href.startsWith('/rabs') && !canAccessPath(item.href, allowedPages)) {
          return false;
        }
        return true;
      }),
    })).filter((g) => g.items.length > 0);
  }, [hydrated, roleCodes, effectiveCaps, allowedPages]);

  const activeGroupId = groupForPath(pathname);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    rabs: true,
    [activeGroupId]: true,
  });

  useEffect(() => {
    setOpenGroups((prev) => ({ ...prev, [activeGroupId]: true }));
  }, [activeGroupId]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') toggleSidebar(false);
    }
    document.addEventListener('keydown', onKey);
    if (sidebarOpen) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = prev;
        document.removeEventListener('keydown', onKey);
      };
    }
    return () => document.removeEventListener('keydown', onKey);
  }, [sidebarOpen, toggleSidebar]);

  useEffect(() => {
    toggleSidebar(false);
  }, [pathname, toggleSidebar]);

  function toggleGroup(id: string) {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function doLogout() {
    cachedCapsUserId = null;
    cachedCapsPromise = null;
    clearSession();
    router.replace('/login');
  }

  const displayName =
    [session?.user?.firstName, session?.user?.lastName].filter(Boolean).join(' ') ||
    session?.user?.email?.split('@')[0] ||
    'User';

  const navBody = (onNavigate?: () => void) => (
    <div className="flex flex-col h-full relative overflow-hidden">
      {/* Ambient RABS crimson + gold top highlight */}
      <div
        className="pointer-events-none absolute -top-20 -left-16 h-48 w-48 rounded-full opacity-25 blur-2xl"
        style={{ background: 'radial-gradient(closest-side, #A31F24, transparent)' }}
      />
      <div
        className="pointer-events-none absolute bottom-12 -right-16 h-40 w-40 rounded-full opacity-15 blur-2xl"
        style={{ background: 'radial-gradient(closest-side, #D4AF37, transparent)' }}
      />

      {/* Brand header */}
      <div className="relative flex items-center justify-between gap-2 px-4 pt-4 pb-3.5">
        <Link href="/rabs" onClick={onNavigate} className="flex items-center gap-3 min-w-0 group">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/rabs-circle.png"
            alt="RABS"
            className="h-11 w-11 rounded-full object-cover shrink-0 ring-2 ring-[#D4AF37] shadow-[0_0_18px_rgba(212,175,55,0.28)] group-hover:scale-105 transition"
          />
          <div className="min-w-0 leading-tight">
            <div className="font-heading text-base font-bold tracking-[0.18em] text-white">RABS</div>
            <div className="text-[9px] font-semibold tracking-[0.2em] text-[#D4AF37] truncate">
              CARPETS &amp; FURNITURE
            </div>
          </div>
        </Link>
        {onNavigate && (
          <button
            type="button"
            className="lg:hidden p-2 -mr-1 rounded-xl text-white/70 hover:text-white hover:bg-white/10"
            onClick={onNavigate}
            aria-label="Close menu"
          >
            <X size={20} />
          </button>
        )}
      </div>

      <div className="mx-4 h-px bg-gradient-to-r from-[#A31F24]/60 via-[#D4AF37]/50 to-transparent mb-2" />

      {/* Navigation groups */}
      <nav className="relative flex-1 overflow-y-auto px-3 py-2 space-y-2 scrollbar-none">
        {visibleGroups.map((group) => {
          const isOpen = !!openGroups[group.id];
          const hasActive = group.items.some((it) => isItemActive(pathname, it));
          return (
            <div key={group.id} className="space-y-1">
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                className={clsx(
                  'w-full flex items-center justify-between px-3 py-2 rounded-xl text-[11px] font-bold uppercase tracking-[0.16em] transition',
                  hasActive ? 'text-[#D4AF37]' : 'text-white/55 hover:text-white/85 hover:bg-white/5'
                )}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={clsx(
                      'h-1.5 w-1.5 rounded-full',
                      hasActive ? 'bg-[#D4AF37]' : 'bg-[#A31F24]'
                    )}
                  />
                  {group.label}
                </span>
                {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              </button>

              {isOpen && (
                <div className="space-y-0.5 pl-1">
                  {group.items.map((item) => {
                    const active = isItemActive(pathname, item);
                    return (
                      <Link
                        key={`${group.id}-${item.href}`}
                        href={item.href}
                        onClick={onNavigate}
                        className={clsx(
                          'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all',
                          active
                            ? 'bg-[#A31F24] text-white shadow-[0_6px_18px_rgba(163,31,36,0.4)] border border-[#D4AF37]/45 font-semibold'
                            : 'text-white/70 hover:text-white hover:bg-white/[0.07]'
                        )}
                      >
                        <span className={clsx('shrink-0', active ? 'text-[#D4AF37]' : 'text-white/60')}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Signed-in user footer */}
      <div className="relative border-t border-white/10 p-3 bg-black/25 space-y-1.5">
        <Link
          href="/profile"
          onClick={onNavigate}
          className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-white/[0.07] transition"
        >
          <div className="h-9 w-9 rounded-full bg-[#A31F24] text-white border border-[#D4AF37]/60 flex items-center justify-center font-bold text-sm shrink-0">
            {displayName.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white truncate">{displayName}</div>
            <div className="text-[10px] font-medium text-[#D4AF37] truncate">
              {roleCodes.join(' · ') || 'STAFF'}
            </div>
          </div>
        </Link>
        <button
          type="button"
          onClick={doLogout}
          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-white/70 hover:text-white hover:bg-[#A31F24]/25 transition"
        >
          <LogOut size={15} />
          <span>Sign out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex fixed left-0 top-0 h-screen w-[280px] bg-[#140F10] text-white border-r border-[#D4AF37]/20 flex-col shadow-[4px_0_24px_rgba(0,0,0,0.45)] z-50">
        {navBody()}
      </aside>

      {/* Mobile & tablet drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            onClick={() => toggleSidebar(false)}
          />
          <aside className="relative w-[280px] max-w-[85vw] bg-[#140F10] text-white h-full border-r border-[#D4AF37]/25 shadow-2xl">
            {navBody(() => toggleSidebar(false))}
          </aside>
        </div>
      )}
    </>
  );
}
