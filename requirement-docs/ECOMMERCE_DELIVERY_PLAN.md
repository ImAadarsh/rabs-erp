# RABS E-commerce Storefront + Delivery Driver — Architecture & Build Plan

## Goal

Turn RABS Carpets & Furniture into a full omnichannel operation, all driven by the single **RABS API**:

1. **Public e-commerce storefront** (new Next.js app) — customers browse & buy furniture/carpets online.
2. **E-commerce admin/ERP panels** (existing `rabs-panels`) — catalog, orders, fulfilment, delivery management themed for furniture.
3. **Delivery-driver Flutter app** (new) — drivers receive assigned deliveries, navigate with Google Maps, and stream live location back into the ERP.

Reference for design/UX: **Archit Art Gallery** (`/Applications/XAMPP/xamppfiles/htdocs/archit_2026/shop-app`). We lift its editorial storefront aesthetic + admin patterns, re-themed for furniture. Unlike Archit (own MySQL), **our storefront has no database of its own** — every byte comes from `rabs-api`.

## Architecture

```
                        ┌──────────────────────────────┐
                        │        rabs-api (ERP)        │
                        │  Express + TypeORM + MySQL   │
                        │  (single source of truth)    │
                        └──────────────┬───────────────┘
              ┌────────────────────────┼────────────────────────────┐
              │                        │                            │
   ┌──────────▼─────────┐   ┌──────────▼──────────┐   ┌─────────────▼──────────┐
   │  rabs-storefront   │   │   rabs-panels       │   │  rabs-driver (Flutter) │
   │  Next.js (public)  │   │  Next.js (admin/ERP)│   │  Google Maps + GPS     │
   │  catalog/cart/     │   │  catalog/orders/    │   │  routes + live tracking│
   │  checkout/orders   │   │  delivery/drivers   │   │  profile/deliveries    │
   └────────────────────┘   └─────────────────────┘   └────────────────────────┘
```

## What already exists (reuse, don't rebuild)

- **Catalog/PIM**: `catalog_items`, `variants`, `product_media`, `price_lists`, `promotional_prices`, `tax_codes`, `channel_mappings` — full product data model. Storefront reads these.
- **Orders**: `Order` is channel-agnostic (`channel` enum incl. `shopify/woocommerce/pos/…`) with shipping address, requested delivery date, fulfillment status. Add `channel = 'storefront'`.
- **Fulfilment/shipping**: `OrderShipment` (DHL), `carriers.ts` tracking URLs, pick/pack queue.
- **Delivery bookings (RABS)**: `RabsBooking(type: 'delivery')`, `RabsJob.shippingStatus` enum (`pending → … → out_for_delivery → delivered`), `DRIVER`/`FITTER` roles with field-data scoping, `my-work` endpoint.
- **Customer auth precedents**: staff JWT (`/api/iam`), B2B retailer JWT (`/api/b2b`), customer OTP portal (`/api/rabs/portal`).
- **Payments**: finance module (invoices/payments), Worldpay gateway.

## What is missing (to build)

1. **Public (anonymous) storefront API** — no public catalog/browse/search or guest checkout.
2. **Shopping cart** — no cart entity or API at all.
3. **Storefront customer auth** — email/password + phone OTP + Google (Archit has this pattern; ours must write into the RABS customer model).
4. **Stripe payments** (decision: Stripe + Cash on Delivery + Bank Transfer, all reconciled in ERP).
5. **Delivery-driver module** — no driver route/stop planning, no live GPS tracking, no geocoding/Directions/Distance Matrix (only `locations.latitude/longitude` columns exist).
6. **E-commerce admin UI** — backend catalog/orders/fulfilment APIs exist but `rabs-panels` has no pages for them.

## Data model additions (rabs-api, `synchronize: false` → SQL migrations)

| Area | New tables | Notes |
| --- | --- | --- |
| Storefront customers | `storefront_users` (email, phone, password_hash, google_id, name, avatar, status) | mirrors Archit `shop_users`; links to `customers` on first order |
| Storefront auth | `storefront_otps` (email/phone, code, expires, attempts) | reuse portal OTP service style |
| Cart | `storefront_carts`, `storefront_cart_items` (variant_id, qty, framed/size snapshot) | guest (session) → merges on login |
| Checkout | reuse `orders` + `order_lines` + `order_addresses` with `channel='storefront'`; `storefront_orders` for payment refs | Stripe `payment_intent`, COD, bank transfer |
| Storefront content | `storefront_settings` (hero, sections, pages, banners) | CMS for home/landing |
| Delivery driver | `drivers` (user_id, license, vehicle, status), `delivery_routes` + `delivery_stops` (order/booking → stop, sequence, status), `driver_locations` (driver_id, lat, lng, bearing, speed, ts) | live GPS stream |
| Driver stats | computed from stops: `deliveries_done`, `on_time`, `distance`, `hours` | for driver profile + HR |

## API surface (new `src/routes/storefront.ts` mounted `/api/storefront`)

**Public (no auth):**
- `GET /settings` — store name/contact/hero/footer/legal.
- `GET /categories`, `GET /products`, `GET /products/:id` (+ variants/media/price), `GET /search?q=`.
- `POST /auth/register`, `POST /auth/login`, `POST /auth/otp/request`, `POST /auth/otp/verify`, `GET /auth/google/url`.

**Customer (storefront JWT):**
- `GET /me`, `PATCH /me`, `GET/POST/DELETE /addresses`.
- `GET /cart`, `POST /cart/items`, `PATCH /cart/items/:id`, `DELETE /cart/items/:id`.
- `POST /checkout` (returns Stripe intent / COD / bank-transfer reference).
- `POST /payment/stripe/confirm`, `GET /orders`, `GET /orders/:id`, `GET /orders/:id/track`.

**Driver (driver JWT, new app):**
- `GET /driver/me`, `GET /driver/routes`, `GET /driver/routes/:id` (+ stops), `POST /driver/stops/:id/status`, `POST /driver/location` (lat/lng), `POST /driver/stops/:id/proof` (photo/signature).
- `GET /driver/stats` — deliveries done, on-time %, distance, hours.

## Design language (furniture re-theme of Archit)

- **Keep**: neutral/off-white palette + near-black ink, oversized serif headlines (`font-serif`, `tracking-tight`), tiny uppercase letter-spaced micro-labels, pill `rounded-full` controls, `aspect-[3/4]`/`aspect-[4/5]` image-first cards with hover zoom, Framer Motion entrances, generous whitespace, max-w `1400px` grid.
- **Swap domain language**: `artist/artwork/medium` → `collection/room/category`; `orientation` → `room`/`material`/`finish`; `Curation Parameters` → `Refine`; "gallery" → "showroom".
- **Brand**: RABS Crimson `#A31F24` + Gold `#D4AF37` as accents (already the panel brand), warm neutral base.

## Milestones

### M1 — Storefront (first)
1. API: `storefront_users`/`storefront_otps`/`storefront_carts`/`storefront_cart_items`/`storefront_settings` entities + migrations; public catalog endpoints; customer auth (email/password + OTP + Google); cart; checkout with Stripe/COD/bank-transfer; order history + tracking.
2. `rabs-storefront/` Next.js app: home, category listing, product detail, cart, checkout, auth, orders, track, profile, static legal — furniture-themed Archit design.

### M2 — Admin/ERP e-commerce panels
1. `rabs-panels` pages for catalog (items/variants/media/prices), orders, storefront orders → fulfilment flow, delivery route assignment, storefront CMS settings.
2. Driver management (create/assign drivers, routes, live map view of driver locations).

### M3 — Delivery-driver Flutter app
1. `rabs-driver/` Flutter app: login, "My routes", stop list + order detail, Google Maps navigation (Directions), start/complete stop, proof-of-delivery (photo + signature), live location streaming to ERP, profile + stats.
2. ERP live-tracking map (M2) consuming `driver_locations`.

## Open items (defaults chosen, confirm before go-live)
- Stripe: test-mode keys via env (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`). Currency GBP (existing ERP default) — confirm if INR/other.
- Google Maps: `GOOGLE_MAPS_API_KEY` (Directions + Distance Matrix + Geocoding); driver app needs a Google Maps-enabled API key.
- SMS/email OTP: reuse existing `SMS_PROVIDER_*` / `SMTP_*` env.
- Product source: `catalog_items`/`variants` (PIM) with a `storefront` visibility flag; furniture attributes in `catalog_items.attributes` JSON (room, material, finish, colour, dimensions).
