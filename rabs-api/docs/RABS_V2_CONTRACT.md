# RABS V2 API Contract (Backend → Panels & Mobile)

Base prefix: `/api/rabs` (staff JWT) and `/api/rabs/portal` (customer OTP JWT).
All dates use `YYYY-MM-DD`, timestamps ISO-8601, currency GBP (`£`).
Note: Production `rabs_*` tables do not use `deleted_at`; all endpoints below obey strict schema compatibility and role scoping.

---

## 1. Units (Square Metres & Square Yards)

Canonical storage is `m2` (`1 m² = 1.19599 yd²`). Every room, measurement, quote line, quote, job aggregate, and job list item returns both `m2` and `sqyd`.

### Settings & Job Fields
- **`rabs_settings.defaultAreaUnit`**: `'m2' | 'sqyd'` (default `'m2'`). Editable via `PUT /api/rabs/admin/settings` (`{ defaultAreaUnit }`).
- **`rabs_jobs.areaUnit`**: `'m2' | 'sqyd' | null` (null inherits `settings.defaultAreaUnit`). Editable via `POST /api/rabs/enquiries` and `PATCH /api/rabs/jobs/:id` (`{ areaUnit }`).
- **Room input** (`POST /api/rabs/measurements/:id/rooms`, `PATCH /api/rabs/rooms/:id`, `POST /api/rabs/calc/room`):
  - Existing fields `unitInput: 'm' | 'ftin'`, `lengthM`, `widthM`, `lengthFt`, `lengthIn`, `widthFt`, `widthIn` continue to work.
  - Optional direct area input (when dimensions are entered as total area without L×W, or to declare original area unit):
    - `areaUnit?: 'm2' | 'sqyd'` (original unit)
    - `areaInput?: number` (or `areaM2` / `areaSqyd` directly if L×W omitted)
  - Stored on `rabs_rooms`: `areaM2`, `areaSqyd`, `areaUnit` (`'m2' | 'sqyd'`), `originalArea`.
- **Room / Preview payload additions**:
  - `areaM2`, `areaSqyd`
  - `sqm` (alias of `areaM2`), `sqyd` (alias of `areaSqyd`)
  - `areaUnit`: `'m2' | 'sqyd'` (original unit)
  - `originalArea`: `number`
- **Quote / QuoteLine payload additions**:
  - Quote object (`GET /quotes/:id`, `GET /jobs/:id` -> `currentQuote.quote`): `totalAreaM2`, `totalAreaSqyd`, `sqm`, `sqyd`, `displayAreaUnit` (`'m2' | 'sqyd'`).
  - Quote line object (`lines[]`): when line is area-based or linked to a room, includes `areaM2`, `areaSqyd`, `sqm`, `sqyd`, `originalUnit`.
- **Job List / Main Page Summary (`GET /api/rabs/jobs`, `GET /api/rabs/dashboard` -> `needsAction`) & Job Aggregate (`GET /api/rabs/jobs/:id` -> `job`)**:
  - `areaUnit`: `'m2' | 'sqyd'` (effective display unit for the job)
  - `totalAreaM2`: `number`
  - `totalAreaSqyd`: `number`
  - `sqm`: `number` (alias of `totalAreaM2`)
  - `sqyd`: `number` (alias of `totalAreaSqyd`)
  - `roomCount`: `number`

---

## 2. Rooms & Area Categories (Managed CRUD)

Defaults from `ROOM_TYPES` are auto-seeded per organization.

### Endpoints
- `GET /api/rabs/room-categories` — active categories (`?includeInactive=1` for admin). Response: `Array<{ id, name, sortOrder, isActive }>`
- `GET /api/rabs/admin/room-categories` — all categories (admin)
- `POST /api/rabs/admin/room-categories` — body `{ name: string, sortOrder?: number, isActive?: boolean }` -> `201`
- `PATCH /api/rabs/admin/room-categories/:id` — body `{ name?, sortOrder?, isActive? }` -> `200`
- `DELETE /api/rabs/admin/room-categories/:id` — deletes category (detaches `roomCategoryId` on existing rooms while keeping `categoryName`/`name` intact) -> `{ ok: true }`

### Room & Meta Integration
- `GET /api/rabs/meta`: includes `roomCategories: Array<{ id, name, sortOrder, isActive }>` and `roomTypes: string[]` (derived from active categories).
- `POST /api/rabs/measurements/:id/rooms`, `PATCH /api/rabs/rooms/:id`, `POST /api/rabs/calc/room`:
  - Accept `roomCategoryId?: string | null`, `categoryName?: string | null`, `name?: string` (if `name` omitted, defaults to resolved category name).
  - Room payload returns `roomCategoryId`, `categoryName`, `name`.

---

## 3. Dynamic Accessories Catalogue

Accessories are stored in `rabs_products` (`kind = 'accessory'`) with dedicated management and staff endpoints, enforcing `minSellPrice` via `assertMinSell` + `rabs_price_audit`.

### Endpoints
- `GET /api/rabs/accessories` — active accessories (staff; price fields scoped by `view_prices` / `view_costs`).
  - Item shape: `{ id, code, name, category, kind: 'accessory', unit, calcMethod, accessoryBasis, accessoryFactor, appliesTo, defaultSelected, wastagePercent, packCoverageM2, costPrice?, sellPrice?, defaultPrice?, minSellPrice?, supplier, isActive, sortOrder }` (`defaultPrice` is an alias for `sellPrice`).
- `GET /api/rabs/admin/accessories` — all accessories including inactive (admin).
- `POST /api/rabs/admin/accessories` (admin) — body:
  `{ code?, name, unit: 'm2'|'sqyd'|'linear_m'|'item'|'pack'|'roll', defaultPrice?: number, sellPrice?: number, minSellPrice?: number|null, costPrice?: number, accessoryBasis?: 'area'|'perimeter'|'door'|'each', accessoryFactor?: number, appliesTo?: string[], defaultSelected?: boolean, wastagePercent?: number, packCoverageM2?: number|null, supplier?: string|null, isActive?: boolean, sortOrder?: number }`
- `PATCH /api/rabs/admin/accessories/:id` (admin) — partial update of any accessory fields (audited).
- `DELETE /api/rabs/admin/accessories/:id` (admin) — sets `isActive: false` (or `?hard=true` deletes if unreferenced).
- `POST /api/rabs/quotes/:id/lines` & bulk/quick-add accept `accessoryId` (as alias for `productId`) and enforce `minSellPrice` consistently.

---

## 4. Media Policy & Fixed Picture Uploads

### Upload Endpoints Fix
Affected endpoints:
- `POST /api/rabs/rooms/:id/photos`
- `POST /api/rabs/bookings/:id/photos` (`kind` in body or `?kind=before|after`)
- `POST /api/rabs/jobs/:id/files`
- `POST /api/rabs/upload` (new generic RABS upload; optional `jobId`, `kind`, `caption`; returns `{ files, url, urls }`)
- `POST /api/rabs/admin/letterhead/logo` (admin logo upload; returns `{ url, key, fileName, mimeType, size, letterhead }`)

Fixes applied:
- Multer limits raised to `50 MB` per file, `25` files per request (`express.json` limit raised to `10mb` for signatures).
- Accepts field names `files`, `file`, `photo`, `photos`, `image`, `images`, `logo` (`multer.any()`).
- MIME & magic-byte detection supports JPEG, JPG, PNG, WebP, GIF, HEIC, HEIF, AVIF, BMP, TIFF, SVG (logos/docs), even when mobile clients send `application/octet-stream` or extensionless filenames.
- Respects `STORAGE_DRIVER=local` properly and saves under `uploadsRoot` (`0755` dir / `0644` file), served with CORS + `Cross-Origin-Resource-Policy: cross-origin`.
- Response shape on `/rooms/:id/photos`, `/bookings/:id/photos`, `/jobs/:id/files`: `RabsFile[]` (array of saved file objects).

### Required-Media Policy (Admin Configurable)
Stored in `rabs_settings.mediaPolicy` (JSON):
```ts
type MediaStageRule = {
  enabled: boolean;
  required: boolean;
  minCount: number;
  photoKinds?: string[];
  jobTypes?: Array<'fitting' | 'delivery' | 'both'>;
};
type MediaPolicy = {
  measurement?: MediaStageRule;     // checked on createQuoteFromMeasurement
  fitting_before?: MediaStageRule;  // checked on completeBooking (fitting, before)
  fitting_after?: MediaStageRule;   // checked on completeBooking (fitting, after)
  delivery_before?: MediaStageRule; // checked on completeBooking (delivery, before)
  delivery_after?: MediaStageRule;  // checked on completeBooking (delivery, after)
  completion?: MediaStageRule;      // general booking completion check
  job_close?: MediaStageRule;       // checked on closeJob (when !force)
};
```
Defaults: `fitting_after` and `delivery_after` have `{ enabled: true, required: true, minCount: 1 }`; others default `required: false`.

Endpoints:
- `GET /api/rabs/admin/media-policy` (admin) -> `{ mediaPolicy }`
- `PUT /api/rabs/admin/media-policy` (admin) -> body `{ mediaPolicy }` (also accepted in `PUT /api/rabs/admin/settings`).
- `GET /api/rabs/jobs/:id`: includes `mediaStatus` summary `{ measurement, fitting_before, fitting_after, delivery_before, delivery_after, job_close }` with `{ required, minCount, actualCount, met }`.
- Completion transitions return `400` with clear message and `error.details: { stage, kind, required, actual }`.

---

## 5. WhatsApp Notifications, Quote PDF Email & Invoice Send

### Env Keys (see `docs/RABS_REQUIRED_KEYS.md`)
- Meta Cloud API: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION` (default `v21.0`)
- OR Twilio: `WHATSAPP_TWILIO_ACCOUNT_SID`, `WHATSAPP_TWILIO_AUTH_TOKEN`, `WHATSAPP_TWILIO_FROM`
- Common: `WHATSAPP_PROVIDER` (`auto` | `meta` | `twilio`), `WHATSAPP_DEFAULT_COUNTRY_CODE` (default `44`)
- No-ops safely with `{ sent: false, reason }` when unconfigured.

### Templates & Hooks
Automated template messages (when configured) + timeline logs:
- `appointment_booked` (on appointment create / customer slot request)
- `quote_sent` (on `POST /quotes/:id/send`)
- `quote_accepted` (on `POST /quotes/:id/accept` & portal accept)
- `deposit_due` (on `POST /jobs/:id/payment-reminders` with `channel: 'whatsapp'` and auto reminders)
- `fitting_scheduled` (on `POST /jobs/:id/bookings` for fitting/delivery)
- `invoice_sent` (on `POST /jobs/:id/invoice/send` / `POST /invoices/:id/send`)

### Endpoints
- `GET /api/rabs/notify/status` -> `{ email, sms, whatsapp, push, calendar }`
- `GET /api/rabs/quotes/:id/pdf` -> query `?hideMeasurements=1&hideCustomerDetails=1&download=1` -> `application/pdf`
- `POST /api/rabs/quotes/:id/send` -> optional body `{ sendEmail?: boolean, sendWhatsapp?: boolean, hideMeasurements?: boolean, hideCustomerDetails?: boolean }` -> sends email with Quote PDF attached (SMTP) + WhatsApp message; returns `{ ...quote, notifications: { email, whatsapp } }`
- `GET /api/rabs/jobs/:id/invoice/pdf` (and `GET /api/rabs/invoices/:id/pdf`) -> query `?hideMeasurements=1&hideCustomerDetails=1&download=1` -> `application/pdf`
- `POST /api/rabs/jobs/:id/invoice/send` (and `POST /api/rabs/invoices/:id/send`) -> generates/refreshes invoice if needed, builds Invoice PDF, sends via **Email** (with PDF attachment) AND **WhatsApp**, logs timeline entries, returns `{ invoice, notifications: { email, whatsapp } }`
- `POST /api/rabs/jobs/:id/notify` -> `{ channel: 'email'|'whatsapp'|'both', template?: string, message?: string, subject?: string }`
- `POST /api/rabs/jobs/:id/payment-reminders` -> `channel` now accepts `'email' | 'sms' | 'whatsapp' | 'call' | 'note'`
- Portal PDFs:
  - `GET /api/rabs/portal/quotes/:id/pdf`
  - `GET /api/rabs/portal/jobs/:id/invoice/pdf`

---

## 6. Automated Reminders Scheduler

Background job checks upcoming appointments, fitting/delivery bookings, and payment due dates (`paymentDueDate` on `rabs_jobs`, `dueDate` on `rabs_invoices`, or `rabs_payment_reminders.dueDate`).

### Settings (`rabs_settings.reminderSettings`)
```ts
{
  enabled: boolean;          // default true
  leadHours: number[];       // default [24, 2]
  notifyAdmin: boolean;      // default true
  notifyAssignee: boolean;   // default true
  notifyCustomer: boolean;   // default true
  adminEmails: string[];     // optional extra/override admin emails
  channels: { email: boolean; whatsapp: boolean; sms: boolean };
  types: { appointment: boolean; fitting: boolean; delivery: boolean; paymentDue: boolean };
}
```
Deduplicated in `rabs_reminder_logs` (`UNIQUE KEY` on org + entity_type + entity_id + lead_key + recipient_role + recipient_id + channel).

### Endpoints
- `GET /api/rabs/admin/reminders/settings` / `PUT /api/rabs/admin/reminders/settings`
- `GET /api/rabs/admin/reminders/logs?limit=100`
- `POST /api/rabs/admin/reminders/run` (admin manual trigger; optional `{ dryRun?: boolean }` -> `{ orgs, checked, dispatched, skipped }`)
- `PATCH /api/rabs/jobs/:id` accepts `paymentDueDate?: string | null` (`YYYY-MM-DD`).

---

## 7. Appointments: Preferred Day/Slot & Visit Lifecycle

### Settings (`rabs_settings.appointmentSlots`)
```ts
{
  appointmentSlots: Array<{ key: string; label: string; startTime: string; endTime: string }>;
  fittingSlots: Array<{ key: string; label: string; startTime: string; endTime: string }>;
  allowCustomerSlotChoice: boolean;
}
```
### Appointment & Job Fields
- `rabs_appointments`: `preferredDay`, `preferredSlot`, `slot`, `visitStage` (`'scheduled' | 'dispatched' | 'arrived' | 'measured' | 'work_in_progress' | 'completed' | 'cancelled'`), `dispatchedAt`, `arrivedAt`, `measuredAt`, `workStartedAt`, `completedAt`, `requestedByCustomer`, `customerNotes`.
- `rabs_jobs`: `preferredDay`, `preferredSlot`, `dispatchedAt`, `arrivedAt`, `measuredAt`, `workStartedAt`.

### Endpoints
- `POST /api/rabs/jobs/:id/appointments` & `PATCH /api/rabs/appointments/:id` accept `preferredDay`, `preferredSlot`, `slot`, `visitStage`.
- `POST /api/rabs/appointments/:id/visit-stage` -> `{ stage: 'dispatched'|'arrived'|'measured'|'work_in_progress'|'completed', notes?: string }`
- `POST /api/rabs/jobs/:id/visit-stage` -> `{ stage, appointmentId?: string, notes?: string }`
- Portal:
  - `GET /api/rabs/portal/slots` -> `{ appointmentSlots, fittingSlots, allowCustomerSlotChoice }`
  - `POST /api/rabs/portal/jobs/:id/appointment-request` (alias `POST /api/rabs/portal/jobs/:id/preferred-slot`) -> `{ preferredDay: 'YYYY-MM-DD', preferredSlot: string, purpose?: string, notes?: string }`

---

## 8. Fitting Scheduling & Conflict Check

### Booking Fields (`rabs_bookings` & `rabs_jobs`)
- `rabs_bookings`: `scheduledDate`, `slot`, `startTime` (`'HH:MM'`), `endTime` (`'HH:MM'`), `estimatedDurationHours` (number, default `3`), `customerAvailability` (string | null).
- `rabs_jobs`: `customerAvailability`, `estimatedFittingHours`.

### Endpoints
- `POST /api/rabs/jobs/:id/bookings` & `PATCH /api/rabs/bookings/:id` accept:
  `{ type?, scheduledDate, slot?, startTime?, estimatedDurationHours?, customerAvailability?, staffUserId?, instructions?, allowConflict?: boolean }`
  - Performs overlap conflict check per `staffUserId` on `scheduledDate` using `[startTime, startTime + estimatedDurationHours]` (or slot window fallback). Returns `409 Conflict` with `{ error: { message, details: { conflict } } }` if overlapping (unless `allowConflict: true` by admin).
- `GET /api/rabs/bookings/conflicts?staffUserId=...&scheduledDate=...&startTime=...&estimatedDurationHours=...&slot=...&excludeBookingId=...` -> `{ hasConflict: boolean, conflicts: [...] }`.

---

## 9. Initial Deposit (Default 50%, Per-Job & Per-Quote Dynamic)

- `rabs_settings.depositPercent` default is now `50.00` (editable in `/admin/settings`).
- `rabs_jobs`: `depositMode?: 'percent' | 'fixed' | 'none' | null`, `depositPercent?: number | null`, `depositFixedAmount?: number | null`.
- `rabs_quotes`: `depositMode?: 'percent' | 'fixed' | 'none' | null`, `depositPercent?: number | null`, `depositFixedAmount?: number | null`.
- `PATCH /api/rabs/jobs/:id` & `PATCH /api/rabs/jobs/:id/deposit` accept `{ depositMode?, depositPercent?, depositFixedAmount? }`, recomputing `depositRequired`, `depositOutstanding`, `balanceDue`, and status (`DEPOSIT_PENDING` vs `CONFIRMED`).
- `PATCH /api/rabs/quotes/:id` accepts `{ depositMode?, depositPercent?, depositFixedAmount? }`, recomputing `depositRequired`.

---

## 10. Print Options

- `rabs_settings.printDefaults`: `{ hideMeasurements: boolean, hideCustomerDetails: boolean }`.
- Editable via `PUT /api/rabs/admin/settings` (`{ printDefaults }`) and returned in `GET /api/rabs/meta` and `GET /api/rabs/admin/settings`.
- PDF endpoints (`GET /quotes/:id/pdf`, `GET /jobs/:id/invoice/pdf`, `GET /invoices/:id/pdf`) accept `?hideMeasurements=1|0&hideCustomerDetails=1|0`.
- Send endpoints (`POST /quotes/:id/send`, `POST /jobs/:id/invoice/send`) accept `{ hideMeasurements?, hideCustomerDetails? }`.

---

## 11. Fitter / Driver Data Scoping

When caller has only field capabilities (`FITTER`, `DRIVER` — i.e. `!isOfficeUser(ctx)`):
- `GET /api/rabs/jobs/:id`:
  - `customer`: `{ id, firstName, name: firstName, phone }` only (NO email, NO full address fields, NO source, NO customer notes).
  - `siteAddress`: retained so fitter knows where to go.
  - `job`: NO `total`, `totalAmount`, `paid`, `paidAmount`, `balance`, `balanceDue`, `depositRequired`, `depositMode`, `depositPercent`, `depositFixedAmount`, `shippingCost`, `paymentDueDate`.
  - `money`: `null`, `quotes`: `[]`, `currentQuote`: `null`, `payments`: `[]`, `invoice`: `null`, `variations`: `[]`.
  - `workItems`: `Array<{ roomName, description, qty, unit, type }>` (NO prices/costs).
  - `measurement.rooms`: NO `subtotal` or prices.
- `GET /api/rabs/jobs`, `GET /api/rabs/dashboard`, `GET /api/rabs/search`, `GET /api/rabs/my-work`:
  - Financial fields stripped; `customerName` limited to first name only; `quoteNumber`/`invoiceNumber` omitted.
- `GET /api/rabs/quotes/:id`, `GET /api/rabs/quotes/:id/pdf`, `GET /api/rabs/jobs/:id/invoice/pdf`, `GET /api/rabs/customers*`, `GET /api/rabs/jobs/:id/payment-reminders` -> `403 Forbidden`.

---

## 12. Status Colours (Distinct, WCAG Accessible)

All 20 statuses in `DEFAULT_STATUSES` have distinct hex `color` values (zero duplicates) and WCAG AA+ `textColor` (`#FFFFFF` or `#111827`). All status payloads (`meta.statuses`, `admin/statuses`, `job.status`, `jobs[].statusColor/statusTextColor`, `portal`) return `color` and `textColor`.

---

## 13. Customer-Side Order Management & Shipping

### Job Shipping Fields (`rabs_jobs`)
`shippingMethod`, `shippingAddress`, `shippingCost`, `shippingCarrier`, `shippingTrackingNumber`, `shippingStatus` (`'not_required' | 'pending' | 'packed' | 'dispatched' | 'in_transit' | 'out_for_delivery' | 'delivered' | 'failed'`), `shippedAt`, `deliveredAt`, `shippingNotes`.

### Settings (`rabs_settings.shippingOptions`)
`Array<{ code: string; label: string; cost: number; description?: string }>` editable via `PUT /api/rabs/admin/settings`.

### Shipping Cost → Totals
- Before acceptance: `job.shippingCost` syncs with draft quote `deliveryCharge`, flowing into `netTotal`, `vatAmount`, `total`, `depositRequired`.
- After acceptance: changing `job.shippingCost` flows into `job.totalAmount`, `job.balanceDue`, and `rabs_invoices` line item + totals (with VAT at quote's `vatRate`).

### Staff Endpoints
- `GET /api/rabs/jobs/:id/shipping`
- `PATCH /api/rabs/jobs/:id/shipping` -> `{ shippingMethod?, shippingAddress?, shippingCost?, shippingCarrier?, shippingTrackingNumber?, shippingStatus?, shippingNotes? }`

### Portal Endpoints (Customer)
- `GET /api/rabs/portal/orders` — returns `Array<OrderDetail>` (each item extends `jobStatusPayload` with `id`, `items`, `payments`, `shipping`, `shippingOptions`)
- `GET /api/rabs/portal/orders/:id` — detailed single order view (incl. `items`, `payments`, `shipping` & tracking)
- `PATCH /api/rabs/portal/orders/:id/shipping` (and `PATCH /api/rabs/portal/jobs/:id/shipping`) — customer can update `shippingAddress`, `shippingNotes`, or `shippingMethod` (from configured `shippingOptions`) before order is dispatched; returns updated `OrderDetail`.

---

## 14. Invoice Letterhead (Admin Editable + Logo Upload)

Stored in `rabs_settings.letterhead` JSON:
```ts
{
  logoUrl: string | null;
  businessName: string | null;
  address: string | null;
  addressLines?: string[];
  phone: string | null;
  email: string | null;
  website?: string | null;
  vatNo: string | null;
  companyNo?: string | null;
  footer: string | null;
  terms: string | null;
  primaryColor: string | null;
  accentColor: string | null;
  textColor?: string | null;
}
```
### Endpoints (Admin Only)
- `GET /api/rabs/admin/letterhead` -> `{ letterhead, resolved }`
- `PUT /api/rabs/admin/letterhead` -> `{ letterhead }`
- `POST /api/rabs/admin/letterhead/logo` (multipart field `logo` or `file`/`files`) -> `{ url, key, fileName, mimeType, size, letterhead }`
- `GET /api/rabs/letterhead` -> read-only resolved letterhead for staff print previews.

---

## 15. Simplify Line-Item Entry

### Endpoints
- `POST /api/rabs/quotes/:id/lines` — supports single line OR `{ lines: [...] }` bulk payload; `productId` or `accessoryId` auto-fills `description`, `unit`, `unitPrice`, `unitCost`, `lineType`; `qty` defaults from room calculation or `1`.
- `POST /api/rabs/quotes/:id/lines/bulk` — `{ lines: Array<{ productId?, accessoryId?, description?, qty?, unitPrice?, unitCost?, unit?, roomId?, lineType?, overrideReason? }> }` -> returns `getQuote`.
- `POST /api/rabs/quotes/:id/lines/quick-add` — `{ productId?, accessoryId?, roomId?, qty?, unitPrice?, overrideReason? }` OR `{ items: [...] }` -> auto-computes qty from `roomId` or defaults to `1`, auto-fills price/unit, returns `getQuote`.
- `POST /api/rabs/quotes/:id/copy-from/:sourceQuoteId` — `{ mode?: 'append' | 'replace', lineIds?: string[], includeCustomOnly?: boolean }` -> copies lines from previous quote, recomputes totals, returns `getQuote`.
- `GET /api/rabs/customers/:id/previous-quotes` — lists customer's previous quotes for quick copy.
- `GET /api/rabs/quotes/recent?customerId=...` — lists recent quotes in org/for customer.
