/* eslint-disable @typescript-eslint/no-explicit-any */
import { BRAND } from '@/lib/brand';

/** Document letterhead as the panels use it (quotes, invoices, print view, live preview). */
export type Letterhead = {
  logoUrl: string;
  businessName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  vatNumber: string;
  companyNumber: string;
  bankDetails: string;
  footer: string;
  terms: string;
  primaryColor: string;
  accentColor: string;
};

export const DEFAULT_LOGO = '/brand/rabs-circle.png';
export const BRAND_CRIMSON = '#A31F24';
export const BRAND_GOLD = '#D4AF37';

export const DEFAULT_LETTERHEAD: Letterhead = {
  logoUrl: '',
  businessName: BRAND.name,
  tagline: BRAND.tagline,
  address: BRAND.address,
  phone: BRAND.phone,
  email: BRAND.email,
  website: BRAND.website,
  vatNumber: '',
  companyNumber: '',
  bankDetails: '',
  footer: '',
  terms: '',
  primaryColor: BRAND_CRIMSON,
  accentColor: BRAND_GOLD
};

const str = (v: any) => (v === null || v === undefined ? '' : String(v));
const pick = (o: any, ...keys: string[]) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return str(Array.isArray(o[k]) ? o[k].join('\n') : o[k]);
  return '';
};

/**
 * Build a letterhead from whatever the API returns. Accepts a dedicated letterhead object
 * (`{ letterhead }` / flat) or the legacy settings shape (`companyDetails`, `documentFooter`, `quoteTerms`).
 */
export function letterheadFrom(src: any): Letterhead {
  const lh = src?.letterhead ?? src?.settings?.letterhead ?? src ?? {};
  const cd = src?.companyDetails ?? lh?.companyDetails ?? src?.settings?.companyDetails ?? {};
  const d = DEFAULT_LETTERHEAD;
  return {
    logoUrl: pick(lh, 'logoUrl', 'logo') || pick(cd, 'logoUrl', 'logo'),
    businessName: pick(lh, 'businessName', 'name', 'companyName') || pick(cd, 'name', 'businessName') || d.businessName,
    tagline: pick(lh, 'tagline') || pick(cd, 'tagline') || d.tagline,
    address: pick(lh, 'address', 'addressLines') || pick(cd, 'address'),
    phone: pick(lh, 'phone') || pick(cd, 'phone') || d.phone,
    email: pick(lh, 'email') || pick(cd, 'email'),
    website: pick(lh, 'website') || pick(cd, 'website'),
    vatNumber: pick(lh, 'vatNo', 'vatNumber', 'vat') || pick(cd, 'vatNumber'),
    companyNumber: pick(lh, 'companyNo', 'companyNumber') || pick(cd, 'companyNumber'),
    bankDetails: pick(lh, 'bankDetails') || pick(cd, 'bankDetails'),
    footer: pick(lh, 'footer', 'footerText', 'documentFooter') || str(src?.documentFooter ?? src?.settings?.documentFooter),
    terms: pick(lh, 'terms', 'termsText', 'quoteTerms') || str(src?.quoteTerms ?? src?.settings?.quoteTerms),
    primaryColor: pick(lh, 'primaryColor', 'primaryColour', 'brandColor') || pick(cd, 'primaryColor') || d.primaryColor,
    accentColor: pick(lh, 'accentColor', 'accentColour') || pick(cd, 'accentColor') || d.accentColor
  };
}

/** Payload for the legacy settings endpoint (works without any new API). */
export function letterheadToSettings(l: Letterhead, existing?: Record<string, string> | null) {
  const cd: Record<string, string> = {
    name: l.businessName,
    tagline: l.tagline,
    address: l.address,
    phone: l.phone,
    email: l.email,
    website: l.website,
    vatNumber: l.vatNumber,
    companyNumber: l.companyNumber,
    bankDetails: l.bankDetails,
    logoUrl: l.logoUrl,
    primaryColor: l.primaryColor,
    accentColor: l.accentColor
  };
  return {
    // Keep any other company keys already stored; blank fields remove their key.
    companyDetails: Object.fromEntries(Object.entries({ ...(existing || {}), ...cd }).filter(([, v]) => v !== '' && v !== null && v !== undefined)),
    documentFooter: l.footer || null,
    quoteTerms: l.terms || null
  };
}

/** Payload for PUT /admin/letterhead (contract §14). Tagline and bank details live in settings.companyDetails only. */
export function letterheadToPayload(l: Letterhead) {
  return {
    logoUrl: l.logoUrl || null,
    businessName: l.businessName || null,
    address: l.address || null,
    addressLines: l.address ? l.address.split('\n').map((x) => x.trim()).filter(Boolean) : [],
    phone: l.phone || null,
    email: l.email || null,
    website: l.website || null,
    vatNo: l.vatNumber || null,
    companyNo: l.companyNumber || null,
    footer: l.footer || null,
    terms: l.terms || null,
    primaryColor: l.primaryColor,
    accentColor: l.accentColor
  };
}
