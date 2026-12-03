/* eslint-disable @typescript-eslint/no-explicit-any */
/** Staff API client for the storefront + delivery modules (separate from /api/rabs). */
import axios from 'axios';
import { API_BASE } from '@/lib/api';
import { getSession } from '@/lib/auth';

function headers(extra?: Record<string, string>) {
  const s = getSession();
  return { ...(s?.accessToken ? { Authorization: `Bearer ${s.accessToken}` } : {}), ...(extra || {}) };
}

async function req<T = any>(method: 'get' | 'post' | 'patch' | 'put' | 'delete', path: string, body?: unknown): Promise<T> {
  const { data } = await axios.request({
    method,
    url: `${API_BASE}${path}`,
    headers: headers(),
    ...(body !== undefined ? { data: body } : {})
  });
  return data;
}

export const storefrontAdmin = {
  get<T = any>(path: string): Promise<T> {
    return req('get', path);
  },
  patch<T = any>(path: string, body?: unknown): Promise<T> {
    return req('patch', path, body);
  },
  put<T = any>(path: string, body?: unknown): Promise<T> {
    return req('put', path, body);
  },
  post<T = any>(path: string, body?: unknown): Promise<T> {
    return req('post', path, body);
  },
  del<T = any>(path: string): Promise<T> {
    return req('delete', path);
  }
};

export const storefront = {
  orders: (filter?: Record<string, string>) => {
    const qs = new URLSearchParams(filter || {}).toString();
    return storefrontAdmin.get<any[]>(`/api/storefront/admin/orders${qs ? `?${qs}` : ''}`);
  },
  order: (id: string) => storefrontAdmin.get<any>(`/api/storefront/admin/orders/${id}`),
  updateOrder: (id: string, body: any) => storefrontAdmin.patch<any>(`/api/storefront/admin/orders/${id}`, body),
  settings: () => storefrontAdmin.get<Record<string, string>>('/api/storefront/admin/settings'),
  saveSettings: (entries: Record<string, string>) => storefrontAdmin.put<Record<string, string>>('/api/storefront/admin/settings', entries)
};

export const driverAdmin = {
  drivers: () => storefrontAdmin.get<any[]>('/api/driver/admin/drivers'),
  createDriver: (body: any) => storefrontAdmin.post<any>('/api/driver/admin/drivers', body),
  updateDriver: (id: string, body: any) => storefrontAdmin.patch<any>(`/api/driver/admin/drivers/${id}`, body),
  routes: (driverId?: string) => storefrontAdmin.get<any[]>(`/api/driver/admin/routes${driverId ? `?driverId=${driverId}` : ''}`),
  route: (id: string) => storefrontAdmin.get<any>(`/api/driver/admin/routes/${id}`),
  createRoute: (body: any) => storefrontAdmin.post<any>('/api/driver/admin/routes', body),
  deleteRoute: (id: string) => storefrontAdmin.del(`/api/driver/admin/routes/${id}`),
  addStop: (routeId: string, body: any) => storefrontAdmin.post<any>(`/api/driver/admin/routes/${routeId}/stops`, body),
  updateStop: (stopId: string, body: any) => storefrontAdmin.patch<any>(`/api/driver/admin/stops/${stopId}`, body),
  deleteStop: (stopId: string) => storefrontAdmin.del(`/api/driver/admin/stops/${stopId}`),
  live: () => storefrontAdmin.get<any[]>('/api/driver/admin/live')
};
