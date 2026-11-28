'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ColumnDef } from '@tanstack/react-table';
import { RichDataTable } from '@/components/rich-data-table';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Header } from '@/components/header';
import { StatCard } from '@/components/stat-card';
import { useSession } from '@/hooks/use-session';
import { getCrmForecast, listCrmPipelines } from '@/lib/api';
import { crmApiError, formatMoney } from '@/lib/crm-utils';
import { toast } from 'sonner';
import { TrendingUp, AlertCircle, Columns3 } from 'lucide-react';
import { SearchableSelect } from '@/components/searchable-select';

export default function CrmForecastPage() {
  const router = useRouter();
  const { session, hydrated } = useSession();
  const [data, setData] = useState<any>(null);
  const [pipelines, setPipelines] = useState<any[]>([]);
  const [pipelineId, setPipelineId] = useState('');
  const [loading, setLoading] = useState(true);
  const [apiMissing, setApiMissing] = useState(false);

  const orgId = session?.user?.organizationId;

  const load = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [fc, pipes] = await Promise.all([
        getCrmForecast({
          organizationId: orgId,
          pipelineId: pipelineId || undefined,
        }),
        listCrmPipelines({ organizationId: orgId }).catch(() => ({ data: [] })),
      ]);
      setData(fc.data);
      setPipelines(pipes.data || []);
      setApiMissing(false);
    } catch (err: any) {
      if (err?.response?.status === 404) {
        setApiMissing(true);
        setData(null);
      } else {
        toast.error(crmApiError(err, 'Failed to load forecast'));
      }
    } finally {
      setLoading(false);
    }
  }, [orgId, pipelineId]);

  useEffect(() => {
    if (!hydrated) return;
    if (!session?.accessToken) {
      router.replace('/login');
      return;
    }
    void load();
  }, [hydrated, session?.accessToken, router, load]);

  const currency = data?.currency || 'GBP';
  const maxMonth = Math.max(1, ...(data?.byMonth || []).map((m: any) => Number(m.weighted) || 0));

  const ownerColumns = useMemo<ColumnDef<any>[]>(() => [
    { accessorKey: 'ownerName', header: 'Owner', cell: (i) => <span className="font-medium">{String(i.getValue() || 'Unassigned')}</span> },
    { accessorKey: 'count', header: 'Deals', cell: (i) => Number(i.getValue() || 0) },
    {
      id: 'amount',
      accessorFn: (r) => Number(r.amount) || 0,
      header: 'Pipeline',
      cell: (i) => formatMoney(i.getValue() as number, currency),
    },
    {
      id: 'weighted',
      accessorFn: (r) => Number(r.weighted) || 0,
      header: 'Weighted',
      cell: (i) => formatMoney(i.getValue() as number, currency),
    },
  ], [currency]);

  const dealColumns = useMemo<ColumnDef<any>[]>(() => [
    {
      accessorKey: 'name',
      header: 'Deal',
      cell: (i) => (
        <Link href={`/crm/deals/${i.row.original.id}`} className="font-medium hover:text-brand">
          {String(i.getValue() || '—')}
        </Link>
      ),
    },
    { accessorKey: 'stageName', header: 'Stage', cell: (i) => <span className="text-muted-foreground">{String(i.getValue() || '—')}</span> },
    {
      id: 'amount',
      accessorFn: (r) => Number(r.amount) || 0,
      header: 'Amount',
      cell: (i) => formatMoney(i.getValue() as number, i.row.original.currency || currency),
    },
    {
      id: 'probability',
      accessorFn: (r) => Number(r.probability) || 0,
      header: 'Prob.',
      cell: (i) => (
        <>
          {String(i.getValue())}%
          <span className="text-[10px] text-muted-foreground ml-1">({i.row.original.probabilitySource})</span>
        </>
      ),
    },
    {
      id: 'weighted',
      accessorFn: (r) => Number(r.weighted) || 0,
      header: 'Weighted',
      cell: (i) => formatMoney(i.getValue() as number, i.row.original.currency || currency),
    },
    { accessorKey: 'expectedClose', header: 'Close', cell: (i) => <span className="text-muted-foreground">{String(i.getValue() || '—')}</span> },
  ], [currency]);

  return (
    <div className="min-h-screen app-surface">
      <div className="flex flex-col min-w-0 app-main">
        <Header title="Sales Forecast" />
        <main className="p-6 md:p-8 space-y-6">
          {apiMissing && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-amber-700 dark:text-amber-400 text-sm">
              <AlertCircle size={18} className="mt-0.5 shrink-0" />
              <div>
                <div className="font-semibold">Forecast API not ready</div>
                <div className="text-xs mt-0.5 opacity-80">Waiting on <code className="font-mono">/api/crm/forecast</code>.</div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-sm text-muted-foreground">Pipeline</label>
            <SearchableSelect value={pipelineId == null ? '' : String(pipelineId)} onChange={(v: string) => setPipelineId(v)} options={pipelines.map((p) => ({ value: String(p.id), label: `${p.name}` }))} emptyLabel="All pipelines" className="min-w-[200px]" />
          </div>

          <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Open pipeline"
              value={loading ? '…' : formatMoney(data?.totalPipeline, currency)}
              hint={`${data?.dealCount ?? 0} open deals`}
              icon={<Columns3 size={20} />}
            />
            <StatCard
              title="Weighted forecast"
              value={loading ? '…' : formatMoney(data?.weightedForecast, currency)}
              hint="Amount × probability"
              icon={<TrendingUp size={20} />}
            />
            <StatCard
              title="By stage"
              value={loading ? '…' : String(data?.byStage?.length ?? 0)}
              hint="Active stages"
              icon={<TrendingUp size={20} />}
            />
            <StatCard
              title="Owners"
              value={loading ? '…' : String(data?.byOwner?.length ?? 0)}
              hint="With open deals"
              icon={<TrendingUp size={20} />}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="glass-panel rounded-2xl border border-border/50 p-6">
              <h2 className="text-sm font-semibold mb-4">By expected close month</h2>
              {!data?.byMonth?.length && !loading && (
                <p className="text-sm text-muted-foreground italic">No open deals in range.</p>
              )}
              <ul className="space-y-3">
                {(data?.byMonth || []).map((m: any) => (
                  <li key={m.month}>
                    <div className="flex justify-between text-sm mb-1">
                      <span className="font-medium">{m.month}</span>
                      <span className="text-muted-foreground">
                        {formatMoney(m.weighted, currency)} · {m.count} deals
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${Math.max(4, (Number(m.weighted) / maxMonth) * 100)}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            </section>

            <section className="glass-panel rounded-2xl border border-border/50 p-6">
              <h2 className="text-sm font-semibold mb-4">By stage</h2>
              <ul className="divide-y divide-border/50">
                {(data?.byStage || []).map((s: any) => (
                  <li key={s.stageId} className="py-2.5 flex justify-between text-sm gap-3">
                    <span className="font-medium">{s.stageName}</span>
                    <span className="text-muted-foreground text-right">
                      {formatMoney(s.amount, currency)} → {formatMoney(s.weighted, currency)}
                    </span>
                  </li>
                ))}
                {!data?.byStage?.length && !loading && (
                  <li className="text-sm text-muted-foreground italic py-4">No stage data.</li>
                )}
              </ul>
            </section>

            <section className="lg:col-span-2 space-y-3">
              <h2 className="text-sm font-semibold">By owner</h2>
              <RichDataTable data={data?.byOwner || []} columns={ownerColumns} />
            </section>

            <section className="lg:col-span-2 space-y-3">
              <h2 className="text-sm font-semibold">Open deals</h2>
              <RichDataTable data={data?.deals || []} columns={dealColumns} />
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
