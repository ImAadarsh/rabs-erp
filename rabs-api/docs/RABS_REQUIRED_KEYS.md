# RABS — keys / credentials you must supply

Code paths below are implemented and **env-gated**. Without the listed values they no-op safely (timeline note / skipped send).

## Configured on production VPS

### Email (SMTP Gmail) — LIVE
| Variable | Purpose |
|----------|---------|
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `587` |
| `SMTP_USER` | Sending Gmail account |
| `SMTP_PASS` | Google App Password (**never commit**) |
| `SMTP_FROM` | From header |

Used for: portal OTP, quote PDF emails (quote PDF attached), invoice PDF emails (invoice PDF attached), appointment/booking confirmations, payment reminders, and scheduled 24h/2h appointment/fitting/delivery/payment reminders.

---

## Still required from owner (env-gated optional providers)

### WhatsApp Business Notifications (Meta Cloud API OR Twilio)
Set **one** of the two provider credential sets in `/var/www/rabs-api/.env` (never commit):

**Option A — Meta WhatsApp Cloud API (recommended)**
| Variable | Purpose |
|----------|---------|
| `WHATSAPP_PROVIDER` | `meta` (or `auto`, default `auto`) |
| `WHATSAPP_TOKEN` | Permanent System User / WhatsApp Cloud API Bearer token |
| `WHATSAPP_PHONE_NUMBER_ID` | WhatsApp Business Phone Number ID from Meta Developer App |
| `WHATSAPP_API_VERSION` | Optional; default `v21.0` |
| `WHATSAPP_USE_TEMPLATES` | Optional; set `true` to send Meta `template` payloads (`rabs_appointment_booked`, `rabs_quote_sent`, `rabs_quote_accepted`, `rabs_deposit_due`, `rabs_fitting_scheduled`, `rabs_invoice_sent`, `rabs_reminder`) instead of free-form text |

**Option B — Twilio WhatsApp**
| Variable | Purpose |
|----------|---------|
| `WHATSAPP_PROVIDER` | `twilio` (or `auto`) |
| `WHATSAPP_TWILIO_ACCOUNT_SID` | Twilio Account SID |
| `WHATSAPP_TWILIO_AUTH_TOKEN` | Twilio Auth Token |
| `WHATSAPP_TWILIO_FROM` | Twilio WhatsApp sender number (e.g. `whatsapp:+14155238886`) |

**Common WhatsApp setting**
| Variable | Purpose |
|----------|---------|
| `WHATSAPP_DEFAULT_COUNTRY_CODE` | Default dialing code when local `07...` numbers are normalized (default `44` for UK) |

Without these, WhatsApp calls no-op safely with `{ sent: false, configured: false, reason: ... }`.

### Google Calendar sync (appointments + fitting/delivery)
| Variable | Purpose |
|----------|---------|
| `GOOGLE_CLIENT_ID` | OAuth client (already used for Google login if set) |
| `GOOGLE_CLIENT_SECRET` | OAuth secret |
| `GOOGLE_CALENDAR_REFRESH_TOKEN` | Refresh token for a calendar user with write access |
| `GOOGLE_CALENDAR_ID` | Optional; default `primary` |

Without these, bookings still work; calendar event IDs stay null.

### SMS OTP / SMS payment & schedule reminders
| Variable | Purpose |
|----------|---------|
| `SMS_PROVIDER_API_KEY` | Bearer token for your SMS gateway |
| `SMS_PROVIDER_FROM` | Sender ID / from number |
| `SMS_PROVIDER_URL` | POST endpoint body `{ to, from, body }` |

Portal OTP prefers **email** when SMTP is set. SMS is only used as a fallback when configured.

### Push notifications (mobile)
| Variable | Purpose |
|----------|---------|
| `FCM_SERVER_KEY` | Firebase Cloud Messaging server key |

Not wired to live device push until this (and client FCM setup) is provided.

## Shipped without needing extra keys
- Units (`m²` + `sq yd`, `1 m² = 1.19599 yd²`) across rooms, quotes, job summaries & PDFs
- Managed Room/Area Categories CRUD
- Managed Dynamic Accessories Catalogue CRUD + min-sell override checks
- Configurable Media Policy + fixed 50 MB / multi-format / magic-byte image uploads
- Server-side Quote & Invoice PDFs (`pdfkit`) with editable Letterhead + Logo Upload + Print Options
- Automated deduplicated Reminders scheduler (`24h`/`2h` lead times via email, plus WhatsApp/SMS when configured)
- Customer slot selection & Visit Lifecycle timestamps (`dispatched`, `arrived`, `measured`, `work_in_progress`, `completed`)
- Fitting start time, duration, customer availability & overlap conflict checks
- Dynamic initial deposit (default `50%`, editable in settings / quote / job)
- Strict Fitter/Driver data scoping in API serializers
- 20 distinct WCAG AA+ accessible workflow status colours
- Customer portal order management & shipping tracking/cost flow
- Simplified line-item entry (bulk add, quick-add, copy from previous quote)
- Migration `022_rabs_v2_features.sql` (`npm run migrate:022`)
