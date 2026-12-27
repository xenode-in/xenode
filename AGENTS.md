# AGENTS.md

## Repository

Xenode is an npm-workspaces + Turborepo monorepo for end-to-end encrypted cloud
storage. The shipped applications are:

- `apps/accounts` (`@xenode/accounts`): Better Auth authority, OIDC provider,
  Accounts hub, Vault v2, and key-handoff broker.
- `apps/drive` (`@xenode/drive`): Drive product, organizations, sharing,
  billing/admin, realtime, and Office editor shell.
- `apps/photos` (`@xenode/photos-web`): independent Photos product.

Shared packages live in `packages/`. Do not create ad-hoc database clients or
copy shared identity, Space, crypto, upload, or realtime logic into an app.

## Development-stage architecture

Xenode has no real users or production data yet. Implement the intended secure
architecture directly. Do not preserve legacy routes, formats, schemas, or
behavior solely for backward compatibility, and do not add migration/rollback
machinery for disposable development data. When replacing a contract, update its
clients, tests, API documentation, and development seed/reset path together;
remove obsolete implementations after their callers move. Security, encryption,
authorization, and data-integrity requirements still apply to the new design.

## Commands

Run from the repository root unless noted.

```powershell
npm run dev
npm run build
npm run lint
npm run typecheck
npm run test
npm run check:boundaries
npm run test:security

# Drive-only
npx tsc --noEmit --project apps/drive/tsconfig.json
Set-Location apps/drive
npx vitest run path/to/file.test.ts
```

There is no root `typecheck` inside Next builds; always run the explicit command
after non-trivial edits. PowerShell is the supported shell for repository
scripts.

## Security boundaries

### Identity and sessions

Accounts is the only user auth authority. It uses Better Auth with
email/password, username, OAuth, OTP/TOTP, JWT, and OIDC-provider plugins. Drive
and Photos are OIDC clients and store host-only ProductSession cookies. They
must validate issuer, audience, state, nonce, and PKCE and must reject revoked,
expired, cross-product, or version-stale ProductSessions. Passkeys, for sign-in
and Vault unlock, live only in Accounts; Drive and Photos have no WebAuthn
routes or passkey records.

Only Accounts receives `BETTER_AUTH_SECRET`. Each product signs its
ProductSession cookie with its own secret (`DRIVE_SESSION_COOKIE_SECRET`,
`PHOTOS_SESSION_COOKIE_SECRET`); there is no shared fallback.

A session for a two-factor account is pending until a passkey, two-factor
challenge, step-up or consented trusted browser completes the factor
(`session.twoFactorVerifiedAt`). Pending sessions receive no OIDC code, key
handoff or account read/mutation. Keep the OAuth provider's `postLogin` gate
and the shared `authorizationInteraction` check on every code-issuing path.
Session-mode code checks go only through `/api/account/two-factor/verify`,
which enforces the account lockout shared with Better Auth.

Custom Accounts routes declare their policy through
`authorizeAccountsApiRequest(request, policy)`: credential and key-material
changes require recent authentication, and custom endpoints spend a
per-account `consumeRateLimit` budget. Protective revocation endpoints stay
available to stale sessions and are never rate limited.

Drive admin auth is separate: the `Admin` collection, custom JWT, and
`Xenode_admin_session` cookie. Admins are not user accounts.

### Key hierarchy

Vault v2 is owned by Accounts. Argon2id unlocks an AES-GCM envelope containing
the ARK. The ARK wraps product/space keys and the Drive sharing private key.
The ARK must never leave Accounts or be returned by a server route.

Drive and Photos receive only their ProductSpaceKey through
`@xenode/key-handoff`. Handoffs are one-time, expire, and bind account, product,
client, origin, Space, transaction, and destination public-key fingerprint.
Product keys stay in browser memory and are cleared on lock/logout.
Interactive Accounts handoffs use the shared bounded consumer while the product
tab stays mounted; never weaken COOP/COEP to retain a popup opener. Accounts
browser-device wraps require explicit consent and an authenticated 30-day
deadline; expiry, login-session trust, second-factor trust and passkey unlock
are separate policies (docs/gpt-6-astra-audit/43-vault-device-trust.md).

Files use per-file AES-256-GCM DEKs in the `xenode-file/1` format from
`@xenode/crypto-core`: every chunk and every wrap of a file key is bound to the
object's stable `_id`, and every metadata value (names, types, tags,
thumbnails, metadata objects, share re-seals, comments) to that id and its
purpose (see [35](docs/gpt-6-astra-audit/35-file-content-format.md)). Clients
choose folder ids so folder names can be bound. Never add an unbound decrypt or
wrap, or a plaintext path for Drive content or metadata. An account encrypts to
itself with symmetric AES-256 only; encrypting to another account (direct
shares, workspace grants) and the key handoff use the hybrid post-quantum
`xenode-kem/1` (X25519 + ML-KEM-1024), never RSA or a bare elliptic curve. The
handoff's one-time secret travels only in the URL fragment
(docs/gpt-6-astra-audit/44-post-quantum-encryption.md). Metadata purpose keys come from
`@xenode/crypto-core` `deriveMetadataKey` (HKDF, product- and Space-bound).
Never reintroduce Vault v1, PBKDF2, private-key hashing, server plaintext, or
persisted raw product keys.

Organization and team Space keys are versioned keyrings (`SpaceProductKey`
grants, one per member and version). Grants are create-only; every new keyholder
receives every issued version; rotation adds a version and keeps older grants
for remaining members; grant changes go through `@xenode/spaces/product-keys`
inside a `fenceSpaceKeyring` transaction. A workspace record keeps the key
version it was created with (`spaceKeyVersion`) for its DEKs and metadata; new
records use the newest version; metadata uses the per-version HKDF metadata
key, never the raw Space key. Browser code reads keys through
`lib/orgs/workspaceKeyring` (docs/gpt-6-astra-audit/32-workspace-keyring.md).

### Space, storage, and billing

- `Space` is the authorization boundary. Every object query and mutation must
  resolve access to the requested `spaceId`.
- Cache-visible Drive writes allocate/stamp a Space sync version in their
  transaction; irreversible purge records a durable tombstone before removing
  metadata. Sync uses a scoped `(syncVersion, objectId)` cursor, never timestamps.
  Browser data/cursor commits are atomic and search indexes are account/Space
  scoped (docs/gpt-6-astra-audit/39-drive-sync-contract.md).
- Upload resume records use the sealed `@xenode/upload-engine` journal, a
  memory-only HKDF journal key, complete Space/version/wrap context and atomic
  IndexedDB checkpoints. Resume RPCs bind the exact account/Space reservation
  and never infer completion from local hints or persist filenames/raw keys
  (docs/gpt-6-astra-audit/38-upload-resume-journal.md).
- `StorageObject.key` is opaque (`users/{accountId}/{randomHex32}`); never derive
  it from a filename, folder or client input, and never change it after upload.
  Drive folders are blob-less records placed by `folderId`/`ancestorIds`;
  structural writes go through `@xenode/database` `drive-folders`
  (docs/gpt-6-astra-audit/31-drive-folder-model.md). `encryptedName`,
  `encryptedDEK`, IVs, and chunks are ciphertext-only server fields.
- Browser clients upload/download directly to Cloudflare R2 using its
  S3-compatible API. Next.js signs URLs and records metadata but never proxies
  file bytes. Ciphertext GET capabilities live at most 300 seconds, are bounded
  by session/share expiry and use private no-store responses; Range stays
  unsigned for browser seeking (docs/gpt-6-astra-audit/40-direct-ciphertext-downloads.md).
  Do not add provider-specific B2 version APIs or endpoints.
- `STORAGE_ENABLED_REGIONS` is a shared non-secret list of enabled pools.
  Products validate complete, distinct provisioning at runtime startup; Accounts
  advertises that list without receiving storage credentials. Unknown bucket
  routing fails closed. Requests verify pre-provisioned buckets and never create
  them or relabel existing mappings (docs/gpt-6-astra-audit/36-storage-pool-provisioning.md).
- Presigned ciphertext PUTs are create-only: sign `If-None-Match: *` and send
  that header from browser clients. Treat a 412 precondition failure as an
  occupied key, not permission to overwrite. Cleanup must honor outstanding
  signed-URL expiry before deleting keys.
- Billing may use only `Usage`, `Payment`, `Subscription`, `BillingEvent`, and
  related billing models. It must not import crypto modules or inspect encrypted
  object metadata.
- `syncUserSubscriptionState` is the sole writer of Usage plan/limit/autopay
  state. Billing transitions emit sanitized `BillingEvent` records.
  `syncOrgSubscriptionState` owns organization entitlements. Both writers commit
  state and audit together; billing reads never initialize Usage. Refunds bind
  the exact subscription/payment billing account, and renewal invoices carry a
  transactional checkpoint (docs/gpt-6-astra-audit/37-billing-entitlement-contract.md).

### Realtime and file runtimes

Realtime tickets are 60-second, one-use credentials signed by
`REALTIME_TICKET_SECRET`, bound to the ProductSession expiry and the exact page
origin (null only for bearer-authenticated native clients). The protocol lives
only in `@xenode/realtime` (`protocol.mjs`); the Drive server must reject
non-allowlisted Origins at the Engine.IO handshake, offer WebSockets only,
fail closed when Redis is unavailable and disconnect at session expiry. Clients
fetch a fresh ticket for every connection attempt. Do not add a legacy or
feature-flag bypass.

`edit.xenode.in` and `preview.xenode.in` are static-only hostile-file runtime
origins. Application/API routes return 404 there. Office plaintext crosses the
iframe boundary only as bounded transferable buffers over the exact-origin
bridge. Keep `public/internal-editors/onlyoffice` and `vendor/` isolated.

Only the Drive origin may frame them (`frame-ancestors` from `DRIVE_ORIGIN`).
Drive pages are cross-origin isolated, so the runtimes must be same-site with
Drive and send `Cross-Origin-Resource-Policy: same-site` and COEP
`require-corp`. Product images never contain Office artifacts; the editor
image serves them under `/onlyoffice/<version>/`.

The Bin is cron-purged only after encrypted R2 objects are removed. Never add a
TTL index on `StorageObject.deletedAt`; the historical `deletedAt_1` index is a
data-loss/orphaning hazard.

## Architecture conventions

- Use `@xenode/database` models and the shared Mongoose connection. The Better
  Auth user collection is singular `user`.
- Use `@xenode/spaces` for personal/org/team access resolution.
- Use `@xenode/identity-core` for OIDC/PKCE helpers and first-party clients.
- Use `@xenode/crypto-core`, `@xenode/crypto-react`, and
  `@xenode/key-handoff`; do not invent parallel formats.
- Use `@xenode/upload-engine` for browser upload orchestration.
- `next build` and image builds need no secret or database: create
  secret-bearing clients on first use, and read request-time data only after
  `headers()`/`connection()`. Origins read by `next.config` are build inputs.
- Production web origins must be explicit and validated by `@xenode/config`;
  server trust checks use `*_ORIGIN`, browser code uses matching
  `NEXT_PUBLIC_*_ORIGIN`. First-party OAuth/handoff allowlists contain only the
  configured web origins. Localhost defaults apply only in development/test
  (docs/gpt-6-astra-audit/33-product-origin-contract.md).
- User dashboard components live under `apps/drive`; Accounts profile/security
  presentation belongs in `apps/accounts`; Photos must not import Drive.
- A PhotoAsset is created only by Photos upload completion with its
  Photos-owned object; never project or relabel another product's objects.

## Drive-specific conventions

- `lib/auth/session.ts` resolves Drive ProductSessions. Pass the request when a
  route supports bearer/non-browser clients.
- Billing routes use `BillingError`, `parseJson`, `jsonError`, and idempotency
  keys. Razorpay SDK failures should be normalized with
  `isRazorpaySDKError`.
- Razorpay subscriptions are authoritative; one-time order events are ignored.
  Freefall is separate: events whose notes say `product: "freefall"` go to
  `lib/freefall/billing.ts`, give credits and never touch Usage. Freefall is the internal
  name of Xenode Ease; users only ever read "Xenode Ease" (docs/FREEFALL.md).
  Yearly-to-monthly changes are deferred to period end.
- Refunds flow through SupportTicket + RefundRequest and refund the underlying
  payment before subscription cancellation.
- Cron is implemented as authenticated HTTP routes. There is no background
  worker; Redis is only for realtime fan-out.
- Use shadcn/ui and Tailwind primitives from `components/ui`.

Known legacy React client pages may trigger `react-hooks/set-state-in-effect` or
`react-hooks/refs`. Do not use that as justification for introducing new lint
errors.

## Context for subsequent phases

Before changing a subsystem, read this file, the latest entries in
`docs/gpt-6-astra-audit/14-implementation-progress.md`, its current contract
document, and the relevant code and tests. Audit findings describe the state
when written; check later commits before treating them as still open.

R2 is the deployment target, but the integration contract is the S3-compatible
API. Existing `b2`-named files and fields are naming debt, not a reason for a
repository-wide rewrite. Change them only when the actual contract or security
boundary needs it. Verify new S3 operations against R2's supported API and
avoid assumptions about B2 bucket versioning. Keep fixes incremental, update
callers/tests/docs together, validate each phase, commit it, and push to the
configured upstream as previously authorized.
