/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { RefreshCw, Store, Eye, Pencil } from 'lucide-react';
import clsx from 'clsx';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, Tabs, StatusBadge, inputCls, textareaCls } from '@/components/rabs/ui';
import { storefront, storefrontAdmin } from '@/lib/storefront-admin';
import { errMsg, gbp, fmtDateTime } from '@/lib/rabs-api';
import { getSession } from '@/lib/auth';

const STATUS_COLORS: Record<string, string> = {
  pending: '#CBD5E1',
  awaiting_payment: '#F59E0B',
  authorized: '#0EA5E9',
  paid: '#15803D',
  failed: '#DC2626',
  refunded: '#6B7280'
};
const STATUS_TEXT: Record<string, string> = {
  pending: '#111827',
  awaiting_payment: '#111827',
  authorized: '#FFFFFF',
  paid: '#FFFFFF',
  failed: '#FFFFFF',
  refunded: '#FFFFFF'
};

function statusLabel(s: string) {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await fn());
      setError(null);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  return { data, error, loading, load };
}

export default function StorefrontAdminPage() {
  const { can } = useRabs();
  const [tab, setTab] = useState<'orders' | 'products' | 'settings'>('orders');
  if (!can('admin')) return <div className="rounded-2xl bg-amber-50 text-amber-800 p-4 text-sm">Only administrators can manage the online store.</div>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Store size={22} className="text-primary" />
        <h1 className="text-2xl font-extrabold tracking-tight">Online store</h1>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'orders', label: 'Orders' },
          { key: 'products', label: 'Products' },
          { key: 'settings', label: 'Storefront settings' }
        ]}
      />
      {tab === 'orders' && <OrdersTab />}
      {tab === 'products' && <ProductsTab />}
      {tab === 'settings' && <SettingsTab />}
    </div>
  );
}

function OrdersTab() {
  const [filter, setFilter] = useState('');
  const { data, error, loading, load } = useLoad(() => storefront.orders(filter ? { paymentStatus: filter } : {}), [filter]);
  const [selected, setSelected] = useState<any | null>(null);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (loading) return <Spinner />;

  const orders = data || [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select className={clsx(inputCls, 'w-56')} value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">All payment statuses</option>
          {['pending', 'awaiting_payment', 'authorized', 'paid', 'failed', 'refunded'].map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
        <Btn variant="secondary" icon={<RefreshCw size={16} />} onClick={load}>Refresh</Btn>
      </div>

      <Card pad={false}>
        {orders.length === 0 ? (
          <Empty>No storefront orders yet.</Empty>
        ) : (
          <div className="max-w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-4 py-2">Order</th>
                  <th className="px-2 py-2">Customer</th>
                  <th className="px-2 py-2">Items</th>
                  <th className="px-2 py-2 text-right">Total</th>
                  <th className="px-2 py-2">Payment</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-border/60 hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold">{o.orderNumber}</div>
                      <div className="text-xs text-muted-foreground">{fmtDateTime(o.createdAt)}</div>
                    </td>
                    <td className="px-2 py-2.5">
                      <div>{o.shippingAddress?.firstName} {o.shippingAddress?.lastName}</div>
                      <div className="text-xs text-muted-foreground">{o.shippingAddress?.city} {o.shippingAddress?.postalCode}</div>
                    </td>
                    <td className="px-2 py-2.5">{o.items?.length || 0}</td>
                    <td className="px-2 py-2.5 text-right font-semibold">{gbp(o.total)}</td>
                    <td className="px-2 py-2.5">
                      <StatusBadge label={statusLabel(o.paymentStatus)} color={STATUS_COLORS[o.paymentStatus] || '#CBD5E1'} textColor={STATUS_TEXT[o.paymentStatus] || '#111827'} />
                    </td>
                    <td className="px-2 py-2.5 capitalize">{o.status}</td>
                    <td className="px-2 py-2.5">
                      <button onClick={() => setSelected(o)} className="p-2 rounded-lg hover:bg-muted" aria-label="View order">
                        <Eye size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {selected && <OrderModal order={selected} onClose={() => setSelected(null)} onSaved={() => { setSelected(null); load(); }} />}
    </div>
  );
}

function OrderModal({ order, onClose, onSaved }: { order: any; onClose: () => void; onSaved: () => void }) {
  const [status, setStatus] = useState(order.status);
  const [paymentStatus, setPaymentStatus] = useState(order.paymentStatus);
  const [busy, setBusy] = useState(false);
  const ship = order.shippingAddress || {};

  const save = async () => {
    setBusy(true);
    try {
      await storefront.updateOrder(order.id, { status, paymentStatus });
      toast.success('Order updated');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={order.orderNumber} wide footer={<Btn loading={busy} onClick={save}>Save</Btn>}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Order status">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            {['pending', 'confirmed', 'processing', 'completed', 'cancelled', 'refunded', 'on_hold'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Payment status">
          <select className={inputCls} value={paymentStatus} onChange={(e) => setPaymentStatus(e.target.value)}>
            {['pending', 'awaiting_payment', 'authorized', 'paid', 'failed', 'refunded'].map((s) => (
              <option key={s} value={s}>{statusLabel(s)}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="mt-4 text-sm">
        <div className="font-semibold">Deliver to</div>
        <div className="text-muted-foreground">
          {ship.firstName} {ship.lastName} · {ship.addressLine1}, {ship.city} {ship.postalCode} · {ship.phone}
        </div>
        <div className="mt-1 text-muted-foreground">Payment: {statusLabel(order.paymentMethod)} · Total: {gbp(order.total)}</div>
      </div>

      <div className="mt-4 divide-y divide-border/60 border-t border-border/60">
        {order.items?.map((i: any, idx: number) => (
          <div key={idx} className="flex justify-between py-2 text-sm">
            <span>{i.name}{i.variantName ? ` — ${i.variantName}` : ''} × {i.quantity}</span>
            <span className="font-medium">{gbp(i.lineTotal)}</span>
          </div>
        ))}
      </div>
    </Modal>
  );
}

function ProductsTab() {
  const orgId = getSession()?.user?.organizationId;
  const { data, error, loading, load } = useLoad(() => storefrontAdmin.get<any>(`/api/catalog/items?organizationId=${orgId}&limit=500`), [orgId]);
  const [saving, setSaving] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, { visible: boolean; price: string; compareAt: string }>>({});
  const [detailItem, setDetailItem] = useState<any | null>(null);

  useEffect(() => {
    if (data?.data) {
      const map: Record<string, any> = {};
      for (const item of data.data) {
        map[item.id] = {
          visible: !!item.storefrontVisible,
          price: item.storefrontPrice != null ? String(item.storefrontPrice) : '',
          compareAt: item.storefrontCompareAtPrice != null ? String(item.storefrontCompareAtPrice) : ''
        };
      }
      setEdits(map);
    }
  }, [data]);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (loading) return <Spinner />;

  const items = data?.data || [];

  async function save(item: any) {
    const e = edits[item.id];
    setSaving(item.id);
    try {
      await storefrontAdmin.patch(`/api/catalog/items/${item.id}`, {
        storefrontVisible: e.visible,
        storefrontPrice: e.price === '' ? null : Number(e.price),
        storefrontCompareAtPrice: e.compareAt === '' ? null : Number(e.compareAt)
      });
      toast.success('Product updated');
      await load();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Toggle products <strong>visible</strong> to show them on the storefront, and set the storefront price (falls back to the selling price if left blank).
      </p>
      <Card pad={false}>
        {items.length === 0 ? (
          <Empty>No catalog items yet. Add products under Catalog in the ERP first.</Empty>
        ) : (
          <div className="max-w-full overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-4 py-2">Product</th>
                  <th className="px-2 py-2">Category</th>
                  <th className="px-2 py-2 text-right">Sell price</th>
                  <th className="px-2 py-2 text-right">Storefront price</th>
                  <th className="px-2 py-2 text-right">Compare-at</th>
                  <th className="px-2 py-2 text-center">Visible</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item: any) => {
                  const e = edits[item.id] || { visible: false, price: '', compareAt: '' };
                  return (
                    <tr key={item.id} className="border-b border-border/60 align-middle">
                      <td className="px-4 py-2">
                        <div className="font-semibold">{item.name}</div>
                        <div className="text-xs text-muted-foreground">{item.sku}{item.brand ? ` · ${item.brand}` : ''}</div>
                      </td>
                      <td className="px-2 py-2 text-xs">{item.category}{item.subCategory ? ` / ${item.subCategory}` : ''}</td>
                      <td className="px-2 py-2 text-right">{gbp(item.sellingPrice)}</td>
                      <td className="px-2 py-2">
                        <input
                          className={clsx(inputCls, 'h-9 w-28 text-right')}
                          inputMode="decimal"
                          value={e.price}
                          onChange={(ev) => setEdits((s) => ({ ...s, [item.id]: { ...e, price: ev.target.value } }))}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className={clsx(inputCls, 'h-9 w-28 text-right')}
                          inputMode="decimal"
                          value={e.compareAt}
                          onChange={(ev) => setEdits((s) => ({ ...s, [item.id]: { ...e, compareAt: ev.target.value } }))}
                        />
                      </td>
                      <td className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          className="h-5 w-5 cursor-pointer"
                          checked={e.visible}
                          onChange={(ev) => setEdits((s) => ({ ...s, [item.id]: { ...e, visible: ev.target.checked } }))}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <div className="flex items-center gap-2">
                          <Btn size="sm" variant="secondary" loading={saving === item.id} onClick={() => save(item)}>Save</Btn>
                          <button
                            onClick={() => setDetailItem(item)}
                            className="p-2 rounded-lg hover:bg-muted"
                            aria-label={`Edit storefront details for ${item.name}`}
                            title="Storefront details (optional)"
                          >
                            <Pencil size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {detailItem && (
        <StorefrontDetailsModal
          item={detailItem}
          onClose={() => setDetailItem(null)}
          onSaved={() => {
            setDetailItem(null);
            load();
          }}
        />
      )}
    </div>
  );
}

/** "Label: Value" per line → structured rows (a bare line becomes a label only). */
function linesToRows(text: string): Array<{ label: string; value: string }> {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const i = l.indexOf(':');
      return i === -1
        ? { label: l, value: '' }
        : { label: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
    });
}

function rowsToLines(rows?: Array<{ label: string; value: string }> | null): string {
  return (rows || []).map((r) => (r.value ? `${r.label}: ${r.value}` : r.label)).join('\n');
}

/**
 * Optional Ashley-style detail. Nothing here is required: an admin can save a
 * product with only a name, price and photos, and the storefront simply hides
 * the sections that have no content.
 */
function StorefrontDetailsModal({ item, onClose, onSaved }: { item: any; onClose: () => void; onSaved: () => void }) {
  const attrs = item.attributes || {};
  const dims = attrs.dimensions || {};
  const [features, setFeatures] = useState<string>((attrs.features || []).join('\n'));
  const [friendlyDimensions, setFriendlyDimensions] = useState<string>(dims.friendly || '');
  const [dimensionDetails, setDimensionDetails] = useState<string>(rowsToLines(dims.details));
  const [specifications, setSpecifications] = useState<string>(rowsToLines(attrs.specifications));
  const [care, setCare] = useState<string>(attrs.care || '');
  const [warranty, setWarranty] = useState<string>(attrs.warranty || '');
  const [assembly, setAssembly] = useState<string>(attrs.assemblyRequired || '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const nextAttributes = {
        ...attrs,
        features: features.split('\n').map((l) => l.trim()).filter(Boolean),
        dimensions: {
          ...(dims || {}),
          friendly: friendlyDimensions.trim(),
          details: linesToRows(dimensionDetails)
        },
        specifications: linesToRows(specifications),
        care: care.trim() || null,
        warranty: warranty.trim() || null,
        assemblyRequired: assembly.trim() || null
      };
      await storefrontAdmin.patch(`/api/catalog/items/${item.id}`, { attributes: nextAttributes });
      toast.success('Storefront details saved');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`Storefront details — ${item.name}`} wide footer={<Btn loading={busy} onClick={save}>Save details</Btn>}>
      <p className="mb-4 text-xs text-muted-foreground">
        Every field below is optional. Leave anything blank and that section is hidden on the storefront — the product still lists with its name, price and photos.
      </p>
      <div className="grid gap-4">
        <Field label="Highlights" hint="One per line — shown as a bullet list">
          <textarea className={textareaCls} rows={5} value={features} onChange={(e) => setFeatures(e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dimensions" hint='e.g. 98"W × 45"D × 39"H'>
            <input className={inputCls} value={friendlyDimensions} onChange={(e) => setFriendlyDimensions(e.target.value)} />
          </Field>
          <Field label="Assembly required">
            <input className={inputCls} value={assembly} onChange={(e) => setAssembly(e.target.value)} placeholder="No assembly required" />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dimension details" hint="Label: Value, one per line">
            <textarea className={textareaCls} rows={4} value={dimensionDetails} onChange={(e) => setDimensionDetails(e.target.value)} />
          </Field>
          <Field label="Specifications" hint="Label: Value, one per line">
            <textarea className={textareaCls} rows={4} value={specifications} onChange={(e) => setSpecifications(e.target.value)} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Care">
            <textarea className={textareaCls} rows={3} value={care} onChange={(e) => setCare(e.target.value)} />
          </Field>
          <Field label="Warranty">
            <textarea className={textareaCls} rows={3} value={warranty} onChange={(e) => setWarranty(e.target.value)} />
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function SettingsTab() {
  const { data, error, loading, load } = useLoad(() => storefront.settings());
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setForm({ ...data });
  }, [data]);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (!form) return <Spinner />;

  const set = (k: string, v: string) => setForm((f) => ({ ...f!, [k]: v }));

  const textFields: Array<[string, string]> = [
    ['store.name', 'Store name'],
    ['store.tagline', 'Tagline'],
    ['store.phone', 'Phone'],
    ['store.email', 'Email'],
    ['store.address', 'Address'],
    ['store.logo_url', 'Logo URL'],
    ['hero.title', 'Hero title'],
    ['hero.subtitle', 'Hero subtitle'],
    ['hero.image_url', 'Hero image URL'],
    ['hero.cta_label', 'Hero button label'],
    ['tax.vat_rate', 'VAT rate (%)'],
    ['social.instagram', 'Instagram'],
    ['social.facebook', 'Facebook']
  ];

  const save = async () => {
    setBusy(true);
    try {
      await storefront.saveSettings(form);
      toast.success('Storefront settings saved');
      await load();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 max-w-3xl">
      <Card title="Store & hero">
        <div className="grid sm:grid-cols-2 gap-4">
          {textFields.map(([key, label]) => (
            <Field key={key} label={label} className={key === 'store.address' || key === 'hero.subtitle' ? 'sm:col-span-2' : ''}>
              <input className={inputCls} value={form[key] || ''} onChange={(e) => set(key, e.target.value)} />
            </Field>
          ))}
        </div>
      </Card>

      <Card title="Shipping methods (JSON)">
        <Field label="shipping.methods" hint='Array of { code, name, price, etaLabel, freeOverAmount }'>
          <textarea className={textareaCls} value={form['shipping.methods'] || ''} onChange={(e) => set('shipping.methods', e.target.value)} />
        </Field>
      </Card>

      <Card title="Payment">
        <Field label="payment.methods" hint='JSON array, e.g. ["stripe","bank_transfer","cod"]'>
          <input className={inputCls} value={form['payment.methods'] || ''} onChange={(e) => set('payment.methods', e.target.value)} />
        </Field>
        <Field label="payment.bank_details" hint="JSON { accountName, sortCode, accountNumber, reference }">
          <textarea className={textareaCls} value={form['payment.bank_details'] || ''} onChange={(e) => set('payment.bank_details', e.target.value)} />
        </Field>
      </Card>

      <Card title="Content pages (HTML)">
        {['pages.about', 'pages.privacy', 'pages.terms', 'pages.returns'].map((key) => (
          <Field key={key} label={key}>
            <textarea className={textareaCls} value={form[key] || ''} onChange={(e) => set(key, e.target.value)} />
          </Field>
        ))}
      </Card>

      <Btn size="lg" className="w-full" loading={busy} onClick={save}>Save storefront settings</Btn>
    </div>
  );
}
