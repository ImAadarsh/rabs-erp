/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';

import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Truck, Plus, RefreshCw, MapPin, Trash2, Pencil } from 'lucide-react';
import clsx from 'clsx';
import { useRabs } from '@/components/rabs/shell';
import { Btn, Card, Empty, Field, Modal, Spinner, Tabs, StatusBadge, inputCls } from '@/components/rabs/ui';
import { driverAdmin, storefrontAdmin } from '@/lib/storefront-admin';
import { errMsg, fmtDateTime, isoDay } from '@/lib/rabs-api';
import LiveDriversMap from '@/components/rabs/admin/live-drivers-map';

const STOP_STATUS: Record<string, string> = {
  pending: '#CBD5E1', assigned: '#93C5FD', en_route: '#0EA5E9', arrived: '#8B5CF6', in_progress: '#F59E0B',
  delivered: '#15803D', failed: '#DC2626', skipped: '#6B7280', cancelled: '#6B7280'
};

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

export default function DeliveryAdminPage() {
  const { can } = useRabs();
  const [tab, setTab] = useState<'drivers' | 'routes' | 'live'>('drivers');
  if (!can('admin')) return <div className="rounded-2xl bg-amber-50 text-amber-800 p-4 text-sm">Only administrators can manage deliveries.</div>;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Truck size={22} className="text-primary" />
        <h1 className="text-2xl font-extrabold tracking-tight">Delivery</h1>
      </div>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'drivers', label: 'Drivers' },
          { key: 'routes', label: 'Routes' },
          { key: 'live', label: 'Live tracking' }
        ]}
      />
      {tab === 'drivers' && <DriversTab />}
      {tab === 'routes' && <RoutesTab />}
      {tab === 'live' && <LiveTab />}
    </div>
  );
}

function DriversTab() {
  const { data, error, loading, load } = useLoad(() => driverAdmin.drivers());
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (loading) return <Spinner />;

  const drivers = data || [];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Btn icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add driver</Btn>
      </div>
      <Card pad={false}>
        {drivers.length === 0 ? (
          <Empty>No drivers yet. Add a driver to start assigning deliveries.</Empty>
        ) : (
          <div className="divide-y divide-border/60">
            {drivers.map((d) => (
              <div key={d.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{d.firstName} {d.lastName}</div>
                  <div className="text-xs text-muted-foreground">
                    {d.email || d.phone || '—'} · {d.vehicleType || 'No vehicle'} {d.vehicleRegistration ? `· ${d.vehicleRegistration}` : ''}
                  </div>
                </div>
                <div className="text-right text-sm">
                  <div className="font-semibold">{d.stats?.delivered ?? 0}/{d.stats?.totalDeliveries ?? 0} delivered</div>
                  <div className="text-xs text-muted-foreground">{Math.round(d.stats?.hoursWorked ?? 0)}h · {d.stats?.distanceKm ?? 0} km</div>
                </div>
                <button onClick={() => setEditing(d)} className="p-2 rounded-lg hover:bg-muted" aria-label="Edit"><Pencil size={15} /></button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {adding && <DriverModal users={[]} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {editing && <DriverModal driver={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function DriverModal({ driver, onClose, onSaved, users = [] }: { driver?: any; onClose: () => void; onSaved: () => void; users?: any[] }) {
  const [userOptions, setUserOptions] = useState<any[]>(users);
  const [f, setF] = useState<any>(driver || { userId: '', firstName: '', lastName: '', phone: '', email: '', licenseNumber: '', vehicleType: '', vehicleRegistration: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!driver) {
      storefrontAdmin.get<any[]>('/api/iam/users').then((u) => setUserOptions(u)).catch(() => {});
    }
  }, [driver]);

  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));

  const save = async () => {
    setBusy(true);
    try {
      if (driver) await driverAdmin.updateDriver(driver.id, f);
      else await driverAdmin.createDriver(f);
      toast.success('Driver saved');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={driver ? 'Edit driver' : 'Add driver'} footer={<Btn loading={busy} onClick={save}>Save</Btn>}>
      <div className="grid grid-cols-2 gap-3">
        {!driver && (
          <Field label="Staff user" className="col-span-2">
            <select className={inputCls} value={f.userId} onChange={(e) => { const u = userOptions.find((x) => String(x.id) === e.target.value); set('userId', e.target.value); if (u) setF((x: any) => ({ ...x, firstName: u.firstName || '', lastName: u.lastName || '', email: u.email || '' })); }}>
              <option value="">Select a staff user…</option>
              {userOptions.map((u) => (
                <option key={u.id} value={u.id}>{u.firstName} {u.lastName} ({u.email})</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="First name">
          <input className={inputCls} value={f.firstName} onChange={(e) => set('firstName', e.target.value)} />
        </Field>
        <Field label="Last name">
          <input className={inputCls} value={f.lastName || ''} onChange={(e) => set('lastName', e.target.value)} />
        </Field>
        <Field label="Phone">
          <input className={inputCls} value={f.phone || ''} onChange={(e) => set('phone', e.target.value)} />
        </Field>
        <Field label="Email">
          <input className={inputCls} value={f.email || ''} onChange={(e) => set('email', e.target.value)} />
        </Field>
        <Field label="Vehicle type">
          <input className={inputCls} value={f.vehicleType || ''} onChange={(e) => set('vehicleType', e.target.value)} placeholder="Van, Luton…" />
        </Field>
        <Field label="Registration">
          <input className={inputCls} value={f.vehicleRegistration || ''} onChange={(e) => set('vehicleRegistration', e.target.value)} />
        </Field>
        <Field label="Licence no.">
          <input className={inputCls} value={f.licenseNumber || ''} onChange={(e) => set('licenseNumber', e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

function RoutesTab() {
  const { data, error, loading, load } = useLoad(() => driverAdmin.routes());
  const drivers = useLoad(() => driverAdmin.drivers());
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (loading) return <Spinner />;

  const routes = data || [];

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Btn icon={<Plus size={16} />} onClick={() => setAdding(true)}>New route</Btn>
      </div>
      <Card pad={false}>
        {routes.length === 0 ? (
          <Empty>No routes yet. Create a route and add delivery stops.</Empty>
        ) : (
          <div className="divide-y divide-border/60">
            {routes.map((r) => (
              <button key={r.id} onClick={() => setSelected(r)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/40">
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{r.name || `Route ${r.routeDate}`}</div>
                  <div className="text-xs text-muted-foreground">{r.routeDate} · Driver #{r.driverId}</div>
                </div>
                <div className="text-sm text-muted-foreground">{r.deliveredStops ?? 0}/{r.totalStops ?? 0} delivered</div>
                <span className={clsx('rounded-full px-2 py-0.5 text-xs font-semibold', r.status === 'completed' ? 'bg-green-100 text-green-800' : r.status === 'in_progress' ? 'bg-blue-100 text-blue-800' : 'bg-neutral-100 text-neutral-700')}>{r.status}</span>
              </button>
            ))}
          </div>
        )}
      </Card>
      {adding && <RouteModal drivers={drivers.data || []} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
      {selected && <RouteDetail routeId={selected.id} onClose={() => { setSelected(null); load(); }} />}
    </div>
  );
}

function RouteModal({ drivers, onClose, onSaved }: { drivers: any[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ driverId: '', routeDate: isoDay(), name: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await driverAdmin.createRoute(f);
      toast.success('Route created');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="New route" footer={<Btn loading={busy} onClick={save}>Create</Btn>}>
      <Field label="Driver">
        <select className={inputCls} value={f.driverId} onChange={(e) => setF({ ...f, driverId: e.target.value })}>
          <option value="">Select driver…</option>
          {drivers.map((d) => (
            <option key={d.id} value={d.id}>{d.firstName} {d.lastName}</option>
          ))}
        </select>
      </Field>
      <Field label="Date">
        <input type="date" className={inputCls} value={f.routeDate} onChange={(e) => setF({ ...f, routeDate: e.target.value })} />
      </Field>
      <Field label="Route name (optional)">
        <input className={inputCls} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Morning run" />
      </Field>
    </Modal>
  );
}

function RouteDetail({ routeId, onClose }: { routeId: string; onClose: () => void }) {
  const { data, error, loading, load } = useLoad(() => driverAdmin.route(routeId));
  const [addingStop, setAddingStop] = useState(false);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;
  if (loading || !data) return <Spinner />;

  const route = data as any;

  return (
    <Modal open onClose={onClose} title={route.name || `Route ${route.routeDate}`} wide footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="mb-3 flex items-center justify-between">
        <div className="text-sm text-muted-foreground">
          Driver: <span className="font-semibold text-foreground">{route.driverName || route.driverId}</span> · {route.routeDate} · {route.status}
        </div>
        <Btn size="sm" icon={<Plus size={15} />} onClick={() => setAddingStop(true)}>Add stop</Btn>
      </div>

      <div className="space-y-2">
        {route.stops?.length === 0 ? (
          <Empty>No stops on this route.</Empty>
        ) : (
          route.stops.map((s: any) => (
            <div key={s.id} className="flex items-center gap-3 rounded-xl border border-border/60 px-3 py-2.5">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{s.sequence}</span>
              <div className="flex-1 min-w-0">
                <div className="truncate text-sm font-medium">{s.customerName || 'Customer'}</div>
                <div className="truncate text-xs text-muted-foreground">{s.addressLine1}, {s.city} {s.postalCode}</div>
              </div>
              <StatusBadge label={s.status} color={STOP_STATUS[s.status] || '#CBD5E1'} />
              <button onClick={async () => { await driverAdmin.deleteStop(s.id); load(); }} className="p-1.5 text-muted-foreground hover:text-red-600" aria-label="Remove stop"><Trash2 size={15} /></button>
            </div>
          ))
        )}
      </div>

      {addingStop && <AddStopModal routeId={routeId} onClose={() => setAddingStop(false)} onSaved={() => { setAddingStop(false); load(); }} />}
    </Modal>
  );
}

function AddStopModal({ routeId, onClose, onSaved }: { routeId: string; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'order' | 'manual'>('order');
  const [storefrontOrderId, setStorefrontOrderId] = useState('');
  const [orders, setOrders] = useState<any[]>([]);
  const [f, setF] = useState({ customerName: '', addressLine1: '', addressLine2: '', city: '', postalCode: '', phone: '', latitude: '', longitude: '', scheduledTime: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    storefrontAdmin.get<any[]>('/api/storefront/admin/orders').then(setOrders).catch(() => setOrders([]));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      if (mode === 'order') {
        if (!storefrontOrderId) throw new Error('Select an order');
        await driverAdmin.addStop(routeId, { storefrontOrderId });
      } else {
        await driverAdmin.addStop(routeId, {
          customerName: f.customerName || null,
          addressLine1: f.addressLine1 || null,
          addressLine2: f.addressLine2 || null,
          city: f.city || null,
          postalCode: f.postalCode || null,
          phone: f.phone || null,
          latitude: f.latitude ? Number(f.latitude) : null,
          longitude: f.longitude ? Number(f.longitude) : null,
          scheduledTime: f.scheduledTime || null
        });
      }
      toast.success('Stop added');
      onSaved();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Add stop" footer={<Btn loading={busy} onClick={save}>Add</Btn>}>
      <div className="mb-4 flex gap-2">
        <Btn size="sm" variant={mode === 'order' ? 'primary' : 'secondary'} onClick={() => setMode('order')}>From order</Btn>
        <Btn size="sm" variant={mode === 'manual' ? 'primary' : 'secondary'} onClick={() => setMode('manual')}>Manual address</Btn>
      </div>

      {mode === 'order' ? (
        <Field label="Storefront order">
          <select className={inputCls} value={storefrontOrderId} onChange={(e) => setStorefrontOrderId(e.target.value)}>
            <option value="">Select an order…</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>{o.orderNumber} — {o.shippingAddress?.firstName} {o.shippingAddress?.lastName} ({o.shippingAddress?.city})</option>
            ))}
          </select>
        </Field>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Customer name" className="col-span-2">
            <input className={inputCls} value={f.customerName} onChange={(e) => setF({ ...f, customerName: e.target.value })} />
          </Field>
          <Field label="Address line 1" className="col-span-2">
            <input className={inputCls} value={f.addressLine1} onChange={(e) => setF({ ...f, addressLine1: e.target.value })} />
          </Field>
          <Field label="City">
            <input className={inputCls} value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} />
          </Field>
          <Field label="Postcode">
            <input className={inputCls} value={f.postalCode} onChange={(e) => setF({ ...f, postalCode: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className={inputCls} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Scheduled time">
            <input type="datetime-local" className={inputCls} value={f.scheduledTime} onChange={(e) => setF({ ...f, scheduledTime: e.target.value })} />
          </Field>
          <Field label="Latitude">
            <input className={inputCls} value={f.latitude} onChange={(e) => setF({ ...f, latitude: e.target.value })} />
          </Field>
          <Field label="Longitude">
            <input className={inputCls} value={f.longitude} onChange={(e) => setF({ ...f, longitude: e.target.value })} />
          </Field>
        </div>
      )}
    </Modal>
  );
}

function LiveTab() {
  const { data, error, loading, load } = useLoad(() => driverAdmin.live());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 15000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    load();
  }, [tick, load]);

  if (error) return <div className="rounded-2xl bg-red-50 text-red-700 p-4 text-sm">{error}</div>;

  const drivers = data || [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">Live positions update every 15 seconds.</p>
        <Btn variant="secondary" icon={<RefreshCw size={16} />} onClick={load}>Refresh</Btn>
      </div>

      <LiveDriversMap drivers={drivers} />

      <Card pad={false}>
        {drivers.length === 0 ? (
          <Empty>No driver has reported a location yet.</Empty>
        ) : (
          <div className="divide-y divide-border/60">
            {drivers.map((d) => (
              <div key={d.driverId} className="flex items-center gap-3 px-4 py-3">
                <MapPin size={16} className="text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{d.name || `Driver #${d.driverId}`}</div>
                  <div className="text-xs text-muted-foreground">{d.latitude?.toFixed(5)}, {d.longitude?.toFixed(5)} · {fmtDateTime(d.recordedAt)}</div>
                </div>
                {d.speed != null && <span className="text-xs text-muted-foreground">{Math.round(d.speed)} km/h</span>}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
