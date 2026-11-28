'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/sidebar';
import { Header } from '@/components/header';
import { StatCard } from '@/components/stat-card';
import { useSession } from '@/hooks/use-session';
import { useRoleCheck } from '@/hooks/use-role-check';
import { useApiAccess } from '@/hooks/use-api-access';
import {
  listUsers,
  listRoles,
  listAuditLogs,
  listOrganizations,
  listBusinessUnits,
  listLocations,
  listApiKeys,
} from '@/lib/api';
import { Users, Shield, KeySquare, FileClock, Building2, Briefcase, MapPin, ArrowRight } from 'lucide-react';

export default function IamDashboardPage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const { hasAccess } = useRoleCheck(['ADMIN', 'SUPER_ADMIN']);
  const { can } = useApiAccess();
  const canApiKeys = can('GET', '/api/iam/api-keys');

  const [loading, setLoading] = useState(true);
  const [counts, setCounts] = useState({
    users: 0,
    activeUsers: 0,
    roles: 0,
    orgs: 0,
    bus: 0,
    locations: 0,
    apiKeys: 0,
  });
  const [recentAudits, setRecentAudits] = useState<any[]>([]);

  useEffect(() => {
    if (!hydrated || !hasAccess) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }

    (async () => {
      try {
        const [uRes, rRes, oRes, bRes, lRes, aRes, kRes] = await Promise.all([
          listUsers().catch(() => ({ data: [] })),
          listRoles().catch(() => ({ data: [] })),
          listOrganizations().catch(() => ({ data: [] })),
          listBusinessUnits().catch(() => ({ data: [] })),
          listLocations().catch(() => ({ data: [] })),
          listAuditLogs().catch(() => ({ data: [] })),
          canApiKeys ? listApiKeys().catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
        ]);

        const users = uRes.data || [];
        setCounts({
          users: users.length,
          activeUsers: users.filter((u: any) => u.status === 'active').length,
          roles: (rRes.data || []).length,
          orgs: (oRes.data || []).length,
          bus: (bRes.data || []).length,
          locations: (lRes.data || []).length,
          apiKeys: (kRes.data || []).length,
        });
        setRecentAudits((aRes.data || []).slice(0, 8));
      } finally {
        setLoading(false);
      }
    })();
  }, [hydrated, hasAccess, session?.accessToken, router, canApiKeys]);

  if (!hydrated || !hasAccess || !session?.accessToken) return null;

  return (
    <div className="min-h-screen app-surface">
      <Sidebar />
      <div className="flex flex-col lg:ml-[280px]">
        <Header title="Users & Access · Overview" />
        <main className="p-4 md:p-6 space-y-6">
          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard title="Staff Users" value={loading ? '…' : String(counts.users)} hint={`${counts.activeUsers} active`} icon={<Users size={20} />} />
            <StatCard title="Roles" value={loading ? '…' : String(counts.roles)} hint="Access profiles" icon={<Shield size={20} />} />
            <StatCard title="Organizations" value={loading ? '…' : String(counts.orgs)} hint={`${counts.bus} business units`} icon={<Building2 size={20} />} />
            <StatCard title="Locations" value={loading ? '…' : String(counts.locations)} hint={canApiKeys ? `${counts.apiKeys} API keys` : 'Showrooms & depots'} icon={<MapPin size={20} />} />
          </div>

          <section className="grid gap-4 grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
            {[
              { href: '/iam/users', label: 'Manage Staff Users', desc: 'Create accounts, assign roles, reset passwords', icon: Users },
              { href: '/iam/roles', label: 'Roles & Page Access', desc: 'Configure module & page permissions per role', icon: Shield },
              { href: '/iam/organizations', label: 'Organizations & Locations', desc: 'Company profile, business units & sites', icon: Briefcase },
              { href: '/iam/audit-logs', label: 'Audit Logs', desc: 'Review login & administrative event history', icon: FileClock },
              ...(canApiKeys ? [{ href: '/iam/api-keys', label: 'API Keys', desc: 'Manage programmatic integration keys', icon: KeySquare }] : []),
            ].map((item) => (
              <Link key={item.href} href={item.href} className="group rounded-2xl border border-border bg-card p-5 hover:border-brand/40 transition flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand mb-2">
                    <item.icon size={18} />
                  </div>
                  <div className="font-semibold group-hover:text-brand transition">{item.label}</div>
                  <div className="text-xs text-muted-foreground">{item.desc}</div>
                </div>
                <ArrowRight size={16} className="text-muted-foreground group-hover:text-brand shrink-0 mt-1" />
              </Link>
            ))}
          </section>

          <section className="rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-semibold">Recent Security & Admin Activity</h2>
              <Link href="/iam/audit-logs" className="text-xs font-semibold text-brand hover:underline">
                View all logs →
              </Link>
            </div>
            {recentAudits.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4">{loading ? 'Loading activity…' : 'No recent audit events.'}</p>
            ) : (
              <div className="divide-y divide-border text-sm">
                {recentAudits.map((log: any, idx: number) => (
                  <div key={log.id || idx} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="font-medium truncate">{log.action || 'Event'}</div>
                      <div className="text-xs text-muted-foreground truncate">
                        {log.actorEmail || log.user?.email || 'System'} {log.entityType ? `· ${log.entityType}` : ''}
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground shrink-0">
                      {log.createdAt ? new Date(log.createdAt).toLocaleString() : '—'}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
