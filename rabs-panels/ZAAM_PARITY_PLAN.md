# Zaam Parity Plan (`rabs-panels` ← `zaam-panels`)

**Rollback commit:** `778bd7f`  
**Scope:** `rabs-panels/` only (read-only reference: `zaam-panels/`, read-only backend verification: `rabs-api/`).  
**Preserved RABS brand & scope constraints:**
- Brand palette: RABS crimson `#A31F24` (mapped across primary/brand/zaam ramps) and gold `#D4AF37` accents; RABS circle crest (`public/brand/rabs-circle.png`) and wordmark (`public/brand/rabs-logo*.png`).
- Sidebar & navigation strictly limited to RABS's 5 kept modules: **RABS App**, **CRM & Leads** (including CRM Email Marketing), **HR & Payroll**, **Users & Customers**, and **Settings**. Removed Zaam modules (`catalog`, `inventory`, `finance`, `accounting`, `fulfillment`, `b2b`, `orders/orders`, `orders/returns`, `marketing/coupons`, `marketing/affiliates`, `projects`, `social`, `analytics`) remain omitted and their `next.config.mjs` redirects remain intact.
- Features not supported by `rabs-api/src/routes/*` are skipped and listed in Section 3 (never faked).

---

## 1. Design Components Mapping (`zaam-panels` → `rabs-panels`)

| Area | `zaam-panels` Source | `rabs-panels` Target & Adaptation | Status |
|---|---|---|---|
| **Tailwind Config** | `tailwind.config.ts` (`rail` / `expanded` variants, `canvas`, `zaam-50..950`, `Instrument_Sans` + `Bricolage_Grotesque`, `14px` card radius, `xs`/`card`/`elev-1..3`/`glow` shadows, `slide-in-left`) | Ported structural config identically; mapped `--zaam-50..950` and `--brand-50..950` CSS vars to RABS crimson `#A31F24` ramp and preserved `--gold-500` (`#D4AF37`) accent tokens | **Done** |
| **Global Styles** | `src/app/globals.css` (`--canvas`, `--sidebar-w`, `.app-surface`, `.app-main`, `.btn`, `.input`, `.select`, `.kbd`, `.table-shell/.table-head/.table-row/.table-cell`, print rules, light/dark tokens) | Ported Zaam `.app-surface` (`bg-canvas` without decorative radial blur blobs) and `.app-main` (`rounded-[14px]` elevated sheet); ported light & dark mode palettes with RABS crimson primary `#A31F24` & gold `#D4AF37` highlights | **Done** |
| **Root Layout & Fonts** | `src/app/layout.tsx` (`Instrument_Sans`, `Bricolage_Grotesque`, `SIDEBAR_BOOT_SCRIPT`, `ThemeProvider` `enableSystem`, `<AppShell><PageAccessGuard>`, `<ThemedToaster />`) | Adopted Zaam root layout structure & typography while preserving RABS `<title>`, `<meta name="theme-color" content="#A31F24" />`, and RABS icons/SW | **Done** |
| **UI & Nav State** | `src/lib/ui.ts`, `src/lib/pins.ts`, `src/lib/recent-pages.ts`, `src/lib/nav-module-slugs.ts`, `src/lib/nav-lookup.ts`, `src/lib/page-access.ts`, `src/hooks/use-role-check.ts` | Ported sidebar collapse persistence (`268px` ↔ `72px`), `⌘K`/shortcuts state, pins, recent pages, and `page-access.ts` `null` unrestricted fix; derived `ICON_BY_MODULE` locally without removed `@/data/modules` and included RABS App metadata for breadcrumbs/search/pins | **Done** |
| **Shell Parts & Utilities** | `src/components/shell-parts.tsx`, `src/components/shell-utilities.tsx`, `src/components/command-menu.tsx`, `src/components/app-shell.tsx` | Ported `Avatar` (RABS crimson gradient), `BrandTile` (RABS `rabs-circle.png` crest with `#D4AF37` ring), `ThemeSwitch`, `ThemedToaster`, `PinsHydrator`, `RouteProgress`, `GlobalShortcuts` (`G D` → `/rabs`), `ShortcutsDialog`, `NetworkStatus`, `BackToTop`, `CommandMenu` (`⌘K` scoped to kept pages & RABS quick actions), and `AppShell` (single persistent sidebar except `/login`, `/auth/*`, `*/print`) | **Done** |
| **Sidebar** | `src/components/sidebar.tsx` (`AppSidebar`, `ModuleGroup`, `framer-motion` accordion + `rail` flyout, active left bar, `PinnedSection`, `SearchTrigger`, `AccountMenu`) | Ported exact Zaam `AppSidebar` structure & interactions (`framer-motion` dependency added); populated only RABS's 5 kept modules while preserving `/api/rabs/meta` capability gating, role checks, and `allowedPagesFromSession` | **Done** |
| **Header & Guards** | `src/components/header.tsx` (`h-14` sticky header, `ModuleSwitcher`, `PinButton`, `HeaderAction`, theme toggle, mobile avatar), `src/components/page-access-guard.tsx` | Ported Zaam `Header` identically; updated `PageAccessGuard` 403 shell to use `.app-main` without duplicate `<Sidebar />` and link fallback to `/rabs` | **Done** |
| **RABS App Shell & UI** | Custom `RabsShell` (`lg:pl-[280px]` + duplicate `<Sidebar />`) & `src/components/rabs/ui.tsx` | Harmonized `RabsShell` to `.app-surface` + `.app-main` (no duplicate `<Sidebar />`), integrated RABS live search bar into Zaam-proportioned `h-14` sticky header (`lg:rounded-t-[14px]`) with theme toggle & mobile avatar, kept mobile bottom nav & `/rabs/jobs/[id]/print` bare sheet, aligned RABS `Card`/`Btn`/`Tabs`/`Modal` borders/shadows/typography with Zaam | **Done** |
| **Shared Primitives** | `src/components/stat-card.tsx`, `src/components/rich-data-table.tsx`, `src/components/filter-bar.tsx`, `src/components/searchable-select.tsx`, `src/components/required-mark.tsx` | Ported Zaam `StatCard`, `RichDataTable` (with `SearchableSelect` page size, `initialColumnVisibility`, `emptyMessage`, fixed entry count), `FilterBar` (with `SearchableSelect`), `SearchableSelect`, and `RequiredMark` | **Done** |
| **Auth & Profile Pages** | `src/app/login/page.tsx`, `src/app/profile/page.tsx`, `src/app/not-found.tsx` | Ported Zaam split login layout (`BrandTile`, password visibility toggle, inline validation) with RABS circle badge, wordmark, dark/crimson/gold hero panel, and `/rabs` redirect target; migrated `profile/page.tsx` & `not-found.tsx` to Zaam shell | **Done** |
| **All Kept Routes** | ~53 kept `page.tsx` routes (`rabs/*`, `crm/*`, `hr/*`, `iam/*`, `orders/customers`, `marketing/*`, `system/*`, `profile`) | Removed per-page `<Sidebar />` and `lg:ml-[280px]`, standardized on `.app-surface` → `.app-main`, replaced residual `bg-card/40` / `bg-card/50` / `backdrop-blur` divergences with Zaam solid `card` / `border` / `shadow-card` tokens | **Done** |

---

## 2. Per-Module Feature Diff Table

| Module / Page | Zaam Features & UX Evaluated | `rabs-api` Support | Parity Status |
|---|---|---|---|
| **RABS App** (`/rabs`, `/rabs/new`, `/rabs/jobs*`, `/rabs/diary`, `/rabs/work`, `/rabs/customers`, `/rabs/reports`, `/rabs/admin`) | RABS-exclusive workflow | `rabs-api/src/routes/rabs.ts` | **Done (Design Parity)** — kept 100% of workflow, harmonized onto `.app-main` + Zaam tokens & `h-14` header |
| **CRM Dashboard** (`/crm/dashboard`) | Zaam `.app-main` shell & tokens | `GET /api/crm/dashboard` | **Done** |
| **CRM Leads** (`/crm/leads`) | `SearchableSelect` for owner, improved staff assign modal with search + avatars, bulk **"Sync to Marketing segment…"** modal (`existing` or `new` segment) | `GET /api/crm/leads/marketing-segments`, `POST /api/crm/leads/bulk-sync-to-marketing`, `POST /api/crm/leads/bulk-assign` | **Done** |
| **CRM Pipeline & Deal Detail** (`/crm/pipeline`, `/crm/deals/[id]`) | `SearchableSelect` on pipeline & deal edit modals; `CrmModal`/`CrmField`/`CrmModalActions` on `deals/[id]` | `rabs-api/src/routes/crm.ts` (`/pipelines`, `/stages`, `/deals/*`) | **Done** |
| **CRM Forecast** (`/crm/forecast`) | `RichDataTable` for "Open deals" & "By owner", `SearchableSelect` pipeline filter | `GET /api/crm/forecast` | **Done** |
| **CRM Accounts** (`/crm/accounts`, `/crm/accounts/[id]`) | Zaam `.app-main` shell & tokens (note: `/orders/orders/:id` link stays plain text in RABS because `/orders/orders` is removed) | `rabs-api/src/routes/crm.ts` (`/accounts/*`) | **Done (Scoped)** |
| **CRM Activities, Canned Responses, Customer Tiers, Pipeline Settings** | Zaam `.app-main` shell & tokens | `rabs-api/src/routes/crm.ts` | **Done** |
| **CRM Tickets & Detail** (`/crm/tickets`, `/crm/tickets/[id]`) | `Assigned To` column, assignee picker on create, `Reassign`/`Assign` modal & `listCrmAssignableUsers` on ticket detail | `GET /api/crm/assignable-users`, `POST /api/crm/tickets/:id/assign` | **Done** |
| **CRM Integrations** (`/crm/integrations`) | `curl` snippet + `?api_key=` Salesforce Outbound Message URL helper + copy buttons | `rabs-api/src/routes/crm.ts`, `integrationApiKey.ts` (`X-Rabs-Api-Key`, `rabs_<src>_<id>.<secret>`) | **Done (Adapted to `X-Rabs-Api-Key`)** |
| **Marketing** (`/marketing/email-campaigns*`, `/marketing/email-connectors`, `/marketing/segments`, `email-builder.tsx`) | `SearchableSelect` for connectors/segments, `FileUploadField` inside `email-builder.tsx` for logos & images | `rabs-api/src/routes/marketing.ts`, `POST /api/iam/upload` | **Done** (keeping RABS defaults `#A31F24`) |
| **IAM Dashboard** (`/iam/dashboard`) | RABS-specific overview | `rabs-api/src/routes/iam.ts` | **Done** |
| **IAM Users** (`/iam/users`) | `SearchableSelect`, password show/hide toggle, preserve BU/Location when opening edit modal, hide `SUPER_ADMIN` from non-super-admins, self-delete sign-out + 409 copy | `rabs-api/src/controllers/iam/users.controller.ts` | **Done** |
| **IAM Roles** (`/iam/roles`) | `SearchableSelect`, Super Admin vs Admin guidance box, `canEditPages` allowing Super Admin to grant any kept page, `assignableUsers` / `assignableRoles` scoping | `rabs-api/src/controllers/iam/roles.controller.ts` | **Done** |
| **IAM Organizations** (`/iam/organizations`) | `Enable/Disable` BU & Location toggles (`setBusinessUnitActive`/`setLocationActive`), `BuTypeField` custom type support, disabled row dimming, read-only active org status | `PATCH /api/iam/business-units/:id` & `/locations/:id`; `DELETE /organizations/:id` uses `confirmName` | **Done** |
| **IAM Audit Logs** (`/iam/audit-logs`) | Server-side pagination (`PAGE_SIZE = 100`, `offset`, Prev/Next controls) | `AuditController.list` supports `limit`, `offset`, `total`, `from`, `to` | **Done** |
| **IAM API Keys** (`/iam/api-keys`) | Dynamic `ScopesInput` chip builder + `Edit Scopes` modal (`PATCH /api/iam/api-keys/:id`) | `ApiKeysController.update` accepts `scopes` | **Done** |
| **Customers** (`/orders/customers`) | `compact()` create payload, `emptyForm()`, `row.original.id` fallback, `emptyMessage` on `RichDataTable` (omits removed `/orders/orders` link) | `rabs-api/src/routes/orders.ts` (`/customers/*`) | **Done (Scoped)** |
| **System Settings & Stubs** (`/system/settings`, `/system/templates`, `/system/webhooks`) | Full Organization Profile + Invoice Letterhead + Business Unit Letterhead editor alongside kept configuration cards | `GET/PATCH /api/iam/organizations/:id`, `GET/PATCH /api/iam/business-units/:id`, `POST /api/iam/upload` | **Done** |
| **HR Dashboard** (`/hr/dashboard`) | Action queues (`Unsigned contracts`) + KPI cards + Module links | `employment-contracts` & `compliance` exist; Phase 2/3 queue endpoints missing | **Done (API-Scoped)** — `Unsigned contracts`, `Leave approvals`, `Expiring visas`, `Open reminders` live; Phase 2/3 queues omitted |
| **HR Employees & 360** (`/hr/employees`, `/hr/employees/[id]`) | `SearchableSelect` on employees form; 5 supported Employee 360 tabs (`Personal`, `Job`, `Immigration`, `Leave`, `Documents`) | Core `employees`, `employment-contracts`, `leave-*`, `immigration`, `rtw-documents`, `documents` exist; Phase-1/2 tabs missing | **Done (API-Scoped)** |
| **HR Leave & SSP** (`/hr/leave`, `/hr/leave-requests`) | `LeaveRequestDetail` drawer/modal, `Policies` tab (`GET/POST /api/hr/leave-policies`), `SearchableSelect` | `LeavePoliciesController` supports `name`, `leaveType`, `entitlementDays`, `carriesOver`, `maxCarryDays`, `notes` | **Done (API-Scoped)** |
| **HR Payroll & Runs** (`/hr/payroll`, `/hr/payroll-runs`) | `calculatePayrollRun` (`POST /api/hr/payroll-runs/:id/calculate`), Net/Employer Breakdown table, payslips list, `SearchableSelect` | `PayrollCalcController.calculate` exists; Phase-2 endpoints (`prepare`, `approve`, `rti`, `reconcile`, `payroll/settings`, `finance`) missing | **Done (API-Scoped)** |
| **HR Immigration & RTW** (`/hr/immigration`) | 4 supported tabs (`Visa & RTW Records`, `Visa Expiry Board` incl. "All upcoming", `Renewal Reminders`, `RTW Documents`), edit modal, `FileUploadField`, `SearchableSelect` | `immigration`, `rtw-documents`, `compliance/visa-expiring`, `compliance/alerts` exist; `/api/hr/rtw-checks` missing | **Done (API-Scoped)** — `Formal RTW Checks` tab omitted |
| **HR Documents** (`/hr/documents`) | `FileUploadField`, `SearchableSelect`, `resolveDocUrl`, `toRtwDocType`, `emptyForm` reset | `POST /api/iam/upload`, `POST /api/hr/documents`, `POST /api/hr/rtw-documents` | **Done** |
| **HR Recruitment & Job Detail** (`/hr/recruitment`, `/hr/recruitment/jobs/[id]`) | `RichDataTable` for jobs & applicants, `viewApplicant` profile/CV modal, `SearchableSelect`, filter chip | `job-postings`, `applicants` CRUD exist; `convertApplicantToEmployee` & `/careers` public route missing | **Done (API-Scoped)** — `Hire & Convert` & `/careers` omitted |
| **HR Self-Service** (`/hr/self-service`) | Profile banner + Contact/Address/Emergency editor + 9 supported tabs (`My Profile`, `Visa & Right to Work`, `Workplace Pension`, `Onboarding` read-only, `Attendance` read-only, `Leave` + balances, `Payslips`, `Tax Docs` P45/P60/P11D, `Documents`) | `GET/PATCH /me`, `GET /me/leave-balances`, `GET /me/attendance`, `immigration`, `pension`, `onboarding`, `tax-documents`, `payslips`, `documents` exist; write clock-in/PIN/work-sites/contract-sign/messages/training/performance missing | **Done (API-Scoped)** |
| **HR Reports** (`/hr/reports`) | Adapted nested `GET /api/hr/reports/summary` fields + Payroll/Attendance/Compliance cards + Visa risk table | `HrReportsController.summary` exists; CSV exports & `/hr/sponsor` missing | **Done (API-Scoped)** |
| **HR Attendance, Pension, Onboarding, Contracts, Shifts, Tasks, Time Entries, KPIs** | Zaam shell, `SearchableSelect` on entity pickers, `HrModal`, solid card styling | Core CRUD endpoints exist; Phase-2/3 endpoints missing | **Done (API-Scoped)** |

---

## 3. Gaps Blocked by `rabs-api` (Skipped Rather Than Faked)

The following `zaam-panels` features/endpoints are **not present** in `rabs-api/src/routes/*` (nor kept routes in `rabs-panels`) and are intentionally omitted:

1. **HR Phase 2/3 Payroll & Compliance**:
   - `GET /api/hr/payroll-runs/:id/reconcile`, `/prepare`, `/approve`, `/rti`, `/submissions`, `/payment-file`, `/post-finance`, `/reverse`, `/payment-reconciliation`, `GET/PUT /api/hr/payroll/provider` (and `/hr/payroll/settings` route).
   - `GET /api/hr/reports/export/:kind` (all 7 HR CSV export downloads).
   - Sponsor compliance module (`/api/hr/sponsor/*`, `/hr/sponsor`).
2. **HR Right-to-Work Checks, Contracts e-Sign, & Policies Extended Fields**:
   - `/api/hr/rtw-checks` (`listRtwChecks`, `listRtwChecksDue`, `createRtwCheck`, `updateRtwCheck`).
   - `/api/hr/employment-contracts/:id/send|view|sign|decline|supersede`.
   - `HrLeavePolicy` `accrualBasis` & `fullTimeHoursPerWeek` columns (not in `rabs-api` `HrLeavePolicy` entity/Zod schema).
3. **HR Attendance Clock-in, Work Sites, PINs & Payable Timesheets**:
   - `/api/hr/attendance/settings`, `/api/hr/work-sites`, `/api/hr/timesheet-lines` (`approve`/`reject`), `POST /api/hr/me/attendance/clock`, `/api/hr/me/attendance/pin`, `/api/hr/me/work-sites`.
4. **HR Pension Schemes / Auto-Assessment / Contribution Exports**:
   - `/api/hr/pension/schemes`, `/api/hr/pension/assess`, `/api/hr/pension/enrol`, `/api/hr/pension/opt-out`, `/api/hr/pension/exports`.
5. **HR Employee Lifecycle & Phase-1/2 HR Sub-Modules**:
   - `POST /api/hr/applicants/:id/convert` (Hire & Convert to Employee) and public `/careers` page.
   - `PATCH /api/hr/me/onboarding/:id`, `/api/hr/offboarding/*`, `/api/hr/pay-rate-versions`, `/api/hr/employees/:id/profile-history`, `/api/hr/messages`, `/api/hr/announcements`, `/api/hr/training/*`, `/api/hr/er-cases/*`, `/api/hr/kpi-cycles`, `/api/hr/performance-reviews`, `/api/hr/incidents`, `/api/hr/settings`.
6. **Removed ERP Modules / Cross-Links**:
   - Customer order history links (`/orders/orders?customerId=...` and `/orders/orders/:id`), `/catalog/tax-codes`, `/accounting/settings`, `/social/accounts`, `/modules`, `/catalog/items/new`.
