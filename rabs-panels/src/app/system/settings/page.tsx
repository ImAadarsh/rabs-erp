'use client';

import Link from 'next/link';
import { Sidebar } from '@/components/sidebar';
import { Header } from '@/components/header';
import { useRoleCheck } from '@/hooks/use-role-check';
import { Settings, Building2, Columns3, Users, Shield, Mail, Webhook, FileText, ArrowRight } from 'lucide-react';

const SETTINGS_SECTIONS = [
  {
    href: '/rabs/admin',
    title: 'RABS App Settings & Catalogue',
    description: 'Company letterhead, VAT & deposit rules, photo rules, room categories, accessories, status colours, notifications, time slots & reminders.',
    icon: Settings,
    accent: true,
  },
  {
    href: '/iam/organizations',
    title: 'Organization & Locations',
    description: 'Manage organization legal details, logo, business units, showrooms and depot locations.',
    icon: Building2,
  },
  {
    href: '/crm/settings/pipelines',
    title: 'CRM Pipelines & Deal Stages',
    description: 'Configure sales pipelines, deal stage probabilities and lead workflow stages.',
    icon: Columns3,
  },
  {
    href: '/iam/users',
    title: 'Staff Users & Access',
    description: 'Invite staff, assign roles/locations, and reset passwords.',
    icon: Users,
  },
  {
    href: '/iam/roles',
    title: 'Roles & Page Permissions',
    description: 'Control which modules and panel pages each role can view and manage.',
    icon: Shield,
  },
  {
    href: '/marketing/email-connectors',
    title: 'Email Connectors',
    description: 'Configure SMTP / email senders used for CRM campaigns and customer outreach.',
    icon: Mail,
  },
  {
    href: '/system/templates',
    title: 'Message Templates',
    description: 'Manage system communication templates.',
    icon: FileText,
  },
  {
    href: '/system/webhooks',
    title: 'System Webhooks',
    description: 'Manage outbound event webhooks.',
    icon: Webhook,
  },
];

export default function SystemSettingsPage() {
  const { hasAccess, hydrated } = useRoleCheck(['ADMIN', 'SUPER_ADMIN']);
  if (!hydrated || !hasAccess) return null;

  return (
    <div className="min-h-screen app-surface">
      <Sidebar />
      <div className="flex flex-col min-w-0 lg:ml-[280px]">
        <Header title="Settings" />
        <main className="flex-1 p-4 md:p-6 space-y-6 max-w-6xl">
          <div className="rounded-2xl border border-[#D4AF37]/30 bg-gradient-to-r from-[#A31F24]/10 via-card to-[#D4AF37]/10 p-6 flex items-center gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/rabs-circle.png" alt="RABS" className="h-14 w-14 rounded-full ring-2 ring-[#D4AF37] shrink-0" />
            <div>
              <h2 className="text-xl font-bold tracking-tight">RABS Carpets &amp; Furniture Settings</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Configure organization details, RABS workflow defaults, CRM pipelines, staff permissions and email connectors.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SETTINGS_SECTIONS.map((s) => (
              <Link
                key={s.href}
                href={s.href}
                className={`group rounded-2xl border p-5 transition flex items-start justify-between gap-4 ${
                  s.accent
                    ? 'border-brand/40 bg-brand/[0.04] hover:bg-brand/[0.08]'
                    : 'border-border bg-card hover:border-brand/40'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
                    <s.icon size={18} />
                  </div>
                  <h3 className="font-semibold text-base group-hover:text-brand transition">{s.title}</h3>
                  <p className="text-sm text-muted-foreground leading-relaxed">{s.description}</p>
                </div>
                <ArrowRight size={18} className="text-muted-foreground group-hover:text-brand shrink-0 mt-1" />
              </Link>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
