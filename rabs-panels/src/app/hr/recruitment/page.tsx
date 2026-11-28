'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Header } from '@/components/header';
import { RichDataTable } from '@/components/rich-data-table';
import { useSession } from '@/hooks/use-session';
import { useRoleCheck } from '@/hooks/use-role-check';
import {
  listJobPostings, createJobPosting, updateJobPosting,
  listApplicants, createApplicant, updateApplicant,
} from '@/lib/api';
import { APPLICANT_STAGES, formatDate, hrApiError, isApiMissing, resolveDocUrl, statusBadgeClass } from '@/lib/hr-utils';
import { HrModal, HrField, HrModalActions, hrInputClass, hrTextareaClass } from '@/components/hr/hr-modal';
import { SearchableSelect } from '@/components/searchable-select';
import { toast } from 'sonner';
import {
  AlertTriangle, Briefcase, ExternalLink, Eye, FileText, Mail, Phone, Plus, Users, X,
} from 'lucide-react';

const EMPTY_JOB = {
  title: '',
  department: '',
  location: 'UK',
  employmentType: 'full_time',
  status: 'open',
  description: '',
};

const EMPTY_APPLICANT = {
  jobPostingId: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  stage: 'applied',
  notes: '',
};

export default function RecruitmentPage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const { hasAccess } = useRoleCheck(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN']);
  const [loading, setLoading] = useState(true);
  const [apiMissing, setApiMissing] = useState(false);
  const [jobs, setJobs] = useState<any[]>([]);
  const [applicants, setApplicants] = useState<any[]>([]);
  const [selectedJob, setSelectedJob] = useState<string | null>(null);
  const [jobOpen, setJobOpen] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [viewApplicant, setViewApplicant] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [jobForm, setJobForm] = useState(EMPTY_JOB);
  const [appForm, setAppForm] = useState(EMPTY_APPLICANT);

  const orgId = session?.user?.organizationId;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [j, a] = await Promise.all([
        listJobPostings({ organizationId: orgId, limit: 200 }),
        listApplicants({ organizationId: orgId, limit: 200 }),
      ]);
      setJobs(j.data || []);
      setApplicants(a.data || []);
      setApiMissing(false);
    } catch (err) {
      if (isApiMissing(err)) {
        setApiMissing(true);
        setJobs([]);
        setApplicants([]);
      } else {
        toast.error(hrApiError(err, 'Failed to load recruitment'));
      }
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    if (!hydrated || !hasAccess) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, hasAccess, session?.accessToken, router, load]);

  function openApplicant(jobPostingId?: string | null) {
    setAppForm({ ...EMPTY_APPLICANT, jobPostingId: jobPostingId || '' });
    setAppOpen(true);
  }

  function openJob() {
    setJobForm(EMPTY_JOB);
    setJobOpen(true);
  }

  async function saveJob(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createJobPosting({
        ...jobForm,
        department: jobForm.department || null,
        location: jobForm.location || null,
        description: jobForm.description || null,
        organizationId: orgId,
      });
      toast.success('Job posting created');
      setJobOpen(false);
      void load();
    } catch (err) {
      toast.error(isApiMissing(err) ? 'Recruitment API not live yet' : hrApiError(err, 'Save failed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveApplicant(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createApplicant({
        ...appForm,
        email: appForm.email || null,
        phone: appForm.phone || null,
        notes: appForm.notes || null,
        organizationId: orgId,
      });
      toast.success('Applicant added');
      setAppOpen(false);
      void load();
    } catch (err) {
      toast.error(isApiMissing(err) ? 'Applicants API not live yet' : hrApiError(err, 'Save failed'));
    } finally {
      setSaving(false);
    }
  }

  const moveStage = useCallback(async (id: string, stage: string) => {
    try {
      await updateApplicant(id, { stage });
      toast.success('Stage updated');
      setApplicants((list) => list.map((a) => (a.id === id ? { ...a, stage } : a)));
      setViewApplicant((curr: any) => (curr && curr.id === id ? { ...curr, stage } : curr));
    } catch (err) {
      toast.error(hrApiError(err, 'Update failed'));
    }
  }, []);

  const closeJob = useCallback(async (id: string) => {
    try {
      await updateJobPosting(id, { status: 'closed' });
      toast.success('Job closed');
      setJobs((list) => list.map((j) => (j.id === id ? { ...j, status: 'closed' } : j)));
    } catch (err) {
      toast.error(hrApiError(err, 'Update failed'));
    }
  }, []);

  const applicantCount = useMemo(() => {
    const m: Record<string, number> = {};
    for (const a of applicants) {
      const k = String(a.jobPostingId || a.jobPosting?.id || '');
      m[k] = (m[k] || 0) + 1;
    }
    return m;
  }, [applicants]);

  const visibleApplicants = useMemo(
    () => (selectedJob ? applicants.filter((a) => String(a.jobPostingId || a.jobPosting?.id) === selectedJob) : applicants),
    [applicants, selectedJob],
  );

  const jobColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      id: 'title',
      accessorFn: (j) => j.title || '',
      header: 'Title',
      cell: ({ row }) => (
        <Link href={`/hr/recruitment/jobs/${row.original.id}`} className="text-brand hover:underline font-semibold">
          {row.original.title}
        </Link>
      ),
    },
    { id: 'department', accessorFn: (j) => j.department || '', header: 'Department', cell: ({ getValue }) => String(getValue() || '—') },
    { id: 'location', accessorFn: (j) => j.location || '', header: 'Location', cell: ({ getValue }) => String(getValue() || '—') },
    {
      id: 'employmentType',
      accessorFn: (j) => (j.employmentType || '').replace(/_/g, ' '),
      header: 'Type',
      cell: ({ getValue }) => <span className="capitalize">{String(getValue() || '—')}</span>,
    },
    {
      id: 'applicants',
      accessorFn: (j) => applicantCount[String(j.id)] || 0,
      header: 'Applicants',
      cell: ({ getValue }) => <span className="font-bold text-brand">{String(getValue())}</span>,
    },
    {
      id: 'status',
      accessorFn: (j) => j.status || '',
      header: 'Status',
      cell: ({ row }) => (
        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${statusBadgeClass(row.original.status)}`}>
          {row.original.status}
        </span>
      ),
    },
    { id: 'createdAt', accessorFn: (j) => j.postedAt || j.createdAt || '', header: 'Posted', cell: ({ row }) => formatDate(row.original.postedAt || row.original.createdAt) },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <Link href={`/hr/recruitment/jobs/${row.original.id}`} className="p-1.5 rounded-lg text-muted-foreground hover:text-brand hover:bg-muted" title="Open job">
            <Eye size={16} />
          </Link>
          <button
            type="button"
            onClick={() => setSelectedJob(String(row.original.id) === selectedJob ? null : String(row.original.id))}
            className="text-xs text-muted-foreground hover:text-brand"
          >
            {String(row.original.id) === selectedJob ? 'Show all applicants' : 'Filter applicants'}
          </button>
          {row.original.status === 'open' && (
            <button type="button" className="text-xs text-muted-foreground hover:text-red-600" onClick={() => void closeJob(row.original.id)}>
              Close
            </button>
          )}
        </div>
      ),
    },
  ], [applicantCount, selectedJob, closeJob]);

  const applicantColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      id: 'name',
      accessorFn: (a) => [a.firstName, a.lastName].filter(Boolean).join(' ') || a.name || '',
      header: 'Applicant Name',
      cell: ({ row, getValue }) => (
        <button
          type="button"
          onClick={() => setViewApplicant(row.original)}
          className="font-semibold text-foreground hover:text-brand hover:underline text-left block"
        >
          {String(getValue() || '—')}
        </button>
      ),
    },
    { id: 'email', accessorFn: (a) => a.email || '', header: 'Email', cell: ({ getValue }) => String(getValue() || '—') },
    { id: 'phone', accessorFn: (a) => a.phone || '', header: 'Phone', cell: ({ getValue }) => String(getValue() || '—') },
    {
      id: 'job',
      accessorFn: (a) => a.jobPosting?.title || '',
      header: 'Applied Role',
      cell: ({ row }) => {
        const jid = row.original.jobPostingId || row.original.jobPosting?.id;
        return jid ? (
          <Link href={`/hr/recruitment/jobs/${jid}`} className="text-brand hover:underline font-medium">
            {row.original.jobPosting?.title || `Job #${jid}`}
          </Link>
        ) : '—';
      },
    },
    {
      id: 'cv',
      header: 'Resume / CV',
      cell: ({ row }) => {
        const cv = resolveDocUrl(row.original.cvUrl);
        return cv ? (
          <a
            href={cv}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs text-brand font-semibold hover:underline bg-brand/10 hover:bg-brand/20 px-2.5 py-1 rounded-lg transition-colors"
          >
            <FileText size={13} /> View CV <ExternalLink size={10} />
          </a>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        );
      },
    },
    {
      id: 'stage',
      accessorFn: (a) => a.stage || '',
      header: 'Stage',
      cell: ({ row }) => (
        <select
          className="h-8 rounded-lg border border-border/80 bg-background px-2 text-xs font-medium"
          value={row.original.stage || 'applied'}
          onChange={(e) => void moveStage(row.original.id, e.target.value)}
        >
          {APPLICANT_STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          {row.original.stage === 'withdrawn' && <option value="withdrawn">Withdrawn</option>}
        </select>
      ),
    },
    { id: 'createdAt', accessorFn: (a) => a.createdAt || '', header: 'Applied Date', cell: ({ row }) => formatDate(row.original.createdAt) },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => setViewApplicant(row.original)}
          className="p-1.5 rounded-lg border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground"
          title="View candidate details"
        >
          <Eye size={15} />
        </button>
      ),
    },
  ], [moveStage]);

  const selectedJobTitle = selectedJob ? jobs.find((j) => String(j.id) === selectedJob)?.title : null;

  return (
    <div className="min-h-screen app-surface">
      <div className="flex flex-col min-w-0 app-main">
        <Header title="HR · Recruitment & Hiring" />
        <main className="p-6 md:p-8 space-y-6">
          {apiMissing && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-amber-700">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div className="text-sm">
                <div className="font-semibold">Recruitment API not deployed yet</div>
                <div className="text-xs mt-0.5 opacity-80">Waiting on <code className="font-mono">/api/hr/job-postings</code> and applicants.</div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" onClick={() => openApplicant(selectedJob)} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-medium">
              <Users size={14} /> Add applicant
            </button>
            <button type="button" onClick={openJob} className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-brand hover:bg-brand-600 text-white text-sm font-medium shadow-lg shadow-brand/20">
              <Plus size={14} /> Create job
            </button>
          </div>

          <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
            <div className="px-5 py-4 border-b border-border/50 font-semibold flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Briefcase size={16} className="text-brand" /> Job Postings ({jobs.length})
              </div>
              <div className="text-xs text-muted-foreground">Filter applicants or open a posting</div>
            </div>
            <div className="p-4">
              {loading ? (
                <div className="text-sm text-muted-foreground">Loading job postings…</div>
              ) : (
                <RichDataTable columns={jobColumns} data={jobs} searchPlaceholder="Search jobs…" />
              )}
            </div>
          </section>

          <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
            <div className="px-5 py-4 border-b border-border/50 font-semibold flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users size={16} className="text-brand" /> Job Applicants ({visibleApplicants.length})
                {selectedJobTitle && (
                  <button type="button" onClick={() => setSelectedJob(null)} className="ml-2 inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-brand/15 text-brand">
                    Filtered by: {selectedJobTitle} <X size={12} />
                  </button>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                Click applicant name to view full profile &amp; notes
              </div>
            </div>
            <div className="p-4">
              {loading ? (
                <div className="text-sm text-muted-foreground">Loading applicants…</div>
              ) : (
                <RichDataTable columns={applicantColumns} data={visibleApplicants} searchPlaceholder="Search applicants by name, email, role…" />
              )}
            </div>
          </section>
        </main>
      </div>

      <HrModal open={jobOpen} onClose={() => setJobOpen(false)} title="Post a new job" icon={Briefcase}>
        <form onSubmit={saveJob} className="space-y-4">
          <HrField label="Job Title *"><input className={hrInputClass} required value={jobForm.title} onChange={(e) => setJobForm({ ...jobForm, title: e.target.value })} placeholder="e.g. Senior Estimator" /></HrField>
          <div className="grid grid-cols-2 gap-3">
            <HrField label="Department"><input className={hrInputClass} value={jobForm.department} onChange={(e) => setJobForm({ ...jobForm, department: e.target.value })} placeholder="e.g. Sales & Surveying" /></HrField>
            <HrField label="Location"><input className={hrInputClass} value={jobForm.location} onChange={(e) => setJobForm({ ...jobForm, location: e.target.value })} placeholder="e.g. London, UK / Hybrid" /></HrField>
          </div>
          <HrField label="Employment type">
            <select className={hrInputClass} value={jobForm.employmentType} onChange={(e) => setJobForm({ ...jobForm, employmentType: e.target.value })}>
              <option value="full_time">Full time</option>
              <option value="part_time">Part time</option>
              <option value="contract">Contract</option>
              <option value="temporary">Temporary</option>
            </select>
          </HrField>
          <HrField label="Job Description & Requirements"><textarea rows={4} className={hrTextareaClass} value={jobForm.description} onChange={(e) => setJobForm({ ...jobForm, description: e.target.value })} placeholder="Describe role responsibilities and requirements…" /></HrField>
          <HrModalActions onCancel={() => setJobOpen(false)} submitLabel="Publish Job" submitting={saving} />
        </form>
      </HrModal>

      <HrModal open={appOpen} onClose={() => setAppOpen(false)} title="Add candidate" icon={Users}>
        <form onSubmit={saveApplicant} className="space-y-4">
          <HrField label="Select Job Posting *">
            <SearchableSelect
              value={appForm.jobPostingId == null ? '' : String(appForm.jobPostingId)}
              onChange={(v: string) => setAppForm({ ...appForm, jobPostingId: v })}
              options={jobs.map((j) => ({ value: String(j.id), label: `${j.title}` }))}
              emptyLabel="Select a job…"
              required
            />
          </HrField>
          <div className="grid grid-cols-2 gap-3">
            <HrField label="First name *"><input className={hrInputClass} required value={appForm.firstName} onChange={(e) => setAppForm({ ...appForm, firstName: e.target.value })} /></HrField>
            <HrField label="Last name *"><input className={hrInputClass} required value={appForm.lastName} onChange={(e) => setAppForm({ ...appForm, lastName: e.target.value })} /></HrField>
          </div>
          <HrField label="Email address *"><input type="email" autoComplete="off" className={hrInputClass} required value={appForm.email} onChange={(e) => setAppForm({ ...appForm, email: e.target.value })} /></HrField>
          <HrField label="Phone number"><input className={hrInputClass} value={appForm.phone} onChange={(e) => setAppForm({ ...appForm, phone: e.target.value })} /></HrField>
          <HrField label="Stage">
            <select className={hrInputClass} value={appForm.stage} onChange={(e) => setAppForm({ ...appForm, stage: e.target.value })}>
              {APPLICANT_STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </HrField>
          <HrField label="Notes"><textarea className={hrTextareaClass} value={appForm.notes} onChange={(e) => setAppForm({ ...appForm, notes: e.target.value })} /></HrField>
          <HrModalActions onCancel={() => setAppOpen(false)} submitLabel="Add Candidate" submitting={saving} />
        </form>
      </HrModal>

      {viewApplicant && (
        <HrModal
          open={Boolean(viewApplicant)}
          onClose={() => setViewApplicant(null)}
          title="Candidate Profile & Documents"
          icon={Users}
        >
          <div className="space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-border/40">
              <div>
                <h3 className="text-xl font-bold">
                  {[viewApplicant.firstName, viewApplicant.lastName].filter(Boolean).join(' ') || 'Applicant'}
                </h3>
                <div className="text-xs text-muted-foreground mt-0.5 flex flex-wrap items-center gap-2">
                  <span>Applied for: <strong>{viewApplicant.jobPosting?.title || 'Open Position'}</strong></span>
                  <span>•</span>
                  <span>{formatDate(viewApplicant.createdAt)}</span>
                </div>
              </div>
              <span className={`text-xs font-bold uppercase px-3 py-1 rounded-full ${statusBadgeClass(viewApplicant.stage || 'applied')}`}>
                {viewApplicant.stage || 'applied'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              <div className="p-3.5 rounded-xl border border-border/40 bg-card">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Mail size={13} className="text-brand" /> Email
                </div>
                <div className="mt-1 font-medium">{viewApplicant.email || '—'}</div>
              </div>
              <div className="p-3.5 rounded-xl border border-border/40 bg-card">
                <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Phone size={13} className="text-brand" /> Phone
                </div>
                <div className="mt-1 font-medium">{viewApplicant.phone || '—'}</div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <FileText size={14} className="text-brand" /> Submitted Documents &amp; Resume
              </div>
              {resolveDocUrl(viewApplicant.cvUrl) ? (
                <div className="p-4 rounded-xl border border-brand/30 bg-brand/5 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-brand/15 text-brand flex items-center justify-center font-bold">
                      <FileText size={20} />
                    </div>
                    <div>
                      <div className="text-sm font-semibold">Candidate Resume / CV</div>
                      <div className="text-xs text-muted-foreground truncate max-w-[260px]">
                        {String(viewApplicant.cvUrl).split('/').pop() || 'Resume Document'}
                      </div>
                    </div>
                  </div>
                  <a
                    href={resolveDocUrl(viewApplicant.cvUrl)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-brand hover:bg-brand-600 text-white text-xs font-bold shadow-sm transition-all"
                  >
                    View / Download <ExternalLink size={12} />
                  </a>
                </div>
              ) : (
                <div className="p-4 rounded-xl border border-border/40 text-xs text-muted-foreground text-center">
                  No resume document URL attached to this application.
                </div>
              )}
            </div>

            {viewApplicant.notes && (
              <div className="space-y-1.5">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Applicant Notes &amp; Details
                </div>
                <div className="p-3.5 rounded-xl bg-muted/40 border border-border/30 text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                  {viewApplicant.notes}
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-border/40 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setViewApplicant(null)}
                className="h-10 px-4 rounded-xl border border-border bg-card text-xs font-medium"
              >
                Close
              </button>
              <Link href="/hr/employees" className="text-xs font-semibold text-brand hover:underline">
                Create employee in HR →
              </Link>
            </div>
          </div>
        </HrModal>
      )}
    </div>
  );
}
