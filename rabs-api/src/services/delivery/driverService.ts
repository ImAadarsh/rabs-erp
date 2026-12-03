/** Delivery driver module: profile, routes, stops, live GPS, proof-of-delivery, shifts, stats. */
import { AppDataSource } from '@config/data-source.js';
import { Driver } from '@entities/delivery/Driver.js';
import { DeliveryRoute } from '@entities/delivery/DeliveryRoute.js';
import { DeliveryStop } from '@entities/delivery/DeliveryStop.js';
import { DeliveryStopPhoto } from '@entities/delivery/DeliveryStopPhoto.js';
import { DriverLocation } from '@entities/delivery/DriverLocation.js';
import { DriverShift } from '@entities/delivery/DriverShift.js';
import { User } from '@entities/iam/User.js';
import { StorefrontOrder } from '@entities/storefront/StorefrontOrder.js';
import { OrderLine } from '@entities/orders/OrderLine.js';
import { bad, conflict, notFound } from '@services/storefront/storefrontCore.js';

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function getOrCreateDriver(orgId: string, userId: string): Promise<Driver> {
  const repo = AppDataSource.getRepository(Driver);
  let driver = await repo.findOne({ where: { organizationId: orgId, userId } });
  if (driver) return driver;

  const user = await AppDataSource.getRepository(User).findOne({ where: { id: userId as any } });
  driver = await repo.save(
    repo.create({
      organizationId: orgId,
      userId,
      firstName: user?.firstName || 'Driver',
      lastName: user?.lastName || null,
      email: user?.email || null,
      phone: null
    })
  );
  return driver;
}

export async function getDriverByUserId(orgId: string, userId: string): Promise<Driver | null> {
  return AppDataSource.getRepository(Driver).findOne({ where: { organizationId: orgId, userId } });
}

export function getDriverOrgId(): string {
  return process.env.STOREFRONT_ORG_ID || '1';
}

// ---- Driver profile + stats --------------------------------------------------------

async function computeStats(orgId: string, driverId: string) {
  const stopsRepo = AppDataSource.getRepository(DeliveryStop);

  const stops = await AppDataSource.query(
    `SELECT status, scheduled_time, delivered_at
       FROM delivery_stops
      WHERE organization_id = ? AND route_id IN (SELECT id FROM delivery_routes WHERE driver_id = ?)`,
    [orgId, driverId]
  );

  const delivered = stops.filter((s: any) => s.status === 'delivered').length;
  const failed = stops.filter((s: any) => s.status === 'failed').length;
  const total = stops.length;

  let onTime = 0;
  let withSchedule = 0;
  for (const s of stops as any[]) {
    if (s.status === 'delivered' && s.scheduled_time && s.delivered_at) {
      withSchedule++;
      if (new Date(s.delivered_at) <= new Date(s.scheduled_time)) onTime++;
    }
  }
  const onTimePercent = withSchedule ? Math.round((onTime / withSchedule) * 100) : null;

  // Distance today (km) from consecutive GPS pings.
  const pings: any[] = await AppDataSource.query(
    `SELECT latitude, longitude FROM driver_locations
      WHERE driver_id = ? AND recorded_at >= CURDATE()
      ORDER BY recorded_at ASC`,
    [driverId]
  );
  let distanceKm = 0;
  for (let i = 1; i < pings.length; i++) {
    distanceKm += haversineMeters(Number(pings[i - 1].latitude), Number(pings[i - 1].longitude), Number(pings[i].latitude), Number(pings[i].longitude)) / 1000;
  }

  // Hours worked from completed shifts.
  const shifts: any[] = await AppDataSource.query(
    `SELECT clock_in_at, clock_out_at FROM driver_shifts WHERE driver_id = ? AND clock_in_at IS NOT NULL AND clock_out_at IS NOT NULL`,
    [driverId]
  );
  let hoursWorked = 0;
  for (const s of shifts) {
    const ms = new Date(s.clock_out_at).getTime() - new Date(s.clock_in_at).getTime();
    if (ms > 0) hoursWorked += ms / 3600000;
  }

  return {
    totalDeliveries: total,
    delivered,
    failed,
    pending: total - delivered - failed,
    onTimePercent,
    distanceKm: Math.round(distanceKm * 10) / 10,
    hoursWorked: Math.round(hoursWorked * 10) / 10
  };
}

export async function driverProfile(orgId: string, userId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const stats = await computeStats(orgId, String(driver.id));
  return {
    id: String(driver.id),
    firstName: driver.firstName,
    lastName: driver.lastName,
    phone: driver.phone,
    email: driver.email,
    licenseNumber: driver.licenseNumber,
    vehicleType: driver.vehicleType,
    vehicleRegistration: driver.vehicleRegistration,
    avatarUrl: driver.avatarUrl,
    status: driver.status,
    stats
  };
}

export async function updateDriverProfile(orgId: string, userId: string, input: {
  firstName?: string;
  lastName?: string | null;
  phone?: string | null;
  vehicleType?: string | null;
  vehicleRegistration?: string | null;
}) {
  const driver = await getOrCreateDriver(orgId, userId);
  const patch: Partial<Driver> = {};
  if (input.firstName?.trim()) patch.firstName = input.firstName.trim();
  if (input.lastName !== undefined) patch.lastName = input.lastName?.trim() || null;
  if (input.phone !== undefined) patch.phone = input.phone || null;
  if (input.vehicleType !== undefined) patch.vehicleType = input.vehicleType || null;
  if (input.vehicleRegistration !== undefined) patch.vehicleRegistration = input.vehicleRegistration || null;
  await AppDataSource.getRepository(Driver).update({ id: driver.id }, patch);
  return driverProfile(orgId, userId);
}

// ---- Routes & stops (driver-facing) -----------------------------------------------

async function stopPayload(stop: DeliveryStop, includeOrderItems = false) {
  let orderItems: any[] | null = null;
  if (includeOrderItems) {
    if (stop.storefrontOrderId) {
      const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { id: stop.storefrontOrderId as any } });
      orderItems = sf ? sf.items : null;
    } else if (stop.orderId) {
      const lines = await AppDataSource.getRepository(OrderLine).find({ where: { order: { id: stop.orderId } } });
      orderItems = lines.map((l) => ({ sku: l.sku, name: l.name, quantity: l.quantity }));
    }
  }
  const photos = await AppDataSource.getRepository(DeliveryStopPhoto).find({ where: { stopId: stop.id as any }, order: { id: 'ASC' } });
  return {
    id: String(stop.id),
    routeId: String(stop.routeId),
    orderId: stop.orderId ? String(stop.orderId) : null,
    storefrontOrderId: stop.storefrontOrderId ? String(stop.storefrontOrderId) : null,
    sequence: stop.sequence,
    status: stop.status,
    customerName: stop.customerName,
    addressLine1: stop.addressLine1,
    addressLine2: stop.addressLine2,
    city: stop.city,
    postalCode: stop.postalCode,
    phone: stop.phone,
    latitude: stop.latitude,
    longitude: stop.longitude,
    scheduledTime: stop.scheduledTime,
    arrivedAt: stop.arrivedAt,
    deliveredAt: stop.deliveredAt,
    signatureUrl: stop.signatureUrl,
    notes: stop.notes,
    reason: stop.reason,
    items: orderItems,
    photos: photos.map((p) => ({ id: String(p.id), url: p.photoUrl, kind: p.kind }))
  };
}

export async function listDriverRoutes(orgId: string, userId: string, date?: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const qb = AppDataSource.getRepository(DeliveryRoute)
    .createQueryBuilder('r')
    .where('r.organizationId = :orgId', { orgId })
    .andWhere('r.driverId = :driverId', { driverId: String(driver.id) });
  if (date) qb.andWhere('r.routeDate = :date', { date });
  qb.orderBy('r.routeDate', 'DESC').addOrderBy('r.id', 'DESC');

  const routes = await qb.getMany();
  const rows: any[] = await AppDataSource.query(
    `SELECT route_id, COUNT(*) AS total, SUM(status = 'delivered') AS delivered
       FROM delivery_stops WHERE route_id IN (${routes.length ? routes.map(() => '?').join(',') : 'NULL'})
       GROUP BY route_id`,
    routes.map((r) => String(r.id))
  );
  const counts = new Map(rows.map((r) => [String(r.route_id), { total: Number(r.total), delivered: Number(r.delivered || 0) }]));

  return routes.map((r) => {
    const c = counts.get(String(r.id)) || { total: 0, delivered: 0 };
    return {
      id: String(r.id),
      routeDate: r.routeDate,
      name: r.name,
      status: r.status,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      notes: r.notes,
      totalStops: c.total,
      deliveredStops: c.delivered
    };
  });
}

export async function getDriverRoute(orgId: string, userId: string, routeId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({
    where: { id: routeId as any, organizationId: orgId, driverId: String(driver.id) }
  });
  if (!route) throw notFound('Route');
  const stops = await AppDataSource.getRepository(DeliveryStop).find({
    where: { routeId: route.id as any },
    order: { sequence: 'ASC', id: 'ASC' }
  });
  const resolved = await Promise.all(stops.map((s) => stopPayload(s, true)));
  return {
    id: String(route.id),
    routeDate: route.routeDate,
    name: route.name,
    status: route.status,
    startedAt: route.startedAt,
    completedAt: route.completedAt,
    notes: route.notes,
    stops: resolved
  };
}

export async function getDriverStop(orgId: string, userId: string, stopId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const stop = await AppDataSource.getRepository(DeliveryStop).findOne({ where: { id: stopId as any } });
  if (!stop) throw notFound('Stop');
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: stop.routeId as any } });
  if (!route || String(route.driverId) !== String(driver.id)) throw notFound('Stop');
  return stopPayload(stop, true);
}

export async function startRoute(orgId: string, userId: string, routeId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const repo = AppDataSource.getRepository(DeliveryRoute);
  const route = await repo.findOne({ where: { id: routeId as any, driverId: String(driver.id) } });
  if (!route) throw notFound('Route');
  if (route.status === 'completed') throw conflict('Route already completed');
  await repo.update({ id: route.id }, { status: 'in_progress', startedAt: route.startedAt || new Date() });
  return getDriverRoute(orgId, userId, routeId);
}

export async function completeRoute(orgId: string, userId: string, routeId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const repo = AppDataSource.getRepository(DeliveryRoute);
  const route = await repo.findOne({ where: { id: routeId as any, driverId: String(driver.id) } });
  if (!route) throw notFound('Route');
  await repo.update({ id: route.id }, { status: 'completed', completedAt: new Date() });
  return getDriverRoute(orgId, userId, routeId);
}

export async function updateStopStatus(
  orgId: string,
  userId: string,
  stopId: string,
  input: { status: DeliveryStop['status']; reason?: string | null; notes?: string | null }
) {
  const driver = await getOrCreateDriver(orgId, userId);
  const stopRepo = AppDataSource.getRepository(DeliveryStop);
  const stop = await stopRepo.findOne({ where: { id: stopId as any } });
  if (!stop) throw notFound('Stop');
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: stop.routeId as any } });
  if (!route || String(route.driverId) !== String(driver.id)) throw notFound('Stop');

  const patch: Partial<DeliveryStop> = { status: input.status };
  if (input.status === 'arrived') patch.arrivedAt = stop.arrivedAt || new Date();
  if (input.status === 'delivered') patch.deliveredAt = new Date();
  if (input.reason !== undefined) patch.reason = input.reason || null;
  if (input.notes !== undefined) patch.notes = input.notes || null;
  await stopRepo.update({ id: stop.id }, patch);

  if (input.status === 'delivered' && stop.storefrontOrderId) {
    await AppDataSource.getRepository(StorefrontOrder).update(
      { id: stop.storefrontOrderId as any },
      { status: 'completed' }
    );
  }

  if (route.status === 'planned') {
    await AppDataSource.getRepository(DeliveryRoute).update({ id: route.id }, { status: 'in_progress', startedAt: new Date() });
  }

  return stopPayload((await stopRepo.findOne({ where: { id: stop.id } }))!, true);
}

export async function addStopPhoto(orgId: string, userId: string, stopId: string, photoUrl: string, kind: 'before' | 'after' | 'signature' = 'after') {
  const driver = await getOrCreateDriver(orgId, userId);
  const stop = await AppDataSource.getRepository(DeliveryStop).findOne({ where: { id: stopId as any } });
  if (!stop) throw notFound('Stop');
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: stop.routeId as any } });
  if (!route || String(route.driverId) !== String(driver.id)) throw notFound('Stop');

  const photo = await AppDataSource.getRepository(DeliveryStopPhoto).save(
    AppDataSource.getRepository(DeliveryStopPhoto).create({ stopId: String(stop.id), photoUrl, kind })
  );
  return { id: String(photo.id), url: photo.photoUrl, kind: photo.kind };
}

export async function addStopSignature(orgId: string, userId: string, stopId: string, signatureUrl: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const stopRepo = AppDataSource.getRepository(DeliveryStop);
  const stop = await stopRepo.findOne({ where: { id: stopId as any } });
  if (!stop) throw notFound('Stop');
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: stop.routeId as any } });
  if (!route || String(route.driverId) !== String(driver.id)) throw notFound('Stop');
  await stopRepo.update({ id: stop.id }, { signatureUrl });
  return stopPayload((await stopRepo.findOne({ where: { id: stop.id } }))!, true);
}

export async function postLocation(
  orgId: string,
  userId: string,
  input: { latitude: number; longitude: number; bearing?: number | null; speed?: number | null; accuracy?: number | null }
) {
  if (typeof input.latitude !== 'number' || typeof input.longitude !== 'number') throw bad('latitude/longitude required');
  if (input.latitude < -90 || input.latitude > 90 || input.longitude < -180 || input.longitude > 180) throw bad('Invalid coordinates');
  const driver = await getOrCreateDriver(orgId, userId);
  const loc = await AppDataSource.getRepository(DriverLocation).save(
    AppDataSource.getRepository(DriverLocation).create({
      driverId: String(driver.id),
      latitude: input.latitude,
      longitude: input.longitude,
      bearing: input.bearing ?? null,
      speed: input.speed ?? null,
      accuracy: input.accuracy ?? null,
      recordedAt: new Date()
    })
  );
  return { ok: true, id: String(loc.id), recordedAt: loc.recordedAt };
}

// ---- Shifts ------------------------------------------------------------------------

export async function shiftStatus(orgId: string, userId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const active = await AppDataSource.getRepository(DriverShift).findOne({
    where: { organizationId: orgId, driverId: String(driver.id), status: 'active' },
    order: { id: 'DESC' }
  });
  return { onShift: !!active, shiftId: active ? String(active.id) : null, clockInAt: active?.clockInAt || null };
}

export async function clockIn(orgId: string, userId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const active = await AppDataSource.getRepository(DriverShift).findOne({
    where: { organizationId: orgId, driverId: String(driver.id), status: 'active' }
  });
  if (active) throw conflict('Already clocked in');
  const shift = await AppDataSource.getRepository(DriverShift).save(
    AppDataSource.getRepository(DriverShift).create({ organizationId: orgId, driverId: String(driver.id), clockInAt: new Date(), status: 'active' })
  );
  return { onShift: true, shiftId: String(shift.id), clockInAt: shift.clockInAt };
}

export async function clockOut(orgId: string, userId: string) {
  const driver = await getOrCreateDriver(orgId, userId);
  const active = await AppDataSource.getRepository(DriverShift).findOne({
    where: { organizationId: orgId, driverId: String(driver.id), status: 'active' }
  });
  if (!active) throw conflict('Not clocked in');
  await AppDataSource.getRepository(DriverShift).update({ id: active.id }, { clockOutAt: new Date(), status: 'completed' });
  return { onShift: false, shiftId: String(active.id), clockOutAt: new Date() };
}

// ---- Admin (M2 panels / ERP) -------------------------------------------------------

export async function listDrivers(orgId: string) {
  const drivers = await AppDataSource.getRepository(Driver).find({
    where: { organizationId: orgId },
    order: { firstName: 'ASC' }
  });
  const result = [];
  for (const d of drivers) {
    const stats = await computeStats(orgId, String(d.id));
    result.push({
      id: String(d.id),
      userId: String(d.userId),
      firstName: d.firstName,
      lastName: d.lastName,
      phone: d.phone,
      email: d.email,
      licenseNumber: d.licenseNumber,
      vehicleType: d.vehicleType,
      vehicleRegistration: d.vehicleRegistration,
      status: d.status,
      stats
    });
  }
  return result;
}

export async function createDriver(orgId: string, input: {
  userId: string;
  firstName?: string;
  lastName?: string | null;
  phone?: string | null;
  email?: string | null;
  licenseNumber?: string | null;
  vehicleType?: string | null;
  vehicleRegistration?: string | null;
}) {
  const user = await AppDataSource.getRepository(User).findOne({ where: { id: input.userId as any } });
  if (!user) throw notFound('User');
  const repo = AppDataSource.getRepository(Driver);
  const existing = await repo.findOne({ where: { organizationId: orgId, userId: input.userId } });
  if (existing) throw conflict('A driver profile already exists for this user');
  const d = await repo.save(
    repo.create({
      organizationId: orgId,
      userId: input.userId,
      firstName: input.firstName || user.firstName || 'Driver',
      lastName: input.lastName ?? user.lastName ?? null,
      phone: input.phone ?? null,
      email: input.email ?? user.email ?? null,
      licenseNumber: input.licenseNumber || null,
      vehicleType: input.vehicleType || null,
      vehicleRegistration: input.vehicleRegistration || null
    })
  );
  return { id: String(d.id), userId: String(d.userId), firstName: d.firstName, lastName: d.lastName };
}

export async function updateDriver(orgId: string, driverId: string, input: Partial<{
  firstName: string;
  lastName: string | null;
  phone: string | null;
  email: string | null;
  licenseNumber: string | null;
  vehicleType: string | null;
  vehicleRegistration: string | null;
  status: Driver['status'];
}>) {
  const repo = AppDataSource.getRepository(Driver);
  const driver = await repo.findOne({ where: { id: driverId as any, organizationId: orgId } });
  if (!driver) throw notFound('Driver');
  const patch: Partial<Driver> = {};
  if (input.firstName?.trim()) patch.firstName = input.firstName.trim();
  if (input.lastName !== undefined) patch.lastName = input.lastName?.trim() || null;
  if (input.phone !== undefined) patch.phone = input.phone || null;
  if (input.email !== undefined) patch.email = input.email || null;
  if (input.licenseNumber !== undefined) patch.licenseNumber = input.licenseNumber || null;
  if (input.vehicleType !== undefined) patch.vehicleType = input.vehicleType || null;
  if (input.vehicleRegistration !== undefined) patch.vehicleRegistration = input.vehicleRegistration || null;
  if (input.status) patch.status = input.status;
  await repo.update({ id: driver.id }, patch);
  return { id: String(driver.id), ...patch };
}

export async function listRoutes(orgId: string, driverId?: string) {
  const qb = AppDataSource.getRepository(DeliveryRoute)
    .createQueryBuilder('r')
    .where('r.organizationId = :orgId', { orgId });
  if (driverId) qb.andWhere('r.driverId = :driverId', { driverId });
  qb.orderBy('r.routeDate', 'DESC').addOrderBy('r.id', 'DESC');
  const routes = await qb.getMany();
  const rows: any[] = await AppDataSource.query(
    `SELECT route_id, COUNT(*) AS total, SUM(status = 'delivered') AS delivered
       FROM delivery_stops WHERE route_id IN (${routes.length ? routes.map(() => '?').join(',') : 'NULL'})
       GROUP BY route_id`,
    routes.map((r) => String(r.id))
  );
  const counts = new Map(rows.map((r) => [String(r.route_id), { total: Number(r.total), delivered: Number(r.delivered || 0) }]));
  return routes.map((r) => {
    const c = counts.get(String(r.id)) || { total: 0, delivered: 0 };
    return {
      id: String(r.id),
      driverId: String(r.driverId),
      routeDate: r.routeDate,
      name: r.name,
      status: r.status,
      totalStops: c.total,
      deliveredStops: c.delivered,
      startedAt: r.startedAt,
      completedAt: r.completedAt,
      notes: r.notes
    };
  });
}

export async function createRoute(orgId: string, input: {
  driverId: string;
  routeDate: string;
  name?: string | null;
  notes?: string | null;
}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.routeDate)) throw bad('routeDate must be YYYY-MM-DD');
  const driver = await AppDataSource.getRepository(Driver).findOne({ where: { id: input.driverId as any, organizationId: orgId } });
  if (!driver) throw notFound('Driver');
  const route = await AppDataSource.getRepository(DeliveryRoute).save(
    AppDataSource.getRepository(DeliveryRoute).create({
      organizationId: orgId,
      driverId: input.driverId,
      routeDate: input.routeDate,
      name: input.name || null,
      notes: input.notes || null,
      status: 'planned'
    })
  );
  return { id: String(route.id), driverId: String(route.driverId), routeDate: route.routeDate, status: route.status };
}

export async function addStopToRoute(orgId: string, routeId: string, input: {
  orderId?: string | null;
  storefrontOrderId?: string | null;
  customerName?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  postalCode?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  scheduledTime?: string | null;
  sequence?: number;
}) {
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: routeId as any, organizationId: orgId } });
  if (!route) throw notFound('Route');

  // Resolve address from storefront order if not provided.
  let line1 = input.addressLine1;
  let line2 = input.addressLine2;
  let city = input.city;
  let postal = input.postalCode;
  let phone = input.phone;
  let name = input.customerName;
  let sfOrderId = input.storefrontOrderId || null;
  let orderId = input.orderId || null;

  if (!line1 && sfOrderId) {
    const sf = await AppDataSource.getRepository(StorefrontOrder).findOne({ where: { id: sfOrderId as any } });
    if (sf) {
      const a = sf.shippingAddress as any;
      name = name || a?.firstName ? `${a.firstName || ''} ${a.lastName || ''}`.trim() : null;
      line1 = line1 || a?.addressLine1;
      line2 = line2 || a?.addressLine2;
      city = city || a?.city;
      postal = postal || a?.postalCode;
      phone = phone || a?.phone;
      orderId = orderId || sf.orderId;
    }
  }

  const maxSeq: any[] = await AppDataSource.query(
    'SELECT COALESCE(MAX(sequence), -1) AS m FROM delivery_stops WHERE route_id = ?',
    [routeId]
  );
  const sequence = input.sequence ?? Number(maxSeq[0]?.m) + 1;

  const stop = await AppDataSource.getRepository(DeliveryStop).save(
    AppDataSource.getRepository(DeliveryStop).create({
      organizationId: orgId,
      routeId,
      orderId: orderId || null,
      storefrontOrderId: sfOrderId,
      sequence,
      status: 'pending',
      customerName: name || null,
      addressLine1: line1 || null,
      addressLine2: line2 || null,
      city: city || null,
      postalCode: postal || null,
      phone: phone || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      scheduledTime: input.scheduledTime ? new Date(input.scheduledTime) : null
    })
  );
  return stopPayload(stop, true);
}

export async function updateStop(orgId: string, stopId: string, input: Partial<{
  sequence: number;
  status: DeliveryStop['status'];
  customerName: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  phone: string | null;
  latitude: number | null;
  longitude: number | null;
  scheduledTime: string | null;
  reason: string | null;
}>) {
  const repo = AppDataSource.getRepository(DeliveryStop);
  const stop = await repo.findOne({ where: { id: stopId as any, organizationId: orgId } });
  if (!stop) throw notFound('Stop');
  const patch: Partial<DeliveryStop> = {};
  if (input.sequence !== undefined) patch.sequence = input.sequence;
  if (input.status) patch.status = input.status;
  if (input.customerName !== undefined) patch.customerName = input.customerName || null;
  if (input.addressLine1 !== undefined) patch.addressLine1 = input.addressLine1 || null;
  if (input.addressLine2 !== undefined) patch.addressLine2 = input.addressLine2 || null;
  if (input.city !== undefined) patch.city = input.city || null;
  if (input.postalCode !== undefined) patch.postalCode = input.postalCode || null;
  if (input.phone !== undefined) patch.phone = input.phone || null;
  if (input.latitude !== undefined) patch.latitude = input.latitude;
  if (input.longitude !== undefined) patch.longitude = input.longitude;
  if (input.scheduledTime !== undefined) patch.scheduledTime = input.scheduledTime ? new Date(input.scheduledTime) : null;
  if (input.reason !== undefined) patch.reason = input.reason || null;
  await repo.update({ id: stop.id }, patch);
  return stopPayload((await repo.findOne({ where: { id: stop.id } }))!, true);
}

export async function deleteStop(orgId: string, stopId: string) {
  const repo = AppDataSource.getRepository(DeliveryStop);
  const stop = await repo.findOne({ where: { id: stopId as any, organizationId: orgId } });
  if (!stop) throw notFound('Stop');
  await AppDataSource.getRepository(DeliveryStopPhoto).delete({ stopId: stop.id as any });
  await repo.remove(stop);
  return { ok: true };
}

export async function deleteRoute(orgId: string, routeId: string) {
  const repo = AppDataSource.getRepository(DeliveryRoute);
  const route = await repo.findOne({ where: { id: routeId as any, organizationId: orgId } });
  if (!route) throw notFound('Route');
  const stops = await AppDataSource.getRepository(DeliveryStop).find({ where: { routeId: route.id as any } });
  for (const s of stops) {
    await AppDataSource.getRepository(DeliveryStopPhoto).delete({ stopId: s.id as any });
  }
  await AppDataSource.getRepository(DeliveryStop).delete({ routeId: route.id as any });
  await repo.remove(route);
  return { ok: true };
}

/** Latest location per active driver (live map for ERP). */
export async function liveDriverLocations(orgId: string) {
  const rows: any[] = await AppDataSource.query(
    `SELECT dl.driver_id AS driverId, d.first_name AS firstName, d.last_name AS lastName,
            dl.latitude, dl.longitude, dl.bearing, dl.speed, dl.accuracy, dl.recorded_at AS recordedAt
       FROM driver_locations dl
       JOIN (
         SELECT driver_id, MAX(recorded_at) AS latest
           FROM driver_locations GROUP BY driver_id
       ) x ON x.driver_id = dl.driver_id AND x.latest = dl.recorded_at
       JOIN drivers d ON d.id = dl.driver_id
      WHERE d.organization_id = ?
      ORDER BY dl.recorded_at DESC`,
    [orgId]
  );
  return rows.map((r) => ({
    driverId: String(r.driverId),
    name: `${r.firstName || ''} ${r.lastName || ''}`.trim(),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    bearing: r.bearing,
    speed: r.speed,
    accuracy: r.accuracy,
    recordedAt: r.recordedAt
  }));
}

/** Route plan + driver's latest position for the live-tracking map. */
export async function adminRouteDetail(orgId: string, routeId: string) {
  const route = await AppDataSource.getRepository(DeliveryRoute).findOne({ where: { id: routeId as any, organizationId: orgId } });
  if (!route) throw notFound('Route');
  const stops = await AppDataSource.getRepository(DeliveryStop).find({ where: { routeId: route.id as any }, order: { sequence: 'ASC' } });
  const resolved = await Promise.all(stops.map((s) => stopPayload(s, true)));

  const driver = await AppDataSource.getRepository(Driver).findOne({ where: { id: route.driverId as any } });
  let latestLocation: any = null;
  if (driver) {
    const loc = await AppDataSource.query(
      `SELECT latitude, longitude, bearing, speed, recorded_at FROM driver_locations WHERE driver_id = ? ORDER BY recorded_at DESC LIMIT 1`,
      [String(driver.id)]
    );
    if (loc.length) latestLocation = { latitude: Number(loc[0].latitude), longitude: Number(loc[0].longitude), recordedAt: loc[0].recorded_at };
  }

  return {
    id: String(route.id),
    driverId: String(route.driverId),
    driverName: driver ? `${driver.firstName} ${driver.lastName || ''}`.trim() : null,
    routeDate: route.routeDate,
    name: route.name,
    status: route.status,
    latestLocation,
    stops: resolved
  };
}
