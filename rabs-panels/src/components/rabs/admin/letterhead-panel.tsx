/* eslint-disable @typescript-eslint/no-explicit-any, @next/next/no-img-element */
'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Upload } from 'lucide-react';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Field, Spinner, inputCls, textareaCls } from '@/components/rabs/ui';
import { rabs, errMsg } from '@/lib/rabs-api';
import {
  BRAND_CRIMSON,
  BRAND_GOLD,
  DEFAULT_LETTERHEAD,
  DEFAULT_LOGO,
  letterheadFrom,
  letterheadToPayload,
  letterheadToSettings,
  type Letterhead
} from '@/lib/rabs-letterhead';
import { HEX, Notice, isMissingEndpoint, useAdminResource, writeFirst } from './kit';

const LETTERHEAD_PATHS = ['/admin/letterhead'];

export function LetterheadPanel() {
  const { reload } = useRabs();
  const dedicated = useAdminResource<any>(LETTERHEAD_PATHS);
  const settings = useAdminResource<any>('/admin/settings');
  const [f, setF] = useState<Letterhead | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (dedicated.loading || settings.loading) return;
    // Dedicated letterhead record wins; legacy settings fill any gaps.
    const base = letterheadFrom(settings.data || {});
    const raw = dedicated.data;
    const ded = raw ? letterheadFrom({ ...(raw.resolved || {}), ...Object.fromEntries(Object.entries(raw.letterhead || {}).filter(([, v]) => v !== null && v !== '')) }) : null;
    setF(ded ? { ...base, ...Object.fromEntries(Object.entries(ded).filter(([, v]) => v !== '')) } : base);
  }, [dedicated.loading, dedicated.data, settings.loading, settings.data]);

  if (settings.error) return <Notice tone="error">{settings.error}</Notice>;
  if (!f) return <Spinner />;
  const set = <K extends keyof Letterhead>(k: K, v: Letterhead[K]) => setF((p) => (p ? { ...p, [k]: v } : p));

  const save = async () => {
    if (!f.businessName.trim()) return toast.error('Enter the business name');
    if (!HEX.test(f.primaryColor) || !HEX.test(f.accentColor)) return toast.error('Colours must look like #A31F24');
    setSaving(true);
    try {
      let usedDedicated = false;
      try {
        await writeFirst(LETTERHEAD_PATHS.map((path) => ({ method: 'put' as const, path, body: letterheadToPayload(f) })));
        usedDedicated = true;
      } catch (e) {
        if (!isMissingEndpoint(e)) throw e;
      }
      // Always keep the classic settings in step (older apps and print views read these).
      await rabs.put('/admin/settings', letterheadToSettings(f, settings.data?.companyDetails));
      toast.success(usedDedicated ? 'Letterhead saved' : 'Letterhead saved to document settings');
      await Promise.all([dedicated.reload(), settings.reload(), reload()]);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)] items-start">
      <div className="space-y-4 min-w-0">
        <Card title="Logo">
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="h-24 w-24 shrink-0 rounded-full border border-border overflow-hidden bg-white flex items-center justify-center">
              <img src={f.logoUrl || DEFAULT_LOGO} alt="Logo" className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <LogoUpload onUploaded={(url) => set('logoUrl', url)} hasLogo={!!f.logoUrl} />
              <p className="text-xs text-muted-foreground">Square or round logos work best (PNG/SVG, up to 3 MB). Leave empty to use the RABS circle logo.</p>
              {f.logoUrl && (
                <button type="button" className="text-xs underline text-muted-foreground" onClick={() => set('logoUrl', '')}>
                  Use the default RABS logo
                </button>
              )}
            </div>
          </div>
        </Card>

        <Card title="Business details">
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="Business name">
              <input className={inputCls} value={f.businessName} onChange={(e) => set('businessName', e.target.value)} />
            </Field>
            <Field label="Tagline">
              <input className={inputCls} value={f.tagline} onChange={(e) => set('tagline', e.target.value)} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <textarea className={textareaCls} rows={3} value={f.address} onChange={(e) => set('address', e.target.value)} />
            </Field>
            <Field label="Phone">
              <input className={inputCls} inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} />
            </Field>
            <Field label="Email">
              <input className={inputCls} type="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
            </Field>
            <Field label="Website">
              <input className={inputCls} value={f.website} onChange={(e) => set('website', e.target.value)} />
            </Field>
            <Field label="VAT number">
              <input className={inputCls} value={f.vatNumber} onChange={(e) => set('vatNumber', e.target.value)} />
            </Field>
            <Field label="Company number">
              <input className={inputCls} value={f.companyNumber} onChange={(e) => set('companyNumber', e.target.value)} />
            </Field>
            <Field label="Bank details (invoices)" className="sm:col-span-2">
              <input className={inputCls} value={f.bankDetails} onChange={(e) => set('bankDetails', e.target.value)} placeholder="Account name · Sort code · Account number" />
            </Field>
          </div>
        </Card>

        <Card title="Colours">
          <div className="grid sm:grid-cols-2 gap-4">
            <ColourField label="Main colour (header bar, headings)" value={f.primaryColor} fallback={BRAND_CRIMSON} onChange={(v) => set('primaryColor', v)} />
            <ColourField label="Accent colour (highlights)" value={f.accentColor} fallback={BRAND_GOLD} onChange={(v) => set('accentColor', v)} />
          </div>
          <button type="button" className="mt-3 text-xs underline text-muted-foreground" onClick={() => (set('primaryColor', BRAND_CRIMSON), set('accentColor', BRAND_GOLD))}>
            Reset to RABS crimson &amp; gold
          </button>
        </Card>

        <Card title="Footer & terms">
          <div className="space-y-4">
            <Field label="Footer text" hint="Printed at the bottom of every quote and invoice.">
              <textarea className={textareaCls} value={f.footer} onChange={(e) => set('footer', e.target.value)} />
            </Field>
            <Field label="Terms & conditions (quotes)">
              <textarea className={textareaCls} rows={5} value={f.terms} onChange={(e) => set('terms', e.target.value)} />
            </Field>
          </div>
        </Card>

        <Btn size="lg" className="w-full" loading={saving} onClick={save}>
          Save letterhead
        </Btn>
      </div>

      <div className="xl:sticky xl:top-20 min-w-0 space-y-2">
        <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Live preview</div>
        <LetterheadPreview value={f} />
      </div>
    </div>
  );
}

function LogoUpload({ onUploaded, hasLogo }: { onUploaded: (url: string) => void; hasLogo: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const pick = async (list: FileList | null) => {
    const file = list?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) return toast.error('Logo is larger than 10 MB');
    setBusy(true);
    try {
      let res: any;
      try {
        res = await rabs.upload('/admin/letterhead/logo', [file]);
      } catch (e) {
        if (!isMissingEndpoint(e)) throw e;
        res = await rabs.upload('/upload', [file], { kind: 'logo' });
      }
      const url = res?.url || res?.urls?.[0] || res?.files?.[0]?.url;
      if (!url) throw new Error('The server did not return a logo address');
      onUploaded(url);
      toast.success('Logo uploaded — press Save letterhead to keep it');
    } catch (e) {
      toast.error(errMsg(e, 'Logo upload failed'));
    } finally {
      setBusy(false);
      if (ref.current) ref.current.value = '';
    }
  };
  return (
    <>
      <input ref={ref} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" onChange={(e) => pick(e.target.files)} />
      <Btn variant="secondary" loading={busy} icon={<Upload size={16} />} onClick={() => ref.current?.click()}>
        {hasLogo ? 'Replace logo' : 'Upload logo'}
      </Btn>
    </>
  );
}

function ColourField({ label, value, fallback, onChange }: { label: string; value: string; fallback: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <div className="flex items-center gap-2">
        <input type="color" value={HEX.test(value) ? value : fallback} onChange={(e) => onChange(e.target.value.toUpperCase())} className="h-12 w-14 shrink-0 rounded-xl border border-border cursor-pointer" aria-label={label} />
        <input className={`${inputCls} font-mono uppercase`} value={value} maxLength={7} onChange={(e) => onChange(e.target.value.startsWith('#') ? e.target.value : `#${e.target.value}`)} />
      </div>
    </Field>
  );
}

/** Scaled-down sample quotation that mirrors the printed document. */
export function LetterheadPreview({ value }: { value: Letterhead }) {
  const v = { ...DEFAULT_LETTERHEAD, ...value };
  const primary = HEX.test(v.primaryColor) ? v.primaryColor : BRAND_CRIMSON;
  const accent = HEX.test(v.accentColor) ? v.accentColor : BRAND_GOLD;
  return (
    <div className="rounded-xl border border-border bg-white text-neutral-900 shadow-sm overflow-hidden text-[10px] leading-snug">
      <div className="p-4" style={{ borderTop: `6px solid ${primary}` }}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <img src={v.logoUrl || DEFAULT_LOGO} alt="" className="h-12 w-12 rounded-full object-contain shrink-0" />
            <div className="min-w-0">
              <div className="font-extrabold text-[13px] break-words" style={{ color: primary }}>
                {v.businessName || 'Business name'}
              </div>
              {v.tagline && <div className="text-neutral-500">{v.tagline}</div>}
            </div>
          </div>
          <div className="text-right text-neutral-600 min-w-0 break-words">
            {v.address && <div className="whitespace-pre-line">{v.address}</div>}
            {v.phone && <div>Tel {v.phone}</div>}
            {v.email && <div>{v.email}</div>}
            {v.website && <div>{v.website}</div>}
            {v.vatNumber && <div>VAT {v.vatNumber}</div>}
            {v.companyNumber && <div>Co. no. {v.companyNumber}</div>}
          </div>
        </div>
        <div className="h-0.5 mt-3" style={{ background: accent }} />
        <div className="flex justify-between mt-3 gap-3">
          <div>
            <div className="uppercase tracking-wider text-neutral-500 font-bold text-[8px]">Prepared for</div>
            <div className="font-bold text-[11px]">A. Customer</div>
            <div>12 Sample Street, Stoke-on-Trent</div>
          </div>
          <div className="text-right">
            <div className="text-lg font-extrabold tracking-tight" style={{ color: primary }}>
              QUOTATION
            </div>
            <div className="text-neutral-500">Q-1042 · 28 Nov 2026</div>
          </div>
        </div>
        <table className="w-full mt-3 border-collapse">
          <thead>
            <tr className="text-white" style={{ background: primary }}>
              <th className="text-left px-1.5 py-1">Description</th>
              <th className="text-right px-1.5 py-1">Qty</th>
              <th className="text-right px-1.5 py-1">Total</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={3} className="pt-1.5 pb-0.5 px-1.5 font-bold border-b border-neutral-200" style={{ color: primary }}>
                Lounge
              </td>
            </tr>
            <tr className="border-b border-neutral-100">
              <td className="px-1.5 py-1">Carpet — Heathland Grey</td>
              <td className="px-1.5 py-1 text-right">18.4 m²</td>
              <td className="px-1.5 py-1 text-right font-semibold">£423.20</td>
            </tr>
            <tr className="border-b border-neutral-100">
              <td className="px-1.5 py-1">Underlay &amp; fitting</td>
              <td className="px-1.5 py-1 text-right">18.4 m²</td>
              <td className="px-1.5 py-1 text-right font-semibold">£165.60</td>
            </tr>
          </tbody>
        </table>
        <div className="flex justify-end mt-2">
          <div className="w-40">
            <div className="flex justify-between py-0.5 text-neutral-600">
              <span>VAT 20%</span>
              <span>£117.76</span>
            </div>
            <div className="flex justify-between py-1 font-extrabold text-[12px]" style={{ borderTop: `2px solid ${primary}` }}>
              <span>Total</span>
              <span>£706.56</span>
            </div>
            <div className="flex justify-between px-1 py-1 font-bold" style={{ background: `${accent}33` }}>
              <span>Deposit (50%)</span>
              <span>£353.28</span>
            </div>
          </div>
        </div>
        {v.terms && <div className="mt-3 text-neutral-500 whitespace-pre-line line-clamp-4">{v.terms}</div>}
        {v.bankDetails && <div className="mt-2 text-neutral-500">Bank: {v.bankDetails}</div>}
        {v.footer && (
          <div className="mt-3 pt-2 border-t text-center text-neutral-500 whitespace-pre-line" style={{ borderColor: accent }}>
            {v.footer}
          </div>
        )}
      </div>
    </div>
  );
}
