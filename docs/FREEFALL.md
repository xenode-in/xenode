# Freefall credits

Freefall, the voice assistant for Windows, is paid with credits. One credit is worth ten paise of what speech recognition
and AI cost. Nothing here reads files, Spaces or keys, and nothing here writes `Usage`.

| What | Where |
| --- | --- |
| Models and the ledger | `packages/database/src/models/freefall.ts`, `packages/database/src/repositories/freefall.ts` |
| Plans, packs and prices | `apps/drive/lib/freefall/catalog.ts` |
| Razorpay | `apps/drive/lib/freefall/billing.ts`, through the one webhook at `/api/payment/razorpay/webhook` |
| Routes for the app | `apps/drive/app/api/freefall` |
| Promo codes and customers | `/admin/dashboard/freefall`, super admins only |
| Connecting a PC | `/freefall` in Accounts |

## Rules

- A grant has a source and a `ref` that is unique in it. That makes every payment, month and promo code count once.
- What expires first is used first. Credits of a month expire two days after it, packs never.
- When the last credit is gone, 50 more can be used, so that somebody who cannot use their hands can still buy some by
  voice. The next credits pay them back first. The gateway stops there.
- A promo code gives its credits once for each account. Its use is counted in the same transaction as the grant.
- The app authenticates with a key of its own (`Bearer ffk_…`). Only its SHA-256 is stored. It becomes valid when the
  signed-in user approves the code that the PC shows. Being signed in is enough: Freefall needs no Vault.
- Free credits are given once for each account with a confirmed address, and once for each PC.
- Only the gateway reports usage, with `FREEFALL_GATEWAY_SECRET`. A report has a `ref` and counts once.

## Setting it up

1. Razorpay → Subscriptions → Plans: a monthly plan of ₹299 and one of ₹599. Their IDs go into
   `RZP_FREEFALL_STARTER_MONTHLY` and `RZP_FREEFALL_PLUS_MONTHLY`.
2. Razorpay → Webhooks: add the event `payment_link.paid` to the webhook that is there.
3. `FREEFALL_GATEWAY_SECRET`: at least 32 random characters, the same ones in the gateway.
