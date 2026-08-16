# WhatsApp Booking Bot — Phase 1: Booking Core + Google Calendar

This phase gives you a working backend that can check availability, quote a
price, hold a date, and confirm/cancel a booking — all backed by a Google
Calendar. No WhatsApp or payment yet; that's the next phase. You can test
everything with plain HTTP requests first.

## What's here

- `src/googleAuth.js` — service account auth for the Google Calendar API
- `src/booking.js` — the core logic (availability, pricing, holds, confirm/cancel)
- `src/index.js` — a small REST API wrapping the above, so it's easy to test
  now and easy for a WhatsApp webhook / AI assistant to call later

## One-time Google setup

1. Go to https://console.cloud.google.com → create a project (or reuse one).
2. Enable the **Google Calendar API** for that project.
3. Create a **Service Account** (IAM & Admin → Service Accounts) → generate
   a JSON key → download it and save as `google-service-account.json` in
   this folder.
4. In Google Calendar, create a **dedicated calendar** for the property
   (don't use your personal calendar — this one will fill up with holds
   and bookings).
5. Share that calendar with the service account's email address (found in
   the JSON key as `client_email`), with **"Make changes to events"**
   permission.
6. Copy the calendar's ID: Calendar Settings → "Integrate calendar" →
   Calendar ID (looks like `abc123@group.calendar.google.com`).

## Local setup

```bash
cp .env.example .env
# edit .env: set GOOGLE_CALENDAR_ID, NIGHTLY_RATE_KES, etc.
npm install
npm start
```

## Try it

```bash
# Check availability
curl "http://localhost:3000/availability?checkIn=2026-09-01&checkOut=2026-09-04"

# Get a price quote
curl "http://localhost:3000/quote?checkIn=2026-09-01&checkOut=2026-09-04&guests=2"

# Create a tentative hold (blocks the dates for 30 min while guest pays)
curl -X POST http://localhost:3000/holds \
  -H "Content-Type: application/json" \
  -d '{"checkIn":"2026-09-01","checkOut":"2026-09-04","guestName":"Jane Doe","guestPhone":"+254700000000","guests":2}'

# Confirm after payment (use the eventId returned above)
curl -X POST http://localhost:3000/holds/<eventId>/confirm \
  -H "Content-Type: application/json" \
  -d '{"paymentRef":"MPESA-XYZ123"}'

# See upcoming bookings
curl "http://localhost:3000/bookings"
```

## Why "holds" exist

Two guests could message at the same moment about the same dates. A hold
event goes on the calendar the moment a guest commits to dates (before
payment), marked yellow/tentative and tagged so a second guest sees the
dates as unavailable. If payment doesn't land in time, you (or a scheduled
job in phase 3) cancel the hold to free the dates back up.

## What's next (not built yet)

- **Phase 2 — WhatsApp**: Meta WhatsApp Business Cloud API webhook that
  receives guest messages, an LLM (e.g. Claude) that talks to the guest and
  calls these same booking functions as "tools", and sends replies back.
- **Phase 3 — Payments**: M-Pesa Daraja STK push (or Stripe/Flutterwave)
  triggered when a guest confirms a hold; a webhook that calls
  `/holds/:eventId/confirm` when payment succeeds, and a cleanup job that
  cancels expired unpaid holds.
