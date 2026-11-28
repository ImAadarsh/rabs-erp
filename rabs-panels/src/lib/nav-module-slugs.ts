/**
 * Maps module slugs to kept sidebar / NAV_MODULES group labels.
 */
export const MODULE_LABEL_BY_SLUG: Record<string, string> = {
  rabs: 'RABS App',
  crm: 'CRM & Leads',
  marketing: 'CRM Email Marketing',
  hr: 'HR & Payroll',
  iam: 'Users & Customers',
  orders: 'Users & Customers',
  system: 'System & Config',
  settings: 'System & Config'
};

export const SETTINGS_OWNED_PATHS = [
  '/iam/organizations',
  '/iam/api-keys',
  '/crm/settings/pipelines'
] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isSettingsOwnedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.split('?')[0];
  return SETTINGS_OWNED_PATHS.some((p) => matchesPrefix(path, p));
}
