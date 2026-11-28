'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Header } from '@/components/header';
import { useSession } from '@/hooks/use-session';
import {
  getHrMe,
  updateHrMe,
  listHrMeLeaveRequests,
  createHrMeLeaveRequest,
  getHrMeLeaveBalances,
  listHrMePayslips,
  getHrMeTaxDocuments,
  listHrMeDocuments,
  getHrMeImmigration,
  getHrMePension,
  getHrMeOnboarding,
  getHrMeAttendance,
} from '@/lib/api';
import {
  employeeName, formatDate, formatMoney, hrApiError, isApiMissing,
  LEAVE_TYPES, resolveDocUrl, statusBadgeClass,
} from '@/lib/hr-utils';
import { HrModal, HrField, HrModalActions, hrInputClass, hrTextareaClass } from '@/components/hr/hr-modal';
import { toast } from 'sonner';
import {
  AlertTriangle,
  Briefcase,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Circle,
  Clock,
  ExternalLink,
  FileText,
  Hash,
  MapPin,
  PiggyBank,
  Receipt,
  ShieldCheck,
  User,
  Wallet,
} from 'lucide-react';

export default function SelfServicePage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const [loading, setLoading] = useState(true);
  const [apiMissing, setApiMissing] = useState(false);
  const [me, setMe] = useState<any>(null);
  const [leave, setLeave] = useState<any[]>([]);
  const [leaveBalances, setLeaveBalances] = useState<any[]>([]);
  const [payslips, setPayslips] = useState<any[]>([]);
  const [taxDocs, setTaxDocs] = useState<any[]>([]);
  const [docs, setDocs] = useState<any[]>([]);
  const [immigration, setImmigration] = useState<any>(null);
  const [pension, setPension] = useState<any>(null);
  const [onboarding, setOnboarding] = useState<any[]>([]);
  const [attendance, setAttendance] = useState<any[]>([]);
  const [tab, setTab] = useState<
    'profile' | 'immigration' | 'pension' | 'onboarding' | 'attendance' | 'leave' | 'payslips' | 'tax' | 'documents'
  >('profile');
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [leaveForm, setLeaveForm] = useState({
    leaveType: 'vacation',
    startDate: '',
    endDate: '',
    totalDays: 1,
    reason: '',
  });

  const [profileForm, setProfileForm] = useState({
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    postalCode: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    emergencyContactRelationship: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      try {
        const res = await getHrMe();
        setMe(res.data);
        setApiMissing(false);

        const [l, bal, p, td, d, imm, pen, onb, att] = await Promise.all([
          listHrMeLeaveRequests().catch(() => ({ data: [] })),
          getHrMeLeaveBalances().catch(() => ({ data: [] })),
          listHrMePayslips().catch(() => ({ data: [] })),
          getHrMeTaxDocuments().catch(() => ({ data: [] })),
          listHrMeDocuments().catch(() => ({ data: [] })),
          getHrMeImmigration().catch(() => ({ data: null })),
          getHrMePension().catch(() => ({ data: null })),
          getHrMeOnboarding().catch(() => ({ data: [] })),
          getHrMeAttendance().catch(() => ({ data: [] })),
        ]);

        setLeave(l.data || []);
        setLeaveBalances(bal.data || []);
        setPayslips(p.data || []);
        setTaxDocs(td.data || []);
        setDocs(d.data || []);
        setImmigration(imm.data || null);
        setPension(pen.data || null);
        setOnboarding(onb.data || []);
        setAttendance(att.data || []);
      } catch (err) {
        if (!isApiMissing(err)) throw err;
        setApiMissing(true);
        setMe(null);
        setLeave([]);
        setLeaveBalances([]);
        setPayslips([]);
        setTaxDocs([]);
        setDocs([]);
        setImmigration(null);
        setPension(null);
        setOnboarding([]);
        setAttendance([]);
      }
    } catch (err) {
      toast.error(hrApiError(err, 'Failed to load self-service'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, session?.accessToken, router, load]);

  useEffect(() => {
    if (leaveForm.startDate && leaveForm.endDate) {
      const start = new Date(leaveForm.startDate);
      const end = new Date(leaveForm.endDate);
      const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
      setLeaveForm((f) => ({ ...f, totalDays: days }));
    }
  }, [leaveForm.startDate, leaveForm.endDate]);

  async function saveLeave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createHrMeLeaveRequest(leaveForm);
      toast.success('Leave request submitted');
      setLeaveOpen(false);
      void load();
    } catch (err) {
      toast.error(hrApiError(err, 'Request failed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await updateHrMe(profileForm);
      toast.success('Profile details updated');
      setEditOpen(false);
      void load();
    } catch (err) {
      toast.error(isApiMissing(err) ? 'Self-service update API not live yet' : hrApiError(err, 'Update failed'));
    } finally {
      setSaving(false);
    }
  }

  function openEdit() {
    setProfileForm({
      phone: me?.phone || '',
      addressLine1: me?.addressLine1 || '',
      addressLine2: me?.addressLine2 || '',
      city: me?.city || '',
      postalCode: me?.postalCode || '',
      emergencyContactName: me?.emergencyContactName || '',
      emergencyContactPhone: me?.emergencyContactPhone || '',
      emergencyContactRelationship: me?.emergencyContactRelationship || '',
    });
    setEditOpen(true);
  }

  const completedTasks = onboarding.filter((t) => Boolean(t.isDone)).length;
  const totalTasks = onboarding.length;
  const onboardingPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return (
    <div className="min-h-screen app-surface">
      <div className="flex flex-col min-w-0 app-main">
        <Header title="HR · Self-service" />
        <main className="p-6 md:p-8 space-y-6">
          {apiMissing && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-amber-700">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div className="text-sm">
                <div className="font-semibold">Employee self-service profile not linked</div>
                <div className="text-xs mt-0.5 opacity-80">
                  No employee record is currently linked to <code className="font-mono">{session?.user?.email}</code>.
                </div>
              </div>
            </div>
          )}

          {loading && <div className="text-muted-foreground">Loading employee portal…</div>}

          {!loading && !me && (
            <div className="glass-panel rounded-2xl border border-border/50 p-10 text-center">
              <User className="mx-auto text-brand mb-3" size={28} />
              <h2 className="font-semibold text-lg">No employee profile linked</h2>
              <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                Ask your HR administrator to link your user account ({session?.user?.email}) to an employee record to access self-service features.
              </p>
            </div>
          )}

          {me && (
            <>
              {/* Profile banner & quick actions */}
              <div className="glass-panel rounded-2xl border border-border/50 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-brand to-amber-500 text-white flex items-center justify-center font-bold text-xl shadow-md shadow-brand/20">
                    {(me.firstName?.[0] || 'E') + (me.lastName?.[0] || '')}
                  </div>
                  <div>
                    <h1 className="text-xl font-bold flex items-center gap-2">
                      {employeeName(me)}
                      <span className={`text-[11px] font-semibold uppercase px-2 py-0.5 rounded-full ${statusBadgeClass(me.status || me.employmentStatus || 'active')}`}>
                        {(me.status || me.employmentStatus || 'active').replace(/_/g, ' ')}
                      </span>
                    </h1>
                    <div className="text-sm text-muted-foreground mt-0.5 flex flex-wrap items-center gap-2">
                      <span>#{me.employeeNumber}</span>
                      <span>•</span>
                      <span>{me.jobTitle || 'Team Member'}</span>
                      {me.department && (
                        <>
                          <span>•</span>
                          <span>{me.department}</span>
                        </>
                      )}
                      <span>•</span>
                      <span>{me.email || session?.user?.email}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setLeaveOpen(true)}
                    className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-brand hover:bg-brand-600 text-white text-sm font-medium shadow-lg shadow-brand/20"
                  >
                    <Calendar size={14} /> Request leave
                  </button>
                  <button
                    type="button"
                    onClick={openEdit}
                    className="h-10 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-medium transition-colors"
                  >
                    Update details
                  </button>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="flex flex-wrap gap-2 border-b border-border/40 pb-3">
                {([
                  ['profile', 'My Profile', User],
                  ['immigration', 'Visa & Right to Work', ShieldCheck],
                  ['pension', 'Workplace Pension', PiggyBank],
                  ['onboarding', `Onboarding (${completedTasks}/${totalTasks})`, CheckSquare],
                  ['attendance', `Attendance (${attendance.length})`, Clock],
                  ['leave', `Leave (${leave.length})`, Calendar],
                  ['payslips', `Payslips (${payslips.length})`, Wallet],
                  ['tax', `Tax Docs (${taxDocs.length})`, Receipt],
                  ['documents', `Documents (${docs.length})`, FileText],
                ] as const).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`inline-flex items-center gap-2 h-10 px-4 rounded-xl text-sm font-medium transition-colors ${
                      tab === id
                        ? 'bg-brand text-white shadow-md shadow-brand/20'
                        : 'bg-muted/70 hover:bg-muted text-foreground'
                    }`}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>

              {/* TAB 1: Profile */}
              {tab === 'profile' && (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="glass-panel rounded-2xl border border-border/50 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        <Briefcase size={14} className="text-brand" /> Employment Details
                      </div>
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Job Title</span>
                          <span className="font-medium">{me.jobTitle || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Department</span>
                          <span className="font-medium">{me.department || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Type</span>
                          <span className="font-medium capitalize">{(me.employmentType || 'full_time').replace(/_/g, ' ')}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Hire Date</span>
                          <span className="font-medium">{formatDate(me.hireDate)}</span>
                        </div>
                      </div>
                    </div>

                    <div className="glass-panel rounded-2xl border border-border/50 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        <Hash size={14} className="text-brand" /> Tax &amp; Payroll Identifiers
                      </div>
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Employee No.</span>
                          <span className="font-mono font-medium">{me.employeeNumber || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">National Insurance</span>
                          <span className="font-mono font-medium">{me.niNumber || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Tax Code</span>
                          <span className="font-mono font-medium">{me.taxCode || '1257L'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="glass-panel rounded-2xl border border-border/50 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        <MapPin size={14} className="text-brand" /> Contact &amp; Emergency
                      </div>
                      <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Phone</span>
                          <span className="font-medium">{me.phone || '—'}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Address</span>
                          <span className="font-medium text-right max-w-[200px] truncate">
                            {[me.addressLine1, me.addressLine2, me.city, me.postalCode].filter(Boolean).join(', ') || '—'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Emergency</span>
                          <span className="font-medium text-right max-w-[200px] truncate">
                            {[me.emergencyContactName, me.emergencyContactPhone].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button type="button" onClick={openEdit} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-medium">
                      Edit Contact &amp; Address
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: Visa & Right to Work */}
              {tab === 'immigration' && (
                <div className="space-y-6">
                  {immigration ? (
                    <div className="glass-panel rounded-2xl border border-border/50 p-6 space-y-6">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/40 pb-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-semibold">
                            <ShieldCheck size={22} />
                          </div>
                          <div>
                            <h2 className="text-lg font-semibold flex items-center gap-2">
                              {immigration.visaType ? String(immigration.visaType).replace(/_/g, ' ').toUpperCase() : 'Visa / RTW Record'}
                              <span className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full ${statusBadgeClass(immigration.status || 'valid')}`}>
                                {(immigration.status || 'Valid').replace(/_/g, ' ')}
                              </span>
                            </h2>
                            <p className="text-xs text-muted-foreground">Verified by HR Compliance</p>
                          </div>
                        </div>

                        {immigration.visaExpiry && (
                          <div className="text-right">
                            <div className="text-xs text-muted-foreground">Expiry Date</div>
                            <div className="text-sm font-bold text-foreground">{formatDate(immigration.visaExpiry)}</div>
                          </div>
                        )}
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="glass-panel rounded-xl border border-border/40 p-4">
                          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Share Code</div>
                          <div className="mt-1 font-mono text-sm font-bold text-brand">{immigration.shareCode || '—'}</div>
                        </div>
                        <div className="glass-panel rounded-xl border border-border/40 p-4">
                          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Visa Type</div>
                          <div className="mt-1 text-sm font-medium capitalize">
                            {(immigration.visaType || immigration.status || '—').replace(/_/g, ' ')}
                          </div>
                        </div>
                        <div className="glass-panel rounded-xl border border-border/40 p-4">
                          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Visa Number</div>
                          <div className="mt-1 font-mono text-sm font-medium">{immigration.visaNumber || '—'}</div>
                        </div>
                        <div className="glass-panel rounded-xl border border-border/40 p-4">
                          <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">RTW Check Verified</div>
                          <div className="mt-1 text-sm font-medium">
                            {immigration.rightToWorkCheckedAt ? formatDate(immigration.rightToWorkCheckedAt) : immigration.rightToWorkVerified ? 'Verified' : 'Pending Verification'}
                          </div>
                        </div>
                      </div>

                      {immigration.notes && (
                        <div className="p-4 rounded-xl bg-muted/40 border border-border/30 text-sm">
                          <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground block mb-1">HR Compliance Notes</span>
                          {immigration.notes}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="glass-panel rounded-2xl border border-border/50 p-8 text-center">
                      <ShieldCheck className="mx-auto text-muted-foreground mb-3" size={32} />
                      <h3 className="font-semibold text-base">No Right to Work / Visa Record on File</h3>
                      <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
                        Your employer has not recorded any UK visa or immigration sponsorship details yet. Contact HR if needed.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: Workplace Pension */}
              {tab === 'pension' && (
                <div className="space-y-6">
                  {pension ? (
                    <div className="glass-panel rounded-2xl border border-border/50 p-6 space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-brand/10 text-brand flex items-center justify-center">
                          <PiggyBank size={22} />
                        </div>
                        <div>
                          <h2 className="text-lg font-semibold">{pension.schemeName || 'Workplace pension'}</h2>
                          <p className="text-xs text-muted-foreground">
                            {pension.enrolled ? 'Enrolled' : pension.eligible ? 'Eligible' : 'Not eligible'}
                            {pension.enrolmentDate ? ` · since ${formatDate(pension.enrolmentDate)}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div className="rounded-xl border border-border/40 p-3 text-sm">
                          <div className="text-[11px] uppercase text-muted-foreground">Employee %</div>
                          <div className="font-semibold">{pension.contributionPct != null ? `${pension.contributionPct}%` : '—'}</div>
                        </div>
                        <div className="rounded-xl border border-border/40 p-3 text-sm">
                          <div className="text-[11px] uppercase text-muted-foreground">Employer %</div>
                          <div className="font-semibold">{pension.employerContributionPct != null ? `${pension.employerContributionPct}%` : '—'}</div>
                        </div>
                        <div className="rounded-xl border border-border/40 p-3 text-sm">
                          <div className="text-[11px] uppercase text-muted-foreground">Enrolment Date</div>
                          <div className="font-semibold">{pension.enrolmentDate ? formatDate(pension.enrolmentDate) : '—'}</div>
                        </div>
                      </div>
                      {pension.optOutDate && (
                        <p className="text-xs text-muted-foreground">Opt-out date: {formatDate(pension.optOutDate)}</p>
                      )}
                      {pension.notes && (
                        <p className="text-xs text-muted-foreground">{pension.notes}</p>
                      )}
                    </div>
                  ) : (
                    <div className="glass-panel rounded-2xl border border-border/50 p-8 text-center text-sm text-muted-foreground">
                      No workplace pension record on file yet. Contact HR if you expected enrolment details.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: Onboarding Checklist (Read-only in self-service) */}
              {tab === 'onboarding' && (
                <div className="space-y-6">
                  <div className="glass-panel rounded-2xl border border-border/50 p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold">New Starter Onboarding Checklist</h2>
                        <p className="text-sm text-muted-foreground mt-0.5">
                          Track your onboarding tasks assigned by HR.
                        </p>
                      </div>
                      <div className="text-right">
                        <div className="text-2xl font-black text-brand">{onboardingPct}%</div>
                        <div className="text-xs text-muted-foreground">{completedTasks} of {totalTasks} tasks completed</div>
                      </div>
                    </div>

                    <div className="w-full bg-muted rounded-full h-3 overflow-hidden">
                      <div
                        className="bg-gradient-to-r from-brand to-amber-500 h-3 rounded-full transition-all duration-500"
                        style={{ width: `${onboardingPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden divide-y divide-border/30">
                    {onboarding.length === 0 ? (
                      <div className="p-8 text-center text-sm text-muted-foreground">
                        No onboarding tasks assigned yet.
                      </div>
                    ) : (
                      onboarding.map((task: any) => {
                        const isDone = Boolean(task.isDone);
                        return (
                          <div
                            key={task.id}
                            className={`p-4 md:p-5 flex items-center justify-between gap-4 transition-colors ${isDone ? 'bg-muted/10' : 'bg-card'}`}
                          >
                            <div className="flex items-start gap-3.5">
                              <span className={`mt-0.5 ${isDone ? 'text-emerald-500' : 'text-muted-foreground'}`}>
                                {isDone ? <CheckCircle2 size={20} className="fill-emerald-500/20" /> : <Circle size={20} />}
                              </span>
                              <div>
                                <div className={`text-sm font-semibold ${isDone ? 'line-through text-muted-foreground' : 'text-foreground'}`}>
                                  {task.itemLabel}
                                </div>
                                <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-2">
                                  {task.dueDate && <span>Due: {formatDate(task.dueDate)}</span>}
                                  {isDone && task.completedAt && (
                                    <>
                                      <span>•</span>
                                      <span className="text-emerald-600 font-medium">Completed on {formatDate(task.completedAt)}</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <span
                              className={`text-[11px] font-bold uppercase px-2.5 py-1 rounded-full shrink-0 ${
                                isDone ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'
                              }`}
                            >
                              {isDone ? 'Completed' : 'Pending'}
                            </span>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 5: Attendance Logs */}
              {tab === 'attendance' && (
                <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
                  <div className="px-5 py-4 border-b border-border/40 font-semibold text-sm flex items-center justify-between">
                    <span>Recent Attendance Logs</span>
                    <span className="text-xs text-muted-foreground font-normal">{attendance.length} record(s)</span>
                  </div>
                  {attendance.length === 0 ? (
                    <div className="p-8 text-center text-sm text-muted-foreground">No attendance records found yet.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="bg-muted/40 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          <tr>
                            <th className="px-5 py-3">Date</th>
                            <th className="px-5 py-3">Clock In</th>
                            <th className="px-5 py-3">Clock Out</th>
                            <th className="px-5 py-3">Hours</th>
                            <th className="px-5 py-3">Status</th>
                            <th className="px-5 py-3">Notes</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/20">
                          {attendance.map((a: any) => (
                            <tr key={a.id} className="hover:bg-muted/20">
                              <td className="px-5 py-3.5 font-medium">{formatDate(a.workDate)}</td>
                              <td className="px-5 py-3.5 font-mono">{a.clockIn?.slice(0, 5) || '—'}</td>
                              <td className="px-5 py-3.5 font-mono">{a.clockOut?.slice(0, 5) || '—'}</td>
                              <td className="px-5 py-3.5 font-semibold text-foreground">
                                {a.hoursWorked != null ? `${a.hoursWorked} hrs` : '—'}
                              </td>
                              <td className="px-5 py-3.5">
                                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${statusBadgeClass(a.status || 'present')}`}>
                                  {a.status || 'present'}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-xs text-muted-foreground max-w-xs truncate">
                                {a.notes || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 6: Leave */}
              {tab === 'leave' && (
                <div className="space-y-4">
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setLeaveOpen(true)}
                      className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-brand hover:bg-brand-600 text-white text-sm font-medium shadow-md shadow-brand/20"
                    >
                      <Calendar size={14} /> Request leave
                    </button>
                  </div>
                  {leaveBalances.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      {leaveBalances.map((b: any, i: number) => (
                        <div key={b.policyId || b.leaveType || i} className="glass-panel rounded-xl border border-border/40 p-4 text-sm">
                          <div className="text-xs font-semibold capitalize text-muted-foreground">
                            {b.policyName || String(b.leaveType || 'Annual').replace(/_/g, ' ')}
                          </div>
                          <div className="mt-1 text-xl font-bold text-brand">
                            {b.remainingDays ?? '—'} <span className="text-xs font-normal text-muted-foreground">days left</span>
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            Entitled {b.entitledDays ?? b.entitlementDays ?? '—'} · Used {b.usedDays ?? 0} · Pending {b.pendingDays ?? 0}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
                    {leave.length === 0 && (
                      <div className="p-8 text-center">
                        <p className="text-sm text-muted-foreground mb-3">No leave requests recorded yet.</p>
                        <button
                          type="button"
                          onClick={() => setLeaveOpen(true)}
                          className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-brand text-white text-sm font-medium"
                        >
                          Request leave
                        </button>
                      </div>
                    )}
                    {leave.map((r: any) => (
                      <div key={r.id} className="px-5 py-3.5 border-b border-border/30 last:border-0 flex justify-between items-center text-sm">
                        <div>
                          <div className="font-medium capitalize">{(r.leaveType || '').replace(/_/g, ' ')} ({r.totalDays} day{Number(r.totalDays) > 1 ? 's' : ''})</div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(r.startDate)} → {formatDate(r.endDate)} {r.reason && `· "${r.reason}"`}
                          </div>
                        </div>
                        <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${statusBadgeClass(r.status)}`}>
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 7: Payslips */}
              {tab === 'payslips' && (
                <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
                  {payslips.length === 0 && <div className="p-8 text-center text-sm text-muted-foreground">No payslips available yet.</div>}
                  {payslips.map((p: any) => {
                    const href = resolveDocUrl(p.payslipUrl);
                    return (
                      <div key={p.id} className="px-5 py-3.5 border-b border-border/30 last:border-0 flex justify-between items-center text-sm">
                        <div>
                          <div className="font-medium">
                            {p.periodLabel || (p.payPeriodStart && p.payPeriodEnd ? `${formatDate(p.payPeriodStart)} – ${formatDate(p.payPeriodEnd)}` : formatDate(p.payDate) || 'Payslip')}
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">Gross Pay: {formatMoney(p.grossPay)}</div>
                        </div>
                        <div className="text-right">
                          <div className="font-bold text-brand">{formatMoney(p.netPay)}</div>
                          {href && (
                            <a href={href} className="text-xs text-brand hover:underline inline-flex items-center gap-1 mt-0.5" target="_blank" rel="noreferrer">
                              View Payslip <ExternalLink size={11} />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TAB 8: Tax Documents (P45 / P60 / P11D) */}
              {tab === 'tax' && (
                <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
                  {taxDocs.length === 0 && <div className="p-8 text-center text-sm text-muted-foreground">No P45, P60, or P11D tax documents available yet.</div>}
                  {taxDocs.map((d: any) => {
                    const href = resolveDocUrl(d.documentUrl);
                    return (
                      <div key={d.id} className="px-5 py-3.5 border-b border-border/30 last:border-0 flex justify-between items-center text-sm">
                        <div>
                          <div className="font-medium">{d.docType} · Tax Year {d.taxYear}</div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {d.issuedAt ? `Issued ${formatDate(d.issuedAt)}` : formatDate(d.createdAt)} {d.notes ? `· ${d.notes}` : ''}
                          </div>
                        </div>
                        {href && (
                          <a href={href} className="inline-flex items-center gap-1 text-xs text-brand font-semibold hover:underline" target="_blank" rel="noreferrer">
                            Open <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* TAB 9: Documents */}
              {tab === 'documents' && (
                <div className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
                  {docs.length === 0 && <div className="p-8 text-center text-sm text-muted-foreground">No documents uploaded yet.</div>}
                  {docs.map((d: any) => {
                    const href = resolveDocUrl(d.documentUrl);
                    return (
                      <div key={d.id} className="px-5 py-3.5 border-b border-border/30 last:border-0 flex justify-between items-center text-sm">
                        <div>
                          <div className="font-medium">{d.documentName}</div>
                          <div className="text-xs text-muted-foreground capitalize mt-0.5">
                            {(d.docCategory || d.documentType || 'document').replace(/_/g, ' ')} {d.expiryDate ? `· Expiry: ${formatDate(d.expiryDate)}` : ''}
                          </div>
                        </div>
                        {href && (
                          <a href={href} className="inline-flex items-center gap-1 text-xs text-brand font-semibold hover:underline" target="_blank" rel="noreferrer">
                            Open <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {/* Leave Request Modal */}
      <HrModal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Request leave" icon={Calendar}>
        <form onSubmit={saveLeave} className="space-y-4">
          <HrField label="Type">
            <select className={hrInputClass} value={leaveForm.leaveType} onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}>
              {LEAVE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </HrField>
          <div className="grid grid-cols-2 gap-3">
            <HrField label="Start"><input type="date" className={hrInputClass} required value={leaveForm.startDate} onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })} /></HrField>
            <HrField label="End"><input type="date" className={hrInputClass} required value={leaveForm.endDate} onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })} /></HrField>
          </div>
          <HrField label="Days"><input type="number" step="0.5" className={hrInputClass} value={leaveForm.totalDays} onChange={(e) => setLeaveForm({ ...leaveForm, totalDays: Number(e.target.value) })} /></HrField>
          <HrField label="Reason"><textarea className={hrTextareaClass} value={leaveForm.reason} onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })} /></HrField>
          <HrModalActions onCancel={() => setLeaveOpen(false)} submitLabel="Submit Request" submitting={saving} />
        </form>
      </HrModal>

      {/* Profile Edit Modal */}
      <HrModal open={editOpen} onClose={() => setEditOpen(false)} title="Update contact & address details" icon={User}>
        <form onSubmit={saveProfile} className="space-y-4">
          <HrField label="Phone number"><input className={hrInputClass} value={profileForm.phone} onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })} /></HrField>
          <HrField label="Address Line 1"><input className={hrInputClass} value={profileForm.addressLine1} onChange={(e) => setProfileForm({ ...profileForm, addressLine1: e.target.value })} /></HrField>
          <HrField label="Address Line 2"><input className={hrInputClass} value={profileForm.addressLine2} onChange={(e) => setProfileForm({ ...profileForm, addressLine2: e.target.value })} /></HrField>
          <div className="grid grid-cols-2 gap-3">
            <HrField label="City"><input className={hrInputClass} value={profileForm.city} onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })} /></HrField>
            <HrField label="Postcode"><input className={hrInputClass} value={profileForm.postalCode} onChange={(e) => setProfileForm({ ...profileForm, postalCode: e.target.value })} /></HrField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <HrField label="Emergency contact name"><input className={hrInputClass} value={profileForm.emergencyContactName} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactName: e.target.value })} /></HrField>
            <HrField label="Emergency phone"><input className={hrInputClass} value={profileForm.emergencyContactPhone} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactPhone: e.target.value })} /></HrField>
          </div>
          <HrField label="Relationship"><input className={hrInputClass} placeholder="e.g. Spouse, Parent, Sibling" value={profileForm.emergencyContactRelationship} onChange={(e) => setProfileForm({ ...profileForm, emergencyContactRelationship: e.target.value })} /></HrField>
          <HrModalActions onCancel={() => setEditOpen(false)} submitLabel="Save Details" submitting={saving} />
        </form>
      </HrModal>
    </div>
  );
}
