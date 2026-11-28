/** roles: built-in role codes that can open the page (SUPER_ADMIN always can); omitted = any signed-in user. */
export type NavPage = { key: string; path: string; label: string; roles?: string[] };
export type NavModule = { module: string; pages: NavPage[] };

export const NAV_MODULES: NavModule[] = [
  {
    module: 'CRM & Leads',
    pages: [
      { key: 'crm.dashboard', path: '/crm/dashboard', label: 'CRM Overview', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.leads', path: '/crm/leads', label: 'Leads', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.accounts', path: '/crm/accounts', label: 'Accounts', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.pipeline', path: '/crm/pipeline', label: 'Pipeline & Deals', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.forecast', path: '/crm/forecast', label: 'Forecast', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.activities', path: '/crm/activities', label: 'Activities', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'crm.tickets', path: '/crm/tickets', label: 'Tickets', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE', 'SALES_REP'] },
      { key: 'crm.canned-responses', path: '/crm/canned-responses', label: 'Canned Responses', roles: ['ADMIN', 'SUPER_ADMIN', 'CS_AGENT', 'CUSTOMER_SERVICE'] },
      { key: 'crm.customer-tiers', path: '/crm/customer-tiers', label: 'Customer Tiers', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'crm.integrations', path: '/crm/integrations', label: 'Inbound Webhooks', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'crm.settings.pipelines', path: '/crm/settings/pipelines', label: 'Pipeline Settings', roles: ['ADMIN', 'SUPER_ADMIN'] },
    ],
  },
  {
    module: 'CRM Email Marketing',
    pages: [
      { key: 'marketing.email-campaigns', path: '/marketing/email-campaigns', label: 'Email Campaigns', roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
      { key: 'marketing.segments', path: '/marketing/segments', label: 'Segments', roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
      { key: 'marketing.email-connectors', path: '/marketing/email-connectors', label: 'Email Connectors', roles: ['ADMIN', 'SUPER_ADMIN', 'MARKETING'] },
    ],
  },
  {
    module: 'HR & Payroll',
    pages: [
      { key: 'hr.dashboard', path: '/hr/dashboard', label: 'Dashboard', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE'] },
      { key: 'hr.employees', path: '/hr/employees', label: 'Employees', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.immigration', path: '/hr/immigration', label: 'Immigration & RTW', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.leave', path: '/hr/leave', label: 'Leave', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.attendance', path: '/hr/attendance', label: 'Attendance', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.payroll', path: '/hr/payroll', label: 'Payroll', roles: ['ADMIN', 'SUPER_ADMIN', 'FINANCE', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.pension', path: '/hr/pension', label: 'Pension', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.documents', path: '/hr/documents', label: 'Documents', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.recruitment', path: '/hr/recruitment', label: 'Recruitment', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.onboarding', path: '/hr/onboarding', label: 'Onboarding', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN'] },
      { key: 'hr.self-service', path: '/hr/self-service', label: 'Self-service' },
      { key: 'hr.reports', path: '/hr/reports', label: 'Reports & Compliance', roles: ['ADMIN', 'SUPER_ADMIN', 'HR_MANAGER', 'HR_ADMIN', 'FINANCE'] },
    ],
  },
  {
    module: 'Users & Customers',
    pages: [
      { key: 'orders.customers', path: '/orders/customers', label: 'Customers', roles: ['ADMIN', 'SUPER_ADMIN', 'SALES_REP', 'CUSTOMER_SERVICE'] },
      { key: 'iam.dashboard', path: '/iam/dashboard', label: 'IAM Overview', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'iam.users', path: '/iam/users', label: 'Staff Users', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'iam.roles', path: '/iam/roles', label: 'Roles & Permissions', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'iam.organizations', path: '/iam/organizations', label: 'Organizations', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'iam.audit-logs', path: '/iam/audit-logs', label: 'Audit Logs', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'iam.api-keys', path: '/iam/api-keys', label: 'API Keys', roles: ['SUPER_ADMIN'] },
    ],
  },
  {
    module: 'System & Config',
    pages: [
      { key: 'system.settings', path: '/system/settings', label: 'Settings', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'system.templates', path: '/system/templates', label: 'Templates', roles: ['ADMIN', 'SUPER_ADMIN'] },
      { key: 'system.webhooks', path: '/system/webhooks', label: 'Webhooks', roles: ['ADMIN', 'SUPER_ADMIN'] },
    ],
  },
];
