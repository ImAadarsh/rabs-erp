'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Header } from '@/components/header';
import { RichDataTable } from '@/components/rich-data-table';
import { useSession } from '@/hooks/use-session';
import { useRoleCheck } from '@/hooks/use-role-check';
import {
  listVisaExpiring, listComplianceAlerts, listImmigration, createImmigration,
  listEmployees, listRtwDocuments, createRtwDocument, createHrDocument,
  listEmployeeDocuments,
} from '@/lib/api';
import {
  daysUntil, employeeName, formatDate, hrApiError, isApiMissing,
  resolveDocUrl, RTW_DOC_TYPES,
  statusBadgeClass, visaRiskClass, VISA_TYPES,
} from '@/lib/hr-utils';
import { HrModal, HrField, HrModalActions, hrInputClass, hrTextareaClass } from '@/components/hr/hr-modal';
import { FileUploadField } from '@/components/file-upload-field';
import { SearchableSelect } from '@/components/searchable-select';
import { toast } from 'sonner';
import { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Clock, Eye, FileText, Pencil, Plus, ShieldCheck, Upload } from 'lucide-react';

export default function ImmigrationRtwPage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const { hasAccess } = useRoleCheck(['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN']);
  const [loading, setLoading] = useState(true);
  const [apiMissing, setApiMissing] = useState(false);
  const [immigrations, setImmigrations] = useState<any[]>([]);
  const [board, setBoard] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [rtw, setRtw] = useState<any[]>([]);
  const [withinDays, setWithinDays] = useState(90);
  const [activeTab, setActiveTab] = useState<'records' | 'board' | 'reminders' | 'documents'>('records');
  const [immOpen, setImmOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const emptyImmForm = {
    employeeId: '',
    status: 'skilled_worker',
    visaType: '',
    visaExpiry: '',
    shareCode: '',
    notes: '',
  };
  const [immForm, setImmForm] = useState(emptyImmForm);
  const emptyUploadForm = { employeeId: '', docType: 'passport', documentName: '', expiresAt: '', documentUrl: '' };
  const [uploadForm, setUploadForm] = useState(emptyUploadForm);

  const orgId = session?.user?.organizationId;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const empRes = await listEmployees({ organizationId: orgId });
      setEmployees(empRes.data || []);

      try {
        const [v, a, r, imm] = await Promise.all([
          listVisaExpiring({ organizationId: orgId, withinDays: withinDays === 9999 ? 365 : withinDays, limit: 100 }).catch(() => ({ data: [] })),
          listComplianceAlerts({ organizationId: orgId, limit: 200 }).catch(() => ({ data: [] })),
          listRtwDocuments({ limit: 200 }).catch(() => ({ data: [] })),
          listImmigration({ limit: 200 }).catch(() => ({ data: [] })),
        ]);
        setBoard(Array.isArray(v.data) ? v.data : []);
        setAlerts(a.data || []);
        setRtw(r.data || []);
        setImmigrations(Array.isArray(imm.data) ? imm.data : []);
        setApiMissing(false);
      } catch (err) {
        if (isApiMissing(err)) {
          setApiMissing(true);
          try {
            const docs = await listEmployeeDocuments({ limit: 100 });
            const withExpiry = (docs.data || [])
              .filter((d: any) => d.expiryDate)
              .map((d: any) => ({
                id: d.id,
                employee: d.employee,
                employeeId: d.employee?.id,
                visaType: d.documentType,
                visaExpiry: d.expiryDate,
                status: 'from_document',
              }));
            setBoard(withExpiry);
            setImmigrations(withExpiry);
            setRtw(docs.data || []);
          } catch {
            setBoard([]);
            setImmigrations([]);
            setRtw([]);
          }
          setAlerts([]);
        } else {
          toast.error(hrApiError(err, 'Failed to load immigration'));
        }
      }
    } catch (err) {
      toast.error(hrApiError(err, 'Failed to load'));
    } finally {
      setLoading(false);
    }
  }, [orgId, withinDays]);

  useEffect(() => {
    if (!hydrated || !hasAccess) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, hasAccess, session?.accessToken, router, load]);

  async function saveImmigration(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await createImmigration({ ...immForm, organizationId: orgId });
      toast.success(editingId ? 'Immigration record updated' : 'Immigration record created');
      setImmForm(emptyImmForm);
      setEditingId(null);
      setImmOpen(false);
      void load();
    } catch (err) {
      toast.error(isApiMissing(err) ? 'Immigration API not live yet' : hrApiError(err, 'Save failed'));
    } finally {
      setSaving(false);
    }
  }

  async function saveUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadForm.employeeId) {
      toast.error('Select an employee');
      return;
    }
    if (!uploadForm.documentUrl) {
      toast.error('File: please upload the document first');
      return;
    }
    setSaving(true);
    try {
      const documentName = uploadForm.documentName.trim()
        || decodeURIComponent(uploadForm.documentUrl.split('/').pop() || '')
        || 'RTW document';
      if (uploadForm.docType === 'contract') {
        await createHrDocument({
          employeeId: uploadForm.employeeId,
          docCategory: 'contract',
          documentName,
          documentUrl: uploadForm.documentUrl,
          expiryDate: uploadForm.expiresAt || null,
        });
      } else {
        await createRtwDocument({
          employeeId: uploadForm.employeeId,
          docType: uploadForm.docType,
          documentName,
          documentUrl: uploadForm.documentUrl,
          expiresAt: uploadForm.expiresAt || null,
        });
      }
      toast.success(uploadForm.docType === 'contract' ? 'Contract saved to Documents' : 'RTW document saved');
      setUploadOpen(false);
      void load();
    } catch (err) {
      toast.error(hrApiError(err, 'Upload failed'));
    } finally {
      setSaving(false);
    }
  }

  const immigrationColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: 'employee',
      header: 'Employee',
      cell: ({ row }) => {
        const eid = row.original.employeeId || row.original.employee?.id;
        return (
          <Link href={`/hr/employees/${eid}`} className="text-brand hover:underline font-medium">
            {row.original.employeeName || employeeName(row.original.employee || row.original)}
          </Link>
        );
      },
    },
    {
      accessorKey: 'status',
      header: 'Immigration status',
      cell: ({ row }) => (
        <span className="capitalize px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted border border-border">
          {(row.original.status || '—').replace(/_/g, ' ')}
        </span>
      ),
    },
    {
      accessorKey: 'visaType',
      header: 'Visa type',
      cell: ({ row }) => <span className="font-medium">{row.original.visaType || '—'}</span>,
    },
    {
      accessorKey: 'shareCode',
      header: 'Share code',
      cell: ({ row }) => (
        row.original.shareCode ? (
          <code className="font-mono text-xs px-2 py-0.5 rounded bg-muted border border-border text-brand">
            {row.original.shareCode}
          </code>
        ) : <span className="text-muted-foreground">—</span>
      ),
    },
    {
      accessorKey: 'visaExpiry',
      header: 'Visa expiry',
      cell: ({ row }) => {
        const exp = row.original.visaExpiry || row.original.expiryDate;
        return exp ? formatDate(exp) : <span className="text-muted-foreground">Indefinite / No expiry</span>;
      },
    },
    {
      id: 'validity',
      header: 'Validity',
      cell: ({ row }) => {
        const exp = row.original.visaExpiry || row.original.expiryDate;
        if (!exp) {
          return (
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
              Settled / RTW
            </span>
          );
        }
        const days = daysUntil(exp);
        return (
          <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${visaRiskClass(days)}`}>
            {days == null ? '—' : days < 0 ? `${Math.abs(days)}d overdue` : `${days}d left`}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const eid = row.original.employeeId || row.original.employee?.id;
        return (
          <div className="flex items-center gap-1 justify-end">
            <button
              type="button"
              title="Edit visa / RTW record"
              onClick={() => {
                setImmForm({
                  employeeId: String(eid || ''),
                  status: row.original.status || 'skilled_worker',
                  visaType: row.original.visaType || '',
                  visaExpiry: String(row.original.visaExpiry || '').slice(0, 10),
                  shareCode: row.original.shareCode || '',
                  notes: row.original.notes || '',
                });
                setEditingId(row.original.id);
                setImmOpen(true);
              }}
              className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-brand transition-colors"
            >
              <Pencil size={15} />
            </button>
            {eid && (
              <Link
                href={`/hr/employees/${eid}`}
                title="View Employee Profile"
                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-brand transition-colors"
              >
                <Eye size={15} />
              </Link>
            )}
          </div>
        );
      },
    },
  ], []);

  const displayedBoard = useMemo(() => {
    if (withinDays === 9999) {
      return immigrations
        .filter((i) => i.visaExpiry)
        .map((i) => ({
          id: i.id,
          employee: i.employee,
          employeeId: i.employeeId || i.employee?.id,
          employeeName: employeeName(i.employee),
          visaType: i.visaType || i.status,
          visaExpiry: i.visaExpiry,
          status: i.status,
        }));
    }
    return board;
  }, [withinDays, immigrations, board]);

  const columns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: 'employee',
      header: 'Employee',
      cell: ({ row }) => (
        <Link href={`/hr/employees/${row.original.employeeId || row.original.employee?.id}`} className="text-brand hover:underline font-medium">
          {row.original.employeeName || employeeName(row.original.employee || row.original)}
        </Link>
      ),
    },
    {
      accessorKey: 'visaType',
      header: 'Visa / status',
      cell: ({ row }) => <span className="capitalize">{(row.original.visaType || row.original.status || '—').replace(/_/g, ' ')}</span>,
    },
    {
      accessorKey: 'visaExpiry',
      header: 'Expiry',
      cell: ({ row }) => formatDate(row.original.visaExpiry || row.original.expiryDate),
    },
    {
      id: 'risk',
      header: 'Risk',
      cell: ({ row }) => {
        const days = daysUntil(row.original.visaExpiry || row.original.expiryDate);
        return (
          <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${visaRiskClass(days)}`}>
            {days == null ? '—' : days < 0 ? `${Math.abs(days)}d overdue` : `${days}d`}
          </span>
        );
      },
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => {
        const eid = row.original.employeeId || row.original.employee?.id;
        if (!eid) return null;
        return (
          <Link href={`/hr/employees/${eid}`} className="text-muted-foreground hover:text-brand">
            <Eye size={16} />
          </Link>
        );
      },
    },
  ], []);

  const alertColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      id: 'title',
      accessorFn: (a) => a.title || a.message || a.alertType || '',
      header: 'Reminder',
      cell: ({ row }) => (
        <div>
          <div className="font-medium">{row.original.title || row.original.alertType}</div>
          {row.original.message && <div className="text-xs text-muted-foreground mt-0.5">{row.original.message}</div>}
        </div>
      ),
    },
    {
      id: 'dueDate',
      accessorFn: (a) => a.dueDate || a.createdAt || '',
      header: 'Due',
      cell: ({ row }) => formatDate(row.original.dueDate || row.original.createdAt),
    },
    {
      id: 'severity',
      accessorFn: (a) => a.severity || '',
      header: 'Severity',
      cell: ({ row }) => (
        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${row.original.severity === 'critical' ? 'bg-red-500/10 text-red-600' : 'bg-amber-500/10 text-amber-700'}`}>
          {row.original.severity || '—'}
        </span>
      ),
    },
    {
      id: 'status',
      accessorFn: (a) => a.status || 'open',
      header: 'Status',
      cell: ({ row }) => (
        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${statusBadgeClass(row.original.status)}`}>
          {row.original.status || 'open'}
        </span>
      ),
    },
  ], []);

  const rtwColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      id: 'employee',
      accessorFn: (d) => employeeName(d.employee),
      header: 'Employee',
      cell: ({ row }) => {
        const eid = row.original.employeeId || row.original.employee?.id;
        return eid ? (
          <Link href={`/hr/employees/${eid}`} className="text-brand hover:underline">{employeeName(row.original.employee)}</Link>
        ) : employeeName(row.original.employee);
      },
    },
    {
      id: 'documentName',
      accessorFn: (d) => d.documentName || '',
      header: 'Document',
    },
    {
      id: 'docType',
      accessorFn: (d) => (d.docType || d.documentType || '').replace(/_/g, ' '),
      header: 'Type',
      cell: ({ getValue }) => <span className="capitalize">{String(getValue() || '—')}</span>,
    },
    {
      id: 'expiresAt',
      accessorFn: (d) => d.expiresAt || d.expiryDate || '',
      header: 'Expiry',
      cell: ({ row }) => formatDate(row.original.expiresAt || row.original.expiryDate),
    },
    {
      id: 'link',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        const href = resolveDocUrl(row.original.documentUrl);
        return href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="text-xs text-brand hover:underline">Open</a>
        ) : null;
      },
    },
  ], []);

  if (!hydrated || !hasAccess) {
    return (
      <div className="min-h-screen app-surface">
        <div className="app-main"><Header title="HR · Immigration & RTW" /><main className="p-6 text-muted-foreground">{!hasAccess && hydrated ? 'Access denied' : 'Loading…'}</main></div>
      </div>
    );
  }

  return (
    <div className="min-h-screen app-surface">
      <div className="flex flex-col min-w-0 app-main">
        <Header title="HR · Immigration & RTW" />
        <main className="p-6 md:p-8 space-y-6">
          {apiMissing && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-amber-700">
              <AlertTriangle size={18} className="mt-0.5 shrink-0" />
              <div className="text-sm">
                <div className="font-semibold">UK immigration endpoints not live yet</div>
                <div className="text-xs mt-0.5 opacity-80">Forms will post to <code className="font-mono">/api/hr/immigration</code> and RTW upload when deployed. Showing document expiry fallback where possible.</div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              Track Right-to-Work, visa types, Home Office share codes &amp; statutory expiries.
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => { setUploadForm(emptyUploadForm); setUploadOpen(true); }}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl border border-border bg-card text-sm font-medium hover:border-brand/40"
              >
                <Upload size={14} /> Upload RTW
              </button>
              <button
                type="button"
                onClick={() => { setImmForm(emptyImmForm); setEditingId(null); setImmOpen(true); }}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-xl bg-brand hover:bg-brand-600 text-white text-sm font-medium shadow-lg shadow-brand/20"
              >
                <Plus size={14} /> Add visa / RTW record
              </button>
            </div>
          </div>

          <div className="flex border-b border-border/50 gap-2 overflow-x-auto pb-px">
            <button
              type="button"
              onClick={() => setActiveTab('records')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'records'
                  ? 'border-brand text-brand'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
              }`}
            >
              <ShieldCheck size={16} /> Visa &amp; RTW Records
              <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold">
                {immigrations.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('board')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'board'
                  ? 'border-brand text-brand'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
              }`}
            >
              <Clock size={16} /> Visa Expiry Board
              <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold">
                {displayedBoard.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('reminders')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'reminders'
                  ? 'border-brand text-brand'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
              }`}
            >
              <AlertTriangle size={16} /> Renewal Reminders
              <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold">
                {alerts.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'documents'
                  ? 'border-brand text-brand'
                  : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
              }`}
            >
              <FileText size={16} /> RTW Documents
              <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-muted text-foreground font-semibold">
                {rtw.length}
              </span>
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center rounded-2xl border border-border bg-card animate-pulse text-sm text-muted-foreground">
              Loading immigration &amp; RTW records…
            </div>
          ) : activeTab === 'records' ? (
            <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
              <div className="px-5 py-4 border-b border-border/50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold">
                  <ShieldCheck size={16} className="text-brand" /> All Visa &amp; RTW Records
                </div>
                <span className="text-xs text-muted-foreground">
                  {immigrations.length} {immigrations.length === 1 ? 'record' : 'records'}
                </span>
              </div>
              <div className="p-4">
                {immigrations.length === 0 ? (
                  <div className="p-8 text-center text-muted-foreground text-sm">
                    No immigration records found. Click <strong>Add visa / RTW record</strong> to create one.
                  </div>
                ) : (
                  <RichDataTable columns={immigrationColumns} data={immigrations} searchPlaceholder="Search visa & RTW records…" />
                )}
              </div>
            </section>
          ) : activeTab === 'board' ? (
            <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
              <div className="px-5 py-4 border-b border-border/50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 font-semibold">
                  <Clock size={16} className="text-brand" /> Visa Expiry Compliance Board
                </div>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Within</label>
                  <select
                    className="h-9 rounded-xl border border-border/80 bg-background px-3 text-sm"
                    value={withinDays}
                    onChange={(e) => setWithinDays(Number(e.target.value))}
                  >
                    <option value={30}>30 days</option>
                    <option value={60}>60 days</option>
                    <option value={90}>90 days</option>
                    <option value={180}>180 days</option>
                    <option value={365}>1 year</option>
                    <option value={9999}>All upcoming</option>
                  </select>
                </div>
              </div>
              <div className="p-4">
                <RichDataTable columns={columns} data={displayedBoard} searchPlaceholder="Search visa board…" />
              </div>
            </section>
          ) : activeTab === 'reminders' ? (
            <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
              <div className="px-5 py-4 border-b border-border/50 font-semibold text-sm flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-500" /> Renewal Reminders
              </div>
              <div className="p-4">
                <RichDataTable columns={alertColumns} data={alerts} searchPlaceholder="Search reminders…" />
              </div>
            </section>
          ) : (
            <section className="glass-panel rounded-2xl border border-border/50 overflow-hidden">
              <div className="px-5 py-4 border-b border-border/50 font-semibold text-sm flex items-center gap-2">
                <FileText size={16} className="text-brand" /> Recent RTW / ID Documents
              </div>
              <div className="p-4">
                <RichDataTable columns={rtwColumns} data={rtw} searchPlaceholder="Search RTW documents…" />
              </div>
            </section>
          )}
        </main>
      </div>

      <HrModal
        open={immOpen}
        onClose={() => { setImmOpen(false); setEditingId(null); }}
        title={editingId ? 'Edit immigration / RTW record' : 'Add immigration record'}
        icon={ShieldCheck}
      >
        <form onSubmit={saveImmigration} className="space-y-4">
          <HrField label="Employee">
            <SearchableSelect
              value={immForm.employeeId == null ? '' : String(immForm.employeeId)}
              onChange={(v: string) => setImmForm({ ...immForm, employeeId: v })}
              options={employees.map((e) => ({ value: String(e.id), label: `${employeeName(e)}` }))}
              emptyLabel="Select…"
              required
            />
          </HrField>
          <HrField label="Immigration status">
            <select
              className={hrInputClass}
              value={immForm.status}
              onChange={(e) => setImmForm({ ...immForm, status: e.target.value })}
            >
              {VISA_TYPES.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
            </select>
          </HrField>
          <HrField label="Visa type"><input className={hrInputClass} value={immForm.visaType} onChange={(e) => setImmForm({ ...immForm, visaType: e.target.value })} placeholder="e.g. Skilled Worker, Business, Student" /></HrField>
          <HrField label="Visa expiry"><input type="date" className={hrInputClass} value={immForm.visaExpiry} onChange={(e) => setImmForm({ ...immForm, visaExpiry: e.target.value })} /></HrField>
          <HrField label="Share code"><input className={hrInputClass} value={immForm.shareCode} onChange={(e) => setImmForm({ ...immForm, shareCode: e.target.value })} placeholder="Home Office share code" /></HrField>
          <HrField label="Notes"><textarea className={hrTextareaClass} value={immForm.notes} onChange={(e) => setImmForm({ ...immForm, notes: e.target.value })} placeholder="Additional notes or check references…" /></HrField>
          <HrModalActions onCancel={() => { setImmOpen(false); setEditingId(null); }} submitLabel={editingId ? 'Update' : 'Save'} submitting={saving} />
        </form>
      </HrModal>

      <HrModal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload RTW / contract doc" icon={Upload}>
        <form onSubmit={saveUpload} className="space-y-4">
          <HrField label="Employee">
            <SearchableSelect
              value={uploadForm.employeeId == null ? '' : String(uploadForm.employeeId)}
              onChange={(v: string) => setUploadForm({ ...uploadForm, employeeId: v })}
              options={employees.map((e) => ({ value: String(e.id), label: `${employeeName(e)}` }))}
              emptyLabel="Select…"
              required
            />
          </HrField>
          <HrField label="Document type">
            <select className={hrInputClass} value={uploadForm.docType} onChange={(e) => setUploadForm({ ...uploadForm, docType: e.target.value })}>
              {RTW_DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              <option value="contract">Contract (saved to Documents)</option>
            </select>
          </HrField>
          <HrField label="Name"><input className={hrInputClass} value={uploadForm.documentName} onChange={(e) => setUploadForm({ ...uploadForm, documentName: e.target.value })} /></HrField>
          <HrField label="Expiry"><input type="date" className={hrInputClass} value={uploadForm.expiresAt} onChange={(e) => setUploadForm({ ...uploadForm, expiresAt: e.target.value })} /></HrField>
          <HrField label="File">
            <FileUploadField
              value={uploadForm.documentUrl ? [uploadForm.documentUrl] : []}
              onChange={(urls) => setUploadForm((f) => ({ ...f, documentUrl: urls[0] || '' }))}
              folder="hr/rtw"
              accept="image/*,.pdf"
              label="Upload document"
            />
          </HrField>
          <HrModalActions onCancel={() => setUploadOpen(false)} submitLabel="Upload" submitting={saving} />
        </form>
      </HrModal>
    </div>
  );
}
