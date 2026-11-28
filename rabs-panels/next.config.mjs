/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: '2mb' } },
  onDemandEntries: {
    maxInactiveAge: 25 * 1000,
    pagesBufferLength: 2,
  },
  async redirects() {
    return [
      // Legacy ERP hubs & generic dashboards -> RABS Dashboard
      { source: '/dashboard', destination: '/rabs', permanent: false },
      { source: '/modules', destination: '/rabs', permanent: false },
      { source: '/payments/gateways', destination: '/rabs', permanent: false },
      { source: '/settings/gateways', destination: '/rabs', permanent: false },
      { source: '/gateways', destination: '/rabs', permanent: false },

      // Removed modules -> RABS Dashboard (prevent 404 on old bookmarks)
      { source: '/accounting', destination: '/rabs', permanent: false },
      { source: '/accounting/:path*', destination: '/rabs', permanent: false },
      { source: '/finance', destination: '/rabs', permanent: false },
      { source: '/finance/:path*', destination: '/rabs', permanent: false },
      { source: '/catalog', destination: '/rabs', permanent: false },
      { source: '/catalog/:path*', destination: '/rabs', permanent: false },
      { source: '/inventory', destination: '/rabs', permanent: false },
      { source: '/inventory/:path*', destination: '/rabs', permanent: false },
      { source: '/b2b', destination: '/rabs', permanent: false },
      { source: '/b2b/:path*', destination: '/rabs', permanent: false },
      { source: '/fulfillment', destination: '/rabs', permanent: false },
      { source: '/fulfillment/:path*', destination: '/rabs', permanent: false },
      { source: '/projects', destination: '/rabs', permanent: false },
      { source: '/projects/:path*', destination: '/rabs', permanent: false },
      { source: '/social', destination: '/rabs', permanent: false },
      { source: '/social/:path*', destination: '/rabs', permanent: false },
      { source: '/analytics', destination: '/rabs', permanent: false },
      { source: '/analytics/:path*', destination: '/rabs', permanent: false },

      // Removed Orders routes (keep /orders/customers)
      { source: '/orders', destination: '/orders/customers', permanent: false },
      { source: '/orders/dashboard', destination: '/rabs', permanent: false },
      { source: '/orders/orders', destination: '/rabs', permanent: false },
      { source: '/orders/orders/:path*', destination: '/rabs', permanent: false },
      { source: '/orders/returns', destination: '/rabs', permanent: false },
      { source: '/orders/returns/:path*', destination: '/rabs', permanent: false },
      { source: '/orders/channel-sync', destination: '/rabs', permanent: false },
      { source: '/orders/channel-sync/:path*', destination: '/rabs', permanent: false },

      // Removed non-CRM Marketing routes (keep email-campaigns, email-connectors, segments)
      { source: '/marketing', destination: '/marketing/email-campaigns', permanent: false },
      { source: '/marketing/dashboard', destination: '/rabs', permanent: false },
      { source: '/marketing/campaigns', destination: '/rabs', permanent: false },
      { source: '/marketing/campaigns/:path*', destination: '/rabs', permanent: false },
      { source: '/marketing/coupons', destination: '/rabs', permanent: false },
      { source: '/marketing/coupons/:path*', destination: '/rabs', permanent: false },
      { source: '/marketing/affiliates', destination: '/rabs', permanent: false },
      { source: '/marketing/affiliates/:path*', destination: '/rabs', permanent: false },

      // Module root shortcuts -> clean entry pages
      { source: '/hr', destination: '/hr/dashboard', permanent: false },
      { source: '/crm', destination: '/crm/dashboard', permanent: false },
      { source: '/iam', destination: '/iam/users', permanent: false },
      { source: '/system', destination: '/system/settings', permanent: false },
      { source: '/system/dashboard', destination: '/system/settings', permanent: false },
    ];
  },
};
export default nextConfig;
