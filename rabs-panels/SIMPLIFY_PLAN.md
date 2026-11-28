# RABS Panels Simplification Plan

## Goal
Strip `rabs-panels/` down to **only** the 6 approved operational areas for RABS Carpets & Furniture, give the entire portal a unified RABS crimson (`#A31F24`) & gold (`#D4AF37`) sidebar with the `/brand/rabs-circle.png` crest, default landing on `/rabs`, redirect all legacy ERP routes to `/rabs`, and bring the RABS App panels to parity with `rabs-mobile` and `rabs-api` (`src/routes/rabs*.ts`, `docs/RABS_V2_CONTRACT.md`).

---

## 1. Keep List (6 Areas + Shared Auth/Shell)

### Area 1 — RABS App (`src/app/rabs/*`)
- `/rabs` (Dashboard) & `/rabs/dashboard` (redirect to `/rabs`)
- `/rabs/jobs`, `/rabs/jobs/[id]`, `/rabs/jobs/[id]/measure`, `/rabs/jobs/[id]/quote`, `/rabs/jobs/[id]/work/[bookingId]`, `/rabs/jobs/[id]/print`
- `/rabs/new`, `/rabs/diary`, `/rabs/work`, `/rabs/reports`, `/rabs/admin` (all 13 admin tabs + slots + reminders)
- **NEW**: `/rabs/customers` (RABS customer directory, create/edit, duplicates helper, job history & previous quotes)

### Area 2 — HR (`src/app/hr/*` — all 22 existing pages)
- `dashboard`, `employees`, `employees/[id]`, `immigration`, `leave`, `leave-requests`, `attendance`, `time-entries`, `shifts`, `tasks`, `payroll`, `payroll-runs`, `pension`, `documents`, `employment-contracts`, `recruitment`, `recruitment/jobs/[id]`, `onboarding`, `self-service`, `reports`, `kpi-definitions`, `kpi-records`

### Area 3 & 4 — CRM & Leads (`src/app/crm/*` + CRM Email Marketing)
- All 14 `crm/*` pages: `dashboard`, `accounts`, `accounts/[id]` (remove dead link to `/orders/orders/[id]`), `leads`, `pipeline`, `deals/[id]`, `forecast`, `activities`, `tickets`, `tickets/[id]`, `canned-responses`, `customer-tiers`, `integrations`, `settings/pipelines`
- **Ambiguous boundary kept under CRM**: `marketing/email-campaigns`, `marketing/email-campaigns/[id]/builder`, `marketing/email-connectors`, `marketing/segments` (plus `src/components/marketing/email-builder.tsx` & `src/lib/email-builder.ts`) because `leads` syncs directly into the `"CRM Leads"` segment and `email-campaigns` specifically sends mass email to CRM leads and segments.

### Area 5 — Users & Customers
- `iam/dashboard` (dedicated lightweight overview replacing `[module]/dashboard`), `iam/users`, `iam/roles`, `iam/organizations`, `iam/audit-logs`, `iam/api-keys`
- `orders/customers` (shared ERP customer directory linked from CRM Accounts) + new `/rabs/customers`

### Area 6 — Settings
- `system/settings` (upgraded from placeholder into a Settings Hub linking RABS Settings, Organization & Locations, CRM Pipelines, Users/Roles, and Email Connectors)
- `system/templates`, `system/webhooks` (kept at existing routes)
- `rabs/admin`, `iam/organizations`, `crm/settings/pipelines`

### Shared Essentials
- `/login`, `/auth/callback`, `/profile`, `/` (redirects to `/rabs` or `/login`), `src/lib/api.ts`, `src/lib/rabs-api.ts`, `src/lib/auth.ts`, `src/lib/page-access.ts`, `src/components/page-access-guard.tsx`, `src/components/rich-data-table.tsx`, `src/components/header.tsx`, `src/components/sidebar.tsx`, `src/components/rabs/shell.tsx`

---

## 2. Remove List & Redirects

### Removed Route Trees (93 pages + legacy hub/generic dashboards)
- `src/app/accounting/*` (15 pages) + `src/components/accounting/*` + `src/lib/accounting-api.ts` + `src/lib/accounting-utils.ts`
- `src/app/finance/*` (16 pages) + `src/components/finance/*`
- `src/app/catalog/*` (15 pages) + `src/components/catalog/*`
- `src/app/inventory/*` (11 pages) + `src/components/inventory/*`
- `src/app/b2b/*` (10 pages)
- `src/app/fulfillment/*` (5 pages)
- `src/app/projects/*` (7 pages) + `src/components/pm/*` + `src/lib/pm-utils.ts`
- `src/app/social/*` (9 pages) + `src/components/social/*`
- `src/app/analytics/*` (4 pages)
- `src/app/orders/dashboard`, `src/app/orders/orders/*`, `src/app/orders/returns`, `src/app/orders/channel-sync` (5 pages; `orders/customers` kept)
- Non-CRM marketing: `src/app/marketing/dashboard`, `src/app/marketing/campaigns`, `src/app/marketing/coupons`, `src/app/marketing/affiliates` (4 pages) + `src/components/marketing/affiliate-payouts.tsx`
- Legacy hub & generic catch-all: `src/app/dashboard/page.tsx`, `src/app/modules/page.tsx`, `src/app/[module]/dashboard/page.tsx`, `src/data/modules.ts`, `src/components/module-card.tsx`
- Unused standalone helpers/components: `unified-invoice.tsx`, `invoice-letterhead-editor.tsx`, `stock-transfer-receipt.tsx`, `epos-label-designer.tsx`, `barcode-preview.tsx`, `date-range-filter.tsx`, `document-pdf.ts`, `barcodeSymbology.ts`
- Unused npm dependencies: `framer-motion`, `html2canvas`, `jsbarcode`, `jspdf`, `qrcode`, `@types/qrcode`, `recharts`

### Redirects (`next.config.mjs` + `src/app/not-found.tsx`)
- All removed prefixes (`/dashboard`, `/modules`, `/accounting/:path*`, `/finance/:path*`, `/catalog/:path*`, `/inventory/:path*`, `/b2b/:path*`, `/fulfillment/:path*`, `/projects/:path*`, `/social/:path*`, `/analytics/:path*`, `/orders`, `/orders/dashboard`, `/orders/orders/:path*`, `/orders/returns/:path*`, `/orders/channel-sync/:path*`, `/marketing`, `/marketing/dashboard`, `/marketing/campaigns/:path*`, `/marketing/coupons/:path*`, `/marketing/affiliates/:path*`, `/payments/gateways`, `/settings/gateways`, `/gateways`, `/system/dashboard`) redirect to `/rabs` (`permanent: false`).

---

## 3. Add / Upgrade List (RABS Parity + Unified Shell)
1. **Brand Assets & Unified Sidebar**: Copy missing brand logos from `rabs-mobile/assets/brand/` to `public/brand/`; unify `Sidebar` and `RabsShell` around a shared crimson (`#A31F24`) & gold (`#D4AF37`) responsive navigation drawer with `/brand/rabs-circle.png`, role- and permission-aware sections, and direct landing on `/rabs`.
2. **RABS Customers (`/rabs/customers`)**: Search, create/edit customer, duplicate detection, and customer detail modal/drawer with jobs & previous quotes + quick "New job" button.
3. **New Enquiry (`/rabs/new`)**: Add `areaUnit` (`m2` / `sqyd`), `siteAddress`, `requiresFitting` / `requiresDelivery` toggles, and `appointmentSlots` time-slot picker (`preferredSlot` / `preferredDay`) + `durationMin`.
4. **Job Detail (`/rabs/jobs/[id]`)**:
   - Area summary card (`totalAreaM2`, `totalAreaSqyd`, per-room breakdown) with unit toggle (`PATCH /jobs/:id`).
   - Site visit lifecycle stepper (`dispatched`, `arrived`, `measured`, `work_in_progress`, `completed`) & appointment reschedule/edit (`PATCH /appointments/:id`).
   - Dynamic deposit editor (`PATCH /jobs/:id/deposit`), shipping card & editor (`GET/PATCH /jobs/:id/shipping`), fitting/delivery/site-address/due-date job settings (`PATCH /jobs/:id`).
   - Required photo checklist (`mediaStatus`) per workflow stage.
   - Send Quote / Send Invoice options modal (`sendEmail`, `sendWhatsapp`, `hideMeasurements`, `hideCustomerDetails`), customer notification modal (`POST /jobs/:id/notify`), and payment reminders history/trigger (`GET/POST /jobs/:id/payment-reminders`).
5. **Booking & Appointment Modals (`src/components/rabs/job-modals.tsx`)**: Fix `BookingModal` reschedule (`PATCH /bookings/:id`), add `GET /bookings/conflicts` check + admin `allowConflict`, `estimatedDurationHours`, `startTime`, `customerAvailability`, and appointment slot editing.
6. **Room Editor & Measure (`/rabs/jobs/[id]/measure`, `room-editor.tsx`)**: Add **Area-only** input mode (`m²`/`sq yd`), managed **Room Categories** (`roomCategoryId`/`categoryName` + admin quick-create), searchable **Accessories Catalogue** (`GET /accessories` + admin quick-create), and `mediaStatus.measurement` indicator.
7. **Quote Builder (`/rabs/jobs/[id]/quote`)**: Show total area (`m²`/`sq yd`), dynamic deposit editor, `overrideReason` field on price changes, Quick-add/Bulk-add modal, Copy from previous quote modal, and Send Quote options modal (`hideMeasurements`, `hideCustomerDetails`, email/WhatsApp).
8. **Field Work (`/rabs/jobs/[id]/work/[bookingId]`)**: Enforce dynamic `agg.mediaStatus` rules before/after completion instead of hardcoded photo count.
