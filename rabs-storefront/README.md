# RABS Storefront

Public furniture e-commerce site for RABS Carpets & Furniture. Built with **Next.js (App Router) + Tailwind CSS + Stripe**, it is a **thin front-end** — every byte of data (catalog, cart, checkout, orders, customer accounts) comes from the shared `rabs-api` ERP. There is **no database in this app**.

## Stack

- Next.js 15 (App Router, React 18, TypeScript)
- Tailwind CSS 3 (editorial "furniture showroom" design language)
- Framer Motion, lucide-react
- `@stripe/react-stripe-js` + `@stripe/stripe-js` (card payments)

## Pages

| Route | Purpose |
| --- | --- |
| `/` | Home — hero, value props, shop-by-room, featured pieces |
| `/products` | Filterable catalog (search, category, sub-category, price, sort, pagination) |
| `/products/[id]` | Product detail with variant selection + add-to-cart |
| `/categories` | Browse by room |
| `/cart` | Cart |
| `/checkout` | Checkout — delivery method, address, Stripe / bank transfer / cash on delivery |
| `/auth/login`, `/auth/register` | Email/password, one-time code, and Google sign-in |
| `/account` | Profile + saved addresses |
| `/account/orders`, `/account/orders/[id]` | Order history + detail |
| `/track` | Public order tracking by order number |
| `/about`, `/privacy`, `/terms`, `/returns` | CMS-driven static pages |

## Setup

```bash
cd rabs-storefront
cp .env.local.example .env.local
npm install
npm run dev            # http://localhost:3002
```

### Environment (`.env.local`)

```
NEXT_PUBLIC_API_BASE=http://localhost:4000        # the RABS API
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...    # Stripe publishable key
NEXT_PUBLIC_GOOGLE_CLIENT_ID=...                  # optional, for Google sign-in
NEXT_PUBLIC_SITE_URL=http://localhost:3002
```

## How it connects to the ERP

- The API base URL is `NEXT_PUBLIC_API_BASE` (`/api/storefront/*`).
- Guest carts are keyed by an `x-session-id` header stored in `localStorage`; on login the guest cart is merged into the customer's cart (`POST /api/storefront/cart/merge`).
- Checkout writes a canonical ERP `orders` row (channel `storefront`) + lines + addresses, and a `storefront_orders` record with payment details — so fulfilment, finance and the admin panel all see the order.
- Stripe payments create a PaymentIntent server-side; the customer confirms in the browser, and the `payment_intent.succeeded` webhook (handled by the API) marks the order paid.

## Admin

Storefront orders, payment/order status and storefront content (store info, hero, shipping methods, tax, payment methods, legal pages) are managed in the RABS panels → **Online Store** (`/rabs/storefront`).
