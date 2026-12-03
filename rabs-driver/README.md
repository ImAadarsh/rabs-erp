# RABS Driver (Flutter)

Delivery-driver app for RABS Carpets & Furniture. Drivers sign in with their staff account, see the routes assigned to them, navigate each stop with Google Maps, capture proof of delivery (photos + customer signature), and stream live GPS position back to the ERP.

## Features

- **Staff sign-in** — same IAM email/password as the web panels (`POST /api/iam/auth/login`).
- **Home dashboard** — clock in/out, today's stats (deliveries done, distance, hours, on-time %).
- **Routes** — list of assigned routes with stop progress.
- **Route detail** — ordered stops, start/complete route, open the map.
- **Stop screen** — customer + address, order items, call / navigate, mark arrived/delivered/failed.
- **Proof of delivery** — camera photo + on-screen customer signature (uploaded to the ERP).
- **Live tracking** — while on shift the app streams GPS (`POST /api/driver/location`) every 10s; the office watches it on the **Delivery → Live tracking** map in the ERP.
- **Profile** — edit name/phone/vehicle, view stats, sign out.

## Stack

- Flutter (stable), Dio, flutter_secure_storage, flutter_riverpod-free (simple `ChangeNotifier`)
- `google_maps_flutter`, `geolocator`, `image_picker`, `signature`, `url_launcher`, `intl`

## Setup

```bash
cd rabs-driver
flutter pub get
flutter run \
  --dart-define=API_BASE=https://api.rabsinteriors.app \
  --dart-define=GOOGLE_MAPS_API_KEY=YOUR_KEY
```

- `API_BASE` — the RABS API (default `https://api.rabsinteriors.app`).
- `GOOGLE_MAPS_API_KEY` — a Google Maps **Android/iOS** API key (Maps SDK enabled).
- For Android, you may alternatively put the key in `android/app/src/main/AndroidManifest.xml` (`com.google.android.geo.API_KEY`).

### Platform notes

- **Android**: location + camera + internet permissions are already declared in the manifest.
- **iOS**: `Info.plist` already includes location/camera/photo usage descriptions.
- The app requests location permission when you clock in (to start live tracking).

## API endpoints used (all provided by `rabs-api`)

`/api/iam/auth/login` · `/api/iam/me` · `/api/driver/me` · `/api/driver/shift[/clock-in|clock-out]` · `/api/driver/routes[/:id]` · `/api/driver/stops/:id` · `/api/driver/stops/:id/status` · `/api/driver/stops/:id/photos` · `/api/driver/stops/:id/signature` · `/api/driver/location` · `/api/driver/upload`
