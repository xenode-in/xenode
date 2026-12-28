# Xenode Ease (internally: Freefall)

The desktop assistant for Windows. Users read "Xenode Ease" everywhere; code, routes, collections and Razorpay notes say
`freefall`. It is paid with credits: one credit is worth ten paise of what speech recognition and AI cost. Nothing here
reads files, Spaces or keys, and nothing here writes `Usage`.

| What | Where |
| --- | --- |
| Models, ledger, limits, shared logs | `packages/database/src/models/freefall.ts`, `packages/database/src/repositories/freefall.ts` |
| Plans, packs and prices | `apps/drive/lib/freefall/catalog.ts` |
| Razorpay | `apps/drive/lib/freefall/billing.ts`, through the one webhook at `/api/payment/razorpay/webhook` |
| Routes for the app | `apps/drive/app/api/freefall` |
| Gateway to Fireworks (AI) | `apps/drive/lib/freefall/gate.ts`, `POST /api/freefall/gate/inference/v1/chat/completions` |
| Gateway to Sarvam (speech) | `apps/drive/lib/freefall/speech-gateway.mjs`, a WebSocket at `/api/freefall/gate/speech`, run by `server.mjs` |
| Admin panel | `/admin/dashboard/freefall`, super admins only |
| Connecting a PC | `/freefall` in Accounts, with Google or email |

## How a PC gets in

1. The app makes a key of its own (`ffk_…`), and sends only its SHA-256 to `/api/freefall/link`. It gets a code.
2. The browser opens `/freefall?code=…` in Accounts. The user signs in and agrees. No Vault is needed.
3. From then on the app sends its key as `Bearer`. The first time, a confirmed address gets the trial.

## Rules

- `FIREWORKS_API_KEY` and `SARVAM_API_KEY` never leave the server, and no error tells anything about our accounts there.
- What is asked, said, seen and answered is neither kept nor logged by the gateway, only how much it was.
- Only the model, messages, images as `data:` and a few options go on to Fireworks. Everything else is left out.
- A grant has a source and a `ref` that is unique in it. That makes every payment, month and promo code count once.
- What expires first is used first. Credits of a month expire two days after it, packs never.
- When the last credit is gone, 50 more can be used, so that somebody who cannot use their hands can still buy some by
  voice. The next credits pay them back first.
- Free credits are given once for each account with a confirmed address, and once for each PC.
- The only limit is the credits of the plan: there is none for a single day. The app tells its user when 75, 50 and 25
  percent are left. An admin can fill the running credits of an account up again.
- What counts for everybody (trial, requests a minute, PCs, a pause for all) stands in `freefallSettings` and is changed in
  the admin panel.
- A conversation may have thousands of short messages. Until 2026-12-28 it was refused after 200, and then every question
  failed until the app was started again. Why a question is refused stands in the log of the server.
- The speech gateway runs beside Next.js, so it asks and reports through `/api/freefall/gateway/*` on the same server,
  with a secret that `server.mjs` makes for itself. A report has a `ref` and counts once.
- The log of the app comes only from users who have switched that on, is kept for 30 days, and is deleted when they switch
  it off. That an admin has read one is noted in the audit log.
- Prices stand in `meter.ts` and `speech-gateway.mjs`, and once more in the app (`crates/cloud`: `office.rs`, `tables.rs`).

## Setting it up

1. `FIREWORKS_API_KEY` and `SARVAM_API_KEY` in the environment of Drive.
2. Razorpay → Subscriptions → Plans: a monthly plan of ₹299 and one of ₹599. Their IDs go into
   `RZP_FREEFALL_STARTER_MONTHLY` and `RZP_FREEFALL_PLUS_MONTHLY`.
3. Razorpay → Webhooks: add the event `payment_link.paid` to the webhook that is there.
4. Google Cloud → Credentials: the redirect address `https://accounts.xenode.in/api/auth/callback/google`, and
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the environment of Accounts.
5. The proxy in front of Drive has to let WebSockets through, and must not buffer `/api/freefall/gate/`.

## While developing

`npm run dev:mongo`, `npm run dev:accounts` and `npm run dev:drive`. A debug build of the app goes to
`http://localhost:3000` by itself. `FREEFALL_BRAIN_URL` and `FREEFALL_EAR_URL` can lead to invented services, so that a
test costs nothing.
