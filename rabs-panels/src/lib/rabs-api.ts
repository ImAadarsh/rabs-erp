/* eslint-disable @typescript-eslint/no-explicit-any */
import axios from 'axios';
import { API_BASE } from '@/lib/api';
import { getSession } from '@/lib/auth';

const BASE = `${API_BASE}/api/rabs`;

function headers(extra?: Record<string, string>) {
  const s = getSession();
  return { ...(s?.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {}), ...(extra || {}) };
}

export const rabs = {
  async get<T = any>(path: string, params?: Record<string, unknown>): Promise<T> {
    const { data } = await axios.get(`${BASE}${path}`, { headers: headers(), params });
    return data;
  },
  async post<T = any>(path: string, body?: unknown): Promise<T> {
    const { data } = await axios.post(`${BASE}${path}`, body ?? {}, { headers: headers() });
    return data;
  },
  async patch<T = any>(path: string, body?: unknown): Promise<T> {
    const { data } = await axios.patch(`${BASE}${path}`, body ?? {}, { headers: headers() });
    return data;
  },
  async put<T = any>(path: string, body?: unknown): Promise<T> {
    const { data } = await axios.put(`${BASE}${path}`, body ?? {}, { headers: headers() });
    return data;
  },
  async del<T = any>(path: string, body?: unknown): Promise<T> {
    const { data } = await axios.delete(`${BASE}${path}`, { headers: headers(), ...(body ? { data: body } : {}) });
    return data;
  },
  /** Fetch a binary file (PDF) with the staff token and return it as a Blob. */
  async blob(path: string, params?: Record<string, unknown>): Promise<Blob> {
    const { data } = await axios.get(`${BASE}${path}`, { headers: headers(), params, responseType: 'blob' });
    return data as Blob;
  },
  async upload<T = any>(path: string, files: File[], fields?: Record<string, string>): Promise<T> {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    Object.entries(fields || {}).forEach(([k, v]) => fd.append(k, v));
    const { data } = await axios.post(`${BASE}${path}`, fd, { headers: headers() });
    return data;
  }
};

/** Friendly message from an API error (server already phrases validation errors for staff). */
export function errMsg(e: any, fallback = 'Something went wrong. Please try again.'): string {
  const m = e?.response?.data?.error?.message ?? e?.response?.data?.message;
  if (m) return String(m);
  if (e?.code === 'ERR_NETWORK') return 'Cannot reach the server — check your connection and try again.';
  return e?.message && !String(e.message).startsWith('Request failed') ? e.message : fallback;
}

export const gbp = (n: number | null | undefined) =>
  n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });

export const num = (n: number | null | undefined, dp = 2) =>
  n === null || n === undefined ? '—' : Number(n).toLocaleString('en-GB', { maximumFractionDigits: dp, minimumFractionDigits: 0 });

export function fmtDate(v?: string | Date | null) {
  if (!v) return '—';
  const s = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00` : v;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export function fmtDateTime(v?: string | Date | null) {
  if (!v) return '—';
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function fmtTime(v?: string | Date | null) {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** yyyy-mm-dd in the browser's local time. */
export function isoDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDay(d);
}

export const UNIT_LABEL: Record<string, string> = { m2: 'm²', sqyd: 'sq yd', linear_m: 'm', item: 'item', pack: 'pack', roll: 'roll' };

export type AreaUnit = 'm2' | 'sqyd';
export type SlotDef = { key: string; label: string; startTime: string; endTime: string };
const SQYD_PER_M2 = 1.19599;
export const areaUnitLabel = (u: AreaUnit) => (u === 'sqyd' ? 'sq yd' : 'm²');
export const unitOf = (u: unknown, fallback: unknown = 'm2'): AreaUnit => (u === 'sqyd' || (u !== 'm2' && fallback === 'sqyd') ? 'sqyd' : 'm2');

/** One area in the preferred unit, e.g. "18.4 m²" or "22 sq yd" (derives the other unit if the API only sent m²). */
export function areaText(m2: number | null | undefined, sqyd: number | null | undefined, unit: AreaUnit = 'm2') {
  const v = unit === 'sqyd' ? (sqyd ?? (m2 !== null && m2 !== undefined ? m2 * SQYD_PER_M2 : null)) : (m2 ?? (sqyd !== null && sqyd !== undefined ? sqyd / SQYD_PER_M2 : null));
  return v === null || v === undefined ? '—' : `${num(v)} ${areaUnitLabel(unit)}`;
}

/** Preferred unit first, other unit second: "22 sq yd · 18.4 m²". */
export function areaBoth(m2: number | null | undefined, sqyd: number | null | undefined, unit: AreaUnit = 'm2') {
  return `${areaText(m2, sqyd, unit)} · ${areaText(m2, sqyd, unit === 'sqyd' ? 'm2' : 'sqyd')}`;
}

export type Status = { code: string; label: string; color: string; textColor: string; nextActionLabel?: string | null; isActive?: boolean; stage?: string };

export type RabsMeta = {
  me: { id: string; roles: string[]; permissions: string[] };
  statuses: Status[];
  progressSteps: Array<{ key: string; label: string }>;
  products: any[];
  categories: string[];
  labourRules: any[];
  staff: Array<{ id: string; email: string; name: string; roles: string[]; status: string }>;
  roomTypes: string[];
  leadSources: string[];
  appointmentPurposes: Array<{ value: string; label: string }>;
  notifyChannels?: { email?: boolean; whatsapp?: boolean; whatsappProvider?: string | null; sms?: boolean; push?: boolean; calendar?: boolean };
  capabilities: Array<{ key: string; label: string }>;
  rabsRoles: Array<{ code: string; name: string; description: string }>;
  settings: {
    vatRate: number;
    depositMode: string;
    depositPercent: number;
    defaultDeliveryCharge: number;
    quoteValidityDays: number;
    documentFooter: string | null;
    quoteTerms: string | null;
    companyDetails: Record<string, string> | null;
    autoCloseWhenPaid: boolean;
    defaultAreaUnit?: AreaUnit;
    printDefaults?: { hideMeasurements: boolean; hideCustomerDetails: boolean };
    letterhead?: Record<string, any> | null;
    appointmentSlots?: { appointmentSlots?: SlotDef[]; fittingSlots?: SlotDef[]; allowCustomerSlotChoice?: boolean } | null;
    shippingOptions?: Array<{ code: string; label: string; cost: number; description?: string }>;
  };
  roomCategories?: Array<{ id: string; name: string; sortOrder: number; isActive: boolean }>;
  storage: 's3' | 'local';
  today: string;
};
