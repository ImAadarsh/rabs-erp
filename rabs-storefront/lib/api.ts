import { getSessionId, getToken } from './session';

export const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'http://localhost:4000';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  /** Send the guest session id header (cart). */
  session?: boolean;
}

export async function api<T = any>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = false, session = true } = opts;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  if (auth) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  if (session) {
    const sid = getSessionId();
    if (sid) headers['x-session-id'] = sid;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    throw new ApiError(data?.error?.message || data?.message || 'Request failed', res.status);
  }
  return data as T;
}

// ---- Typed helpers -----------------------------------------------------------------

import type { Product, ProductListResponse, Category, Cart, Address, Order, StorefrontUser, StoreSettings, ShippingMethod } from './types';

export const StorefrontApi = {
  settings: () => api<StoreSettings>('/api/storefront/settings', { session: false }),
  categories: () => api<Category[]>('/api/storefront/categories', { session: false }),

  products: (params: Record<string, string | number | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const s = qs.toString();
    return api<ProductListResponse>(`/api/storefront/products${s ? `?${s}` : ''}`, { session: false });
  },

  product: (id: string) => api<Product>(`/api/storefront/products/${id}`, { session: false }),

  // Cart (guest or authenticated)
  cart: () => api<Cart>('/api/storefront/cart'),
  addToCart: (input: { catalogItemId: string; variantId?: string | null; quantity?: number; options?: Record<string, any> | null }) =>
    api<Cart>('/api/storefront/cart/items', { method: 'POST', body: input }),
  updateCartItem: (id: string, quantity: number) => api<Cart>(`/api/storefront/cart/items/${id}`, { method: 'PATCH', body: { quantity } }),
  removeCartItem: (id: string) => api<Cart>(`/api/storefront/cart/items/${id}`, { method: 'DELETE' }),
  clearCart: () => api<Cart>('/api/storefront/cart', { method: 'DELETE' }),
  mergeCart: () => api<Cart>('/api/storefront/cart/merge', { method: 'POST', auth: true }),

  // Auth
  register: (input: { firstName: string; lastName?: string; email?: string | null; phone?: string | null; password: string; marketingOptIn?: boolean }) =>
    api<{ accessToken: string; user: StorefrontUser }>('/api/storefront/auth/register', { method: 'POST', body: input, session: false }),
  login: (identifier: string, password: string) =>
    api<{ accessToken: string; user: StorefrontUser }>('/api/storefront/auth/login', { method: 'POST', body: { identifier, password }, session: false }),
  requestOtp: (identifier: string, purpose?: string) =>
    api<any>('/api/storefront/auth/otp/request', { method: 'POST', body: { identifier, purpose }, session: false }),
  verifyOtp: (identifier: string, code: string, purpose?: string) =>
    api<{ accessToken: string; user: StorefrontUser }>('/api/storefront/auth/otp/verify', { method: 'POST', body: { identifier, code, purpose }, session: false }),
  googleLogin: (credential: string) =>
    api<{ accessToken: string; user: StorefrontUser }>('/api/storefront/auth/google', { method: 'POST', body: { credential }, session: false }),

  me: () => api<StorefrontUser>('/api/storefront/me', { auth: true }),
  updateMe: (input: Partial<StorefrontUser> & { phone?: string | null }) => api<StorefrontUser>('/api/storefront/me', { method: 'PATCH', body: input, auth: true }),

  // Addresses
  addresses: () => api<Address[]>('/api/storefront/addresses', { auth: true }),
  createAddress: (input: any) => api<Address>('/api/storefront/addresses', { method: 'POST', body: input, auth: true }),
  updateAddress: (id: string, input: any) => api<Address>(`/api/storefront/addresses/${id}`, { method: 'PATCH', body: input, auth: true }),
  deleteAddress: (id: string) => api(`/api/storefront/addresses/${id}`, { method: 'DELETE', auth: true }),

  // Checkout & orders
  checkout: (input: any) => api<any>('/api/storefront/checkout', { method: 'POST', body: input, auth: true }),
  confirmPayment: (id: string) => api<Order>(`/api/storefront/orders/${id}/confirm-payment`, { method: 'POST', auth: true }),
  orders: () => api<Order[]>('/api/storefront/orders', { auth: true }),
  order: (id: string) => api<Order>(`/api/storefront/orders/${id}`, { auth: true }),

  track: (orderNumber: string) => api<any>(`/api/storefront/track/${orderNumber}`, { session: false })
};

export function getStripePublishableKey(settings: StoreSettings | null): string {
  return settings?.payment?.stripePublishableKey || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';
}

export type { ShippingMethod };
