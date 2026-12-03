/** Storefront CMS settings (store info, hero, shipping methods, tax, payment methods, legal pages). */
import { AppDataSource } from '@config/data-source.js';
import { StorefrontSetting } from '@entities/storefront/StorefrontSetting.js';
import { storefrontOrgId } from './storefrontCore.js';

export interface ShippingMethod {
  code: string;
  name: string;
  price: number;
  etaLabel: string | null;
  freeOverAmount: number | null;
}

export const DEFAULT_SHIPPING_METHODS: ShippingMethod[] = [
  { code: 'collection', name: 'Collect from showroom', price: 0, etaLabel: 'Ready to collect', freeOverAmount: null },
  { code: 'standard', name: 'Standard delivery', price: 30, etaLabel: '5–7 working days', freeOverAmount: null }
];

const DEFAULTS: Record<string, string> = {
  'store.name': 'RABS Carpets & Furniture',
  'store.tagline': 'Beautiful floors and furniture for every room',
  'store.phone': '07774 596 596',
  'store.email': 'hello@rabsinteriors.app',
  'store.address': '194 Waterloo Road, Stoke-on-Trent ST6 3HF',
  'store.logo_url': '',
  'store.currency': 'GBP',
  'store.country_code': 'GB',
  'hero.title': 'Furniture & floors, made for living',
  'hero.subtitle': 'Curated sofas, tables, carpets and flooring — delivered and fitted by our own team.',
  'hero.image_url': '',
  'hero.cta_label': 'Shop the collection',
  'tax.vat_rate': '20',
  'shipping.methods': JSON.stringify(DEFAULT_SHIPPING_METHODS),
  'payment.methods': JSON.stringify(['stripe', 'cod', 'bank_transfer']),
  'payment.bank_details': JSON.stringify({ accountName: 'RABS Carpets & Furniture', sortCode: '00-00-00', accountNumber: '00000000', reference: 'Your order number' }),
  'pages.about': '',
  'pages.privacy': '',
  'pages.terms': '',
  'pages.returns': '',
  'social.instagram': '',
  'social.facebook': ''
};

export async function seedDefaults(orgId: string): Promise<void> {
  const repo = AppDataSource.getRepository(StorefrontSetting);
  for (const [key, value] of Object.entries(DEFAULTS)) {
    await AppDataSource.query(
      'INSERT IGNORE INTO storefront_settings (organization_id, `key`, `value`, group_name) VALUES (?, ?, ?, ?)',
      [orgId, key, value, key.split('.')[0]]
    );
  }
  void repo;
}

export async function getSettingsMap(orgId: string): Promise<Record<string, string>> {
  await seedDefaults(orgId);
  const rows = await AppDataSource.getRepository(StorefrontSetting).find({ where: { organizationId: orgId } });
  const map: Record<string, string> = { ...DEFAULTS };
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function parseJson<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export async function getShippingMethods(orgId: string): Promise<ShippingMethod[]> {
  const map = await getSettingsMap(orgId);
  return parseJson<ShippingMethod[]>(map['shipping.methods'], DEFAULT_SHIPPING_METHODS);
}

export async function getVatRate(orgId: string): Promise<number> {
  const map = await getSettingsMap(orgId);
  const v = Number(map['tax.vat_rate'] || 20);
  return Number.isFinite(v) ? v : 20;
}

export async function getPaymentMethods(orgId: string): Promise<string[]> {
  const map = await getSettingsMap(orgId);
  return parseJson<string[]>(map['payment.methods'], ['stripe', 'cod', 'bank_transfer']);
}

/** Full public settings payload (what the storefront reads on load). */
export async function getPublicSettings(orgId: string) {
  const map = await getSettingsMap(orgId);
  return {
    store: {
      name: map['store.name'],
      tagline: map['store.tagline'],
      phone: map['store.phone'],
      email: map['store.email'],
      address: map['store.address'],
      logoUrl: map['store.logo_url'],
      currency: map['store.currency'],
      countryCode: map['store.country_code']
    },
    hero: {
      title: map['hero.title'],
      subtitle: map['hero.subtitle'],
      imageUrl: map['hero.image_url'],
      ctaLabel: map['hero.cta_label']
    },
    tax: { vatRate: await getVatRate(orgId) },
    shipping: { methods: await getShippingMethods(orgId) },
    payment: {
      methods: await getPaymentMethods(orgId),
      bankDetails: parseJson(map['payment.bank_details'], null),
      stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || ''
    },
    pages: {
      about: map['pages.about'],
      privacy: map['pages.privacy'],
      terms: map['pages.terms'],
      returns: map['pages.returns']
    },
    social: {
      instagram: map['social.instagram'],
      facebook: map['social.facebook']
    }
  };
}

export async function setSetting(orgId: string, key: string, value: string, groupName?: string) {
  const repo = AppDataSource.getRepository(StorefrontSetting);
  await AppDataSource.query(
    `INSERT INTO storefront_settings (organization_id, \`key\`, \`value\`, group_name) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE \`value\` = VALUES(\`value\`), group_name = VALUES(group_name)`,
    [orgId, key, value, groupName || key.split('.')[0] || null]
  );
  return { key, value };
}

export async function deleteSetting(orgId: string, key: string) {
  await AppDataSource.getRepository(StorefrontSetting).delete({ organizationId: orgId, key });
  return { ok: true };
}
