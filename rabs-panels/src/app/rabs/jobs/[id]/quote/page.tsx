/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, Printer, Plus, Trash2, RefreshCw, Send, Save, CheckCircle2, Copy, XCircle, Layers, Search } from 'lucide-react';
import { useAreaUnit, useRabs } from '@/components/rabs/shell';
import { Btn, Card, Field, Modal, Row, Spinner, StatusBadge, inputCls, textareaCls } from '@/components/rabs/ui';
import { AcceptModal, ConvertModal } from '@/components/rabs/job-modals';
import { SendDocModal } from '@/components/rabs/job-extra-modals';
import { rabs, errMsg, gbp, num, fmtDate, areaBoth, UNIT_LABEL, type AreaUnit } from '@/lib/rabs-api';

const LINE_LABEL: Record<string, string> = { product: 'Product', accessory: 'Accessory', labour: 'Fitting', custom: 'Extra', delivery: 'Delivery' };

export default function QuotePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { can } = useRabs();
  const defaultUnit = useAreaUnit();
  const [agg, setAgg] = useState<any>(null);
  const [q, setQ] = useState<{ quote: any; lines: any[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [accept, setAccept] = useState(false);
  const [convert, setConvert] = useState(false);
  const [addLine, setAddLine] = useState(false);
  const [quickAdd, setQuickAdd] = useState(false);
  const [copyQuote, setCopyQuote] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const a = await rabs.get(`/jobs/${id}`);
      setAgg(a);
      if (a.currentQuote) setQ(await rabs.get(`/quotes/${a.currentQuote.quote.id}`));
      else setQ(null);
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key: string, fn: () => Promise<any>, msg?: string, after?: (r: any) => void) => {
    setBusy(key);
    try {
      const r = await fn();
      if (msg) toast.success(msg);
      if (after) after(r);
      else await load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (!agg) return <Spinner />;

  const { job, customer, status } = agg;

  if (!q) {
    return (
      <div className="space-y-4 max-w-3xl">
        <Back id={id} title="Quotation" sub={`${customer.name} · ${job.jobNumber}`} />
        <Card>
          <div className="text-center py-8 space-y-3">
            <p className="text-sm text-muted-foreground">No quotation yet. It is built automatically from the measured rooms.</p>
            <Btn size="lg" loading={busy === 'create'} onClick={() => run('create', () => rabs.post(`/jobs/${id}/quotes`), 'Quotation created')}>
              CREATE QUOTATION
            </Btn>
            <div>
              <Link href={`/rabs/jobs/${id}/measure`} className="text-sm text-brand font-semibold">
                Go to measurement
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const quote = q.quote;
  const draft = quote.status === 'draft';
  const editable = draft && can('quotes');
  const canPrice = can('view_prices');
  const canCost = can('view_costs');
  const displayUnit: AreaUnit = quote.displayAreaUnit || agg.job?.areaUnit || defaultUnit;
  const groups = groupLines(q.lines, agg.measurement?.rooms || [], displayUnit);

  const patchQuote = (body: any) => run('patch', () => rabs.patch(`/quotes/${quote.id}`, body), undefined, (r) => setQ(r));
  const patchLine = (lineId: string, body: any) => run(`line${lineId}`, () => rabs.patch(`/quotes/${quote.id}/lines/${lineId}`, body), undefined, (r) => setQ(r));
  const delLine = (lineId: string) => run(`line${lineId}`, () => rabs.del(`/quotes/${quote.id}/lines/${lineId}`), 'Line removed', (r) => setQ(r));

  const depositMode = quote.depositMode || 'percent';

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center gap-3">
        <Back id={id} title={`Quotation ${quote.quoteNumber}`} sub={`${customer.name} · ${job.jobNumber} · v${quote.version}`} />
        <StatusBadge size="sm" label={status.label} color={status.color} textColor={status.textColor} />
      </div>

      <div className="flex flex-wrap gap-2 items-center text-sm">
        <span
          className={`px-2.5 py-1 rounded-full font-semibold capitalize ${
            draft
              ? 'bg-neutral-200 text-neutral-800'
              : quote.status === 'sent'
                ? 'bg-amber-100 text-amber-800'
                : quote.status === 'accepted'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-neutral-100 text-neutral-600'
          }`}
        >
          {QUOTE_WORD[quote.status] || quote.status}
        </span>
        {quote.totalAreaM2 > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-muted font-semibold text-xs">
            Area: {areaBoth(quote.totalAreaM2, quote.totalAreaSqyd, displayUnit)}
          </span>
        )}
        {quote.validUntil && <span className="text-muted-foreground">Valid until {fmtDate(quote.validUntil)}</span>}
        {quote.acceptedAt && <span className="text-muted-foreground">Accepted {fmtDate(quote.acceptedAt)} by {quote.acceptedByName || 'customer'}</span>}
        <Link href={`/rabs/jobs/${id}/print?doc=quote`} target="_blank" className="ml-auto inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border font-semibold hover:bg-muted">
          <Printer size={14} /> Print / PDF
        </Link>
      </div>

      {groups.map(([room, lines, dims]) => (
        <Card
          key={room}
          title={
            <span>
              {room}
              {dims && <span className="block text-xs font-normal text-muted-foreground">{dims}</span>}
            </span>
          }
          pad={false}
        >
          <div className="divide-y divide-border/60">
            {lines.map((l) => (
              <LineRow
                key={l.id}
                l={l}
                editable={editable}
                canPrice={canPrice}
                canCost={canCost}
                busy={busy === `line${l.id}`}
                onPatch={(b) => patchLine(l.id, b)}
                onDelete={() => delLine(l.id)}
              />
            ))}
          </div>
          {canPrice && (
            <div className="px-4 py-2 text-right text-sm font-semibold bg-muted/40 rounded-b-2xl">
              {room} subtotal {gbp(lines.reduce((s, l) => s + (l.lineTotal || 0), 0))}
            </div>
          )}
        </Card>
      ))}

      {editable && (
        <div className="flex flex-wrap gap-2">
          <Btn variant="secondary" icon={<Plus size={16} />} onClick={() => setAddLine(true)}>
            Add extra line
          </Btn>
          <Btn variant="secondary" icon={<Layers size={16} />} onClick={() => setQuickAdd(true)}>
            Quick-add catalogue / accessories
          </Btn>
          <Btn variant="secondary" icon={<Copy size={16} />} onClick={() => setCopyQuote(true)}>
            Copy from previous quote
          </Btn>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Notes & terms">
          <div className="space-y-3">
            <Field label="Notes on the quote">
              <textarea
                className={textareaCls}
                defaultValue={quote.notes || ''}
                disabled={!editable}
                onBlur={(e) => e.target.value !== (quote.notes || '') && patchQuote({ notes: e.target.value || null })}
              />
            </Field>
            <Field label="Valid until">
              <input
                type="date"
                className={inputCls}
                defaultValue={quote.validUntil || ''}
                disabled={!editable}
                onBlur={(e) => e.target.value && e.target.value !== quote.validUntil && patchQuote({ validUntil: e.target.value })}
              />
            </Field>
          </div>
        </Card>

        {canPrice && (
          <Card title="Totals">
            <div className="text-sm">
              <Row label="Subtotal">{gbp(quote.subtotal)}</Row>
              <div className="flex items-center justify-between gap-2 py-1.5">
                <span className="text-muted-foreground">Discount</span>
                {editable ? (
                  <div className="flex items-center gap-1">
                    <select
                      className="h-9 rounded-lg border border-border bg-background px-2 text-sm"
                      value={quote.discountType}
                      onChange={(e) => patchQuote({ discountType: e.target.value, discountValue: e.target.value === 'none' ? 0 : quote.discountValue })}
                    >
                      <option value="none">None</option>
                      <option value="percent">%</option>
                      <option value="fixed">£</option>
                    </select>
                    {quote.discountType !== 'none' && (
                      <input
                        key={`d${quote.discountValue}`}
                        className="w-20 h-9 rounded-lg border border-border bg-background px-2 text-right"
                        inputMode="decimal"
                        defaultValue={quote.discountValue}
                        onBlur={(e) => Number(e.target.value) !== quote.discountValue && patchQuote({ discountValue: Number(e.target.value || 0) })}
                        aria-label="Discount value"
                      />
                    )}
                    <span className="w-20 text-right">−{gbp(quote.discountAmount)}</span>
                  </div>
                ) : (
                  <span>{quote.discountAmount > 0 ? `−${gbp(quote.discountAmount)}` : '—'}</span>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 py-1.5">
                <span className="text-muted-foreground">Delivery</span>
                {editable ? (
                  <input
                    key={`del${quote.deliveryCharge}`}
                    className="w-24 h-9 rounded-lg border border-border bg-background px-2 text-right"
                    inputMode="decimal"
                    defaultValue={quote.deliveryCharge}
                    onBlur={(e) => Number(e.target.value) !== quote.deliveryCharge && patchQuote({ deliveryCharge: Number(e.target.value || 0) })}
                    aria-label="Delivery charge"
                  />
                ) : (
                  <span>{gbp(quote.deliveryCharge)}</span>
                )}
              </div>
              <Row label="Total before VAT">{gbp(quote.netTotal)}</Row>
              <Row label={`VAT ${num((quote.vatRate || 0) * 100)}%`}>{gbp(quote.vatAmount)}</Row>
              <div className="border-t border-border my-1" />
              <Row label="Total" strong>
                {gbp(quote.total)}
              </Row>

              {editable && (
                <div className="flex items-center justify-between gap-2 py-1.5">
                  <span className="text-muted-foreground">Deposit rule</span>
                  <div className="flex items-center gap-1">
                    <select
                      className="h-9 rounded-lg border border-border bg-background px-2 text-xs"
                      value={depositMode}
                      onChange={(e) =>
                        patchQuote({
                          depositMode: e.target.value,
                          depositPercent: e.target.value === 'percent' ? quote.depositPercent ?? 50 : null,
                          depositFixedAmount: e.target.value === 'fixed' ? quote.depositFixedAmount ?? 0 : null,
                        })
                      }
                    >
                      <option value="percent">%</option>
                      <option value="fixed">Fixed £</option>
                      <option value="none">None</option>
                    </select>
                    {depositMode === 'percent' && (
                      <input
                        key={`dp${quote.depositPercent}`}
                        className="w-16 h-9 rounded-lg border border-border bg-background px-2 text-right"
                        inputMode="decimal"
                        defaultValue={quote.depositPercent ?? 50}
                        onBlur={(e) => Number(e.target.value) !== quote.depositPercent && patchQuote({ depositMode: 'percent', depositPercent: Number(e.target.value || 0) })}
                        aria-label="Deposit percent"
                      />
                    )}
                    {depositMode === 'fixed' && (
                      <input
                        key={`df${quote.depositFixedAmount}`}
                        className="w-20 h-9 rounded-lg border border-border bg-background px-2 text-right"
                        inputMode="decimal"
                        defaultValue={quote.depositFixedAmount ?? 0}
                        onBlur={(e) => Number(e.target.value) !== quote.depositFixedAmount && patchQuote({ depositMode: 'fixed', depositFixedAmount: Number(e.target.value || 0) })}
                        aria-label="Deposit fixed amount"
                      />
                    )}
                  </div>
                </div>
              )}

              <Row label="Deposit to confirm">{gbp(quote.depositRequired)}</Row>
              <Row label="Balance on completion">{gbp(Math.max(0, (quote.total || 0) - (quote.depositRequired || 0)))}</Row>
              {canCost && quote.costTotal !== undefined && (
                <div className="mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 px-3 py-2">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">Internal — not shown to customer</div>
                  <Row label="Cost">{gbp(quote.costTotal)}</Row>
                  <Row label="Margin">
                    {gbp(quote.marginAmount)} ({num(quote.marginPercent, 1)}%)
                  </Row>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>

      {/* Actions */}
      <div className="sticky bottom-20 lg:bottom-4 z-10 rounded-2xl border border-border bg-card/95 backdrop-blur p-3 shadow-lg space-y-2">
        {draft && can('quotes') && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Btn variant="secondary" icon={<Save size={16} />} onClick={() => router.push(`/rabs/jobs/${id}`)}>
              SAVE DRAFT
            </Btn>
            <Btn
              variant="secondary"
              icon={<RefreshCw size={16} />}
              loading={busy === 'rebuild'}
              onClick={() =>
                confirm('Rebuild the lines from the measurement? Quantity or price changes you made will be reset. Extra lines you added are kept.') &&
                run('rebuild', () => rabs.post(`/quotes/${quote.id}/rebuild`), 'Rebuilt from measurement')
              }
            >
              Rebuild
            </Btn>
            <Btn className="col-span-2 sm:col-span-1" icon={<Send size={16} />} onClick={() => setSendOpen(true)}>
              SEND QUOTE
            </Btn>
          </div>
        )}
        {(quote.status === 'sent' || quote.status === 'draft') && can('accept') && (
          <Btn variant="success" size="lg" className="w-full text-lg" icon={<CheckCircle2 size={20} />} onClick={() => setAccept(true)}>
            ACCEPT &amp; CREATE JOB
          </Btn>
        )}
        {quote.status === 'accepted' && !job.convertedAt && can('accept') && (
          <Btn variant="success" size="lg" className="w-full text-lg" icon={<CheckCircle2 size={20} />} onClick={() => setConvert(true)}>
            CREATE JOB
          </Btn>
        )}
        {quote.status === 'sent' && can('quotes') && (
          <div className="grid grid-cols-3 gap-2">
            <Btn variant="secondary" icon={<Send size={15} />} onClick={() => setSendOpen(true)}>
              Resend
            </Btn>
            <Btn variant="secondary" icon={<Copy size={16} />} loading={busy === 'revise'} onClick={() => run('revise', () => rabs.post(`/quotes/${quote.id}/revise`), 'New version created')}>
              Revise
            </Btn>
            <Btn variant="secondary" icon={<XCircle size={16} />} loading={busy === 'decline'} onClick={() => confirm('Mark this quote as declined?') && run('decline', () => rabs.post(`/quotes/${quote.id}/decline`), 'Quote declined')}>
              Declined
            </Btn>
          </div>
        )}
        {quote.status === 'accepted' && job.convertedAt && (
          <Btn size="lg" className="w-full" onClick={() => router.push(`/rabs/jobs/${id}`)}>
            OPEN JOB →
          </Btn>
        )}
        {quote.status === 'declined' && can('quotes') && (
          <Btn className="w-full" icon={<Copy size={16} />} loading={busy === 'revise'} onClick={() => run('revise', () => rabs.post(`/quotes/${quote.id}/revise`), 'New version created')}>
            Create new version
          </Btn>
        )}
      </div>

      {accept && (
        <AcceptModal
          open
          onClose={() => setAccept(false)}
          job={job}
          quote={quote}
          customerName={customer.name}
          onDone={() => {
            router.push(`/rabs/jobs/${id}`);
          }}
        />
      )}
      {convert && <ConvertModal open onClose={() => setConvert(false)} job={job} quote={quote} onDone={() => router.push(`/rabs/jobs/${id}`)} />}
      {addLine && <AddLineModal quoteId={quote.id} rooms={agg.measurement?.rooms || []} onClose={() => setAddLine(false)} onDone={(r) => setQ(r)} />}
      {quickAdd && <QuickAddModal quoteId={quote.id} rooms={agg.measurement?.rooms || []} onClose={() => setQuickAdd(false)} onDone={(r) => setQ(r)} />}
      {copyQuote && <CopyQuoteModal quoteId={quote.id} customerId={customer.id} onClose={() => setCopyQuote(false)} onDone={(r) => setQ(r)} />}
      {sendOpen && (
        <SendDocModal
          open
          onClose={() => setSendOpen(false)}
          kind="quote"
          targetId={quote.id}
          label={quote.quoteNumber}
          onSent={() => load()}
        />
      )}
    </div>
  );
}

function Back({ id, title, sub }: { id: string; title: string; sub: string }) {
  return (
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <Link href={`/rabs/jobs/${id}`} className="h-10 w-10 shrink-0 rounded-xl border border-border flex items-center justify-center hover:bg-muted" aria-label="Back to job">
        <ArrowLeft size={18} />
      </Link>
      <div className="min-w-0">
        <h1 className="text-xl font-extrabold tracking-tight truncate">{title}</h1>
        <div className="text-sm text-muted-foreground truncate">{sub}</div>
      </div>
    </div>
  );
}

const QUOTE_WORD: Record<string, string> = { draft: 'draft', sent: 'sent', accepted: 'accepted', superseded: 'replaced by newer version', declined: 'declined' };

function roomDims(r: any, unit: AreaUnit = 'm2') {
  if (!r || !(r.areaM2 > 0)) return null;
  const dims = r.lengthM && r.widthM ? `${num(r.lengthM)} × ${num(r.widthM)} m · ` : '';
  return `${dims}${areaBoth(r.areaM2, r.areaSqyd, unit)}${r.stairs ? ` · ${r.stairs} stairs` : ''}`;
}

function groupLines(lines: any[], rooms: any[], unit: AreaUnit = 'm2'): Array<[string, any[], string | null]> {
  const map = new Map<string, any[]>();
  const dims = new Map<string, string | null>();
  for (const l of lines) {
    const k = l.roomName || (l.lineType === 'delivery' ? 'Delivery' : 'Extras');
    if (!map.has(k)) {
      map.set(k, []);
      dims.set(k, roomDims(rooms.find((r) => r.id === l.roomId), unit));
    }
    map.get(k)!.push(l);
  }
  return [...map.entries()].map(([k, v]) => [k, v, dims.get(k) ?? null]);
}

function LineRow({
  l,
  editable,
  canPrice,
  canCost,
  busy,
  onPatch,
  onDelete,
}: {
  l: any;
  editable: boolean;
  canPrice: boolean;
  canCost: boolean;
  busy: boolean;
  onPatch: (b: any) => void;
  onDelete: () => void;
}) {
  const [overrideReason, setOverrideReason] = useState('');
  const [pendingPrice, setPendingPrice] = useState<string | null>(null);

  const commitPrice = (raw: string) => {
    const val = Number(raw);
    if (raw === '' || Number.isNaN(val) || val === l.unitPrice) {
      setPendingPrice(null);
      return;
    }
    onPatch({ unitPrice: val, ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}) });
    setPendingPrice(null);
  };

  return (
    <div className={`px-4 py-2.5 space-y-1.5 ${busy ? 'opacity-60' : ''}`}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{l.description}</div>
          <div className="text-xs text-muted-foreground">
            {LINE_LABEL[l.lineType] || l.lineType}
            {l.meta?.areaM2 ? ` · ${num(l.meta.areaM2)} m² room` : ''}
            {canCost && l.unitCost !== undefined ? ` · cost ${gbp(l.unitCost)}` : ''}
          </div>
        </div>
        {editable ? (
          <input
            key={`q${l.qty}`}
            className="w-16 h-9 rounded-lg border border-border bg-background px-2 text-right text-sm"
            inputMode="decimal"
            defaultValue={l.qty}
            onBlur={(e) => Number(e.target.value) > 0 && Number(e.target.value) !== l.qty && onPatch({ qty: Number(e.target.value) })}
            aria-label="Quantity"
          />
        ) : (
          <span className="text-sm w-16 text-right">{num(l.qty)}</span>
        )}
        <span className="text-xs text-muted-foreground w-10">{UNIT_LABEL[l.unit] || l.unit}</span>
        {canPrice && (
          <>
            {editable ? (
              <input
                key={`p${l.unitPrice}`}
                className="w-20 h-9 rounded-lg border border-border bg-background px-2 text-right text-sm hidden sm:block"
                inputMode="decimal"
                defaultValue={l.unitPrice}
                onChange={(e) => setPendingPrice(e.target.value)}
                onBlur={(e) => commitPrice(e.target.value)}
                aria-label="Unit price"
              />
            ) : (
              <span className="text-sm w-20 text-right hidden sm:block">{gbp(l.unitPrice)}</span>
            )}
            <span className="text-sm font-bold w-20 text-right">{gbp(l.lineTotal)}</span>
          </>
        )}
        {editable && (
          <button onClick={onDelete} className="p-2.5 rounded-lg hover:bg-muted text-red-600" aria-label="Remove line">
            <Trash2 size={15} />
          </button>
        )}
      </div>
      {editable && canPrice && pendingPrice !== null && Number(pendingPrice) !== l.unitPrice && (
        <div className="flex items-center gap-2 pl-2">
          <input
            className="h-8 flex-1 rounded-lg border border-amber-300 bg-amber-50/60 dark:bg-amber-950/20 px-2.5 text-xs"
            value={overrideReason}
            onChange={(e) => setOverrideReason(e.target.value)}
            placeholder="Price override reason (required if below minimum sell price)"
          />
          <Btn size="sm" onClick={() => commitPrice(pendingPrice)}>
            Apply
          </Btn>
        </div>
      )}
    </div>
  );
}

function AddLineModal({ quoteId, rooms, onClose, onDone }: { quoteId: string; rooms: any[]; onClose: () => void; onDone: (r: any) => void }) {
  const [description, setDescription] = useState('');
  const [qty, setQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [roomId, setRoomId] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(
        await rabs.post(`/quotes/${quoteId}/lines`, {
          description,
          qty: Number(qty),
          unitPrice: Number(unitPrice),
          roomId: roomId || null,
          ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
        })
      );
      toast.success('Line added');
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Add extra line"
      footer={
        <Btn loading={busy} onClick={save}>
          Add line
        </Btn>
      }
    >
      <Field label="Description">
        <input className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Move & refit wardrobe" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Quantity">
          <input className={inputCls} inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="Price each ex VAT (£)">
          <input className={inputCls} inputMode="decimal" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
        </Field>
      </div>
      <Field label="Room">
        <select className={inputCls} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
          <option value="">General / extras</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Override reason (optional)">
        <input className={inputCls} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Optional note if price differs from catalogue" />
      </Field>
    </Modal>
  );
}

function QuickAddModal({ quoteId, rooms, onClose, onDone }: { quoteId: string; rooms: any[]; onClose: () => void; onDone: (r: any) => void }) {
  const { meta } = useRabs();
  const [accessories, setAccessories] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [roomId, setRoomId] = useState('');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    rabs
      .get<any[]>('/accessories')
      .then((res) => setAccessories(Array.isArray(res) ? res : []))
      .catch(() => setAccessories([]));
  }, []);

  const catalogItems = useMemo(() => {
    const prods = (meta?.products || []).filter((p: any) => p.kind !== 'accessory' && p.isActive !== false);
    const accIds = new Set(accessories.map((a) => String(a.id)));
    const combined = [
      ...accessories.map((a) => ({ ...a, _group: 'Accessory' })),
      ...prods.filter((p: any) => !accIds.has(String(p.id))).map((p: any) => ({ ...p, _group: p.category || 'Product' })),
    ];
    const q = search.trim().toLowerCase();
    return q ? combined.filter((x) => String(x.name).toLowerCase().includes(q) || String(x.code || '').toLowerCase().includes(q)) : combined;
  }, [meta?.products, accessories, search]);

  const toggle = (item: any) => {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[item.id]) delete next[item.id];
      else next[item.id] = 1;
      return next;
    });
  };

  const addSelected = async () => {
    const entries = Object.entries(selected);
    if (!entries.length) return toast.error('Select at least one item');
    setBusy(true);
    try {
      const items = entries.map(([pid, qty]) => {
        const isAcc = accessories.some((a) => String(a.id) === pid);
        return {
          ...(isAcc ? { accessoryId: pid } : { productId: pid }),
          ...(roomId ? { roomId } : { qty }),
        };
      });
      const res = await rabs.post(`/quotes/${quoteId}/lines/quick-add`, { items });
      toast.success(`Added ${entries.length} item(s)`);
      onDone(res);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Quick-add products & accessories"
      wide
      footer={
        <Btn loading={busy} disabled={Object.keys(selected).length === 0} onClick={addSelected}>
          Add {Object.keys(selected).length || ''} item(s)
        </Btn>
      }
    >
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={`${inputCls} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products or accessories…" />
        </div>
        <select className={inputCls} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
          <option value="">General (qty 1 each)</option>
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              Auto-size for room: {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-border/60 rounded-xl border border-border">
        {catalogItems.slice(0, 60).map((it: any) => {
          const checked = !!selected[it.id];
          return (
            <div key={it.id} className={`flex items-center justify-between gap-3 px-3 py-2.5 text-sm ${checked ? 'bg-brand/5' : ''}`}>
              <button type="button" onClick={() => toggle(it)} className="flex items-center gap-3 flex-1 min-w-0 text-left">
                <span className={`h-6 w-6 rounded-md border-2 flex items-center justify-center text-xs font-bold shrink-0 ${checked ? 'bg-brand border-brand text-white' : 'border-border'}`}>
                  {checked ? '✓' : ''}
                </span>
                <div className="min-w-0">
                  <div className="font-semibold truncate">{it.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {it._group} {it.sellPrice !== undefined ? `· ${gbp(it.sellPrice)}/${UNIT_LABEL[it.unit] || it.unit}` : ''}
                  </div>
                </div>
              </button>
              {checked && !roomId && (
                <input
                  className="w-16 h-9 rounded-lg border border-border bg-background px-2 text-right text-sm"
                  inputMode="decimal"
                  value={selected[it.id]}
                  onChange={(e) => setSelected((prev) => ({ ...prev, [it.id]: Math.max(0.01, Number(e.target.value || 1)) }))}
                />
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function CopyQuoteModal({ quoteId, customerId, onClose, onDone }: { quoteId: string; customerId: string; onClose: () => void; onDone: (r: any) => void }) {
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'append' | 'replace'>('append');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      rabs.get(`/customers/${customerId}/previous-quotes`).catch(() => []),
      rabs.get('/quotes/recent', { limit: 20 }).catch(() => []),
    ])
      .then(([custQ, recentQ]) => {
        const map = new Map<string, any>();
        [...(Array.isArray(custQ) ? custQ : []), ...(Array.isArray(recentQ) ? recentQ : [])].forEach((x: any) => {
          if (String(x.id) !== String(quoteId) && !map.has(String(x.id))) map.set(String(x.id), x);
        });
        setQuotes(Array.from(map.values()));
      })
      .finally(() => setLoading(false));
  }, [customerId, quoteId]);

  const copyFrom = async (srcId: string) => {
    setBusy(srcId);
    try {
      const res = await rabs.post(`/quotes/${quoteId}/copy-from/${srcId}`, { mode });
      toast.success('Lines copied from previous quote');
      onDone(res);
      onClose();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} title="Copy lines from previous quote" wide>
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Copy mode:</span>
        {(['append', 'replace'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize ${mode === m ? 'bg-brand text-white border-brand' : 'border-border'}`}
          >
            {m}
          </button>
        ))}
      </div>
      {loading ? (
        <Spinner />
      ) : quotes.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4">No other quotes available to copy from.</p>
      ) : (
        <div className="max-h-72 overflow-y-auto divide-y divide-border/60 rounded-xl border border-border">
          {quotes.map((pq) => (
            <div key={pq.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <div className="font-semibold truncate">
                  {pq.quoteNumber} v{pq.version} · {pq.customerName}
                </div>
                <div className="text-xs text-muted-foreground">
                  {pq.jobNumber} · {pq.lineCount} lines · {gbp(pq.total)}
                </div>
              </div>
              <Btn size="sm" loading={busy === pq.id} onClick={() => copyFrom(pq.id)}>
                Copy
              </Btn>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
