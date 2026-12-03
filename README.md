# RABS ERP

ERP and one-click CRM workflow for **RABS Carpets & Furniture** (enquiry → measure → quote → job → deposit → materials → fitting → invoice → close), white-labelled from Zaam ERP — now extended with a public **e-commerce storefront** and a **delivery-driver app**.

| App | Stack | Live |
| --- | --- | --- |
| [`rabs-api/`](rabs-api) | Express + TypeORM (MySQL), TypeScript | https://api.rabsinteriors.app |
| [`rabs-panels/`](rabs-panels) | Next.js (App Router) + Tailwind | https://rabsinteriors.app |
| [`rabs-mobile/`](rabs-mobile) | Flutter (field / staff / customer + PWA) | build with `flutter build web` |
| [`rabs-storefront/`](rabs-storefront) | Next.js (public furniture e-commerce) | new site (host on Vercel/Next.js) |
| [`rabs-driver/`](rabs-driver) | Flutter (delivery driver + Google Maps tracking) | build for Android/iOS |

## Local development

```bash
cd rabs-api && cp .env.example .env   # fill in values
npm install && npm run dev

cd rabs-panels
npm install && npm run dev            # NEXT_PUBLIC_API_BASE in .env.local

cd rabs-storefront
cp .env.local.example .env.local
npm install && npm run dev            # NEXT_PUBLIC_API_BASE in .env.local

cd rabs-driver
flutter pub get
flutter run --dart-define=API_BASE=http://localhost:4000
```

Secrets live only in untracked `.env` files (server: `/var/www/rabs-api/.env`). Seed scripts read passwords from env (`SEED_ADMIN_PASSWORD`, `SEED_STAFF_PASSWORD`); the API uses `DEFAULT_USER_PASSWORD` for users created without one.

## New database migration

The storefront + delivery tables are added by migration **023**:

```bash
cd rabs-api && npm run migrate:023
```

New `.env` keys (see `.env.example`): `STOREFRONT_ORG_ID`, `STOREFRONT_URL`, `STOREFRONT_JWT_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY`, `GOOGLE_MAPS_API_KEY`.

## Deploy

Both apps deploy to a VPS over SSH with rsync + PM2 (behind Traefik):

```bash
./rabs-api/deploy_api.sh      # local build → rsync → npm ci → pm2 restart rabs-api
./rabs-panels/deploy_web.sh   # rsync → server-side next build → pm2 restart rabs-panels
```

The scripts need `SSH_HOST` (and optionally `SSH_USER`, `SSH_KEY`), either exported or in a gitignored `.deploy.env` at the repo root:

```bash
SSH_HOST=your.vps.host
```

