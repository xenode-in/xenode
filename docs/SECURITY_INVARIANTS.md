# Security invariants

These are release-blocking rules.

## Identity

- Accounts is the only user credential authority.
- Drive and Photos accept only valid ProductSessions for their own product.
- OIDC requires exact callback allowlists, state, nonce, PKCE, issuer, and
  audience validation.
- Product logout revokes the ProductSession; account-wide security changes can
  invalidate all products through session-version/revocation state.
- A session for a two-factor account is pending until a second factor
  completes. Pending sessions obtain no authorization code, key handoff or
  account access, on every authorize path including in-process continuation.
- Sign-in challenges and session step-up share one account-level second-factor
  failure budget and lockout.
- Admin JWT auth is separate from user identity.
- Every Admin request verifies the current active Admin, role and session
  version in the shared database. Security/role changes invalidate prior tokens.

## Cryptography

- The account root key never leaves Accounts and is never returned by an API.
- Vault v2 password wrapping uses Argon2id plus AES-256-GCM envelopes.
- Product/Space keys are handed off only through one-time, expiring,
  destination-bound hybrid post-quantum (`xenode-kem/1`) transactions.
- Product keys and Drive sharing private keys remain in browser memory.
- Each file has an independent AES-256-GCM DEK. Content chunks and every wrap
  of the DEK are bound to the object id (`xenode-file/1`), so ciphertext,
  chunks and wrapped keys cannot be reordered, truncated or moved between
  files. Metadata purpose keys are derived with HKDF and bound to the Space;
  each metadata value is bound to its file and purpose and is never stored or
  rendered in plaintext.
- Workspace key grants are create-only per member and version, every new
  keyholder receives every issued version, and rotation never retires the
  remaining members' older versions.
- New workspace records use the newest Space key version (checked inside the
  commit transaction); workspace metadata is encrypted with the per-version
  HKDF metadata key, never the raw Space key.
- No PBKDF2 Vault v1, private-key hashing, wildcard postMessage origin, or
  server-side plaintext fallback may be introduced. Metadata readers accept
  only values sealed under a metadata key, never a value carrying its own key.

## Storage and authorization

- Every object read/write is authorized by Space access.
- Object keys are opaque, server-issued and immutable: they never contain real
  filenames, folder names or client-supplied paths. Folder names are ciphertext;
  moves and restores change only `folderId`/`ancestorIds` metadata.
- Servers and logs may contain only ciphertext metadata, encrypted keys, byte
  counts, and non-sensitive operational identifiers.
- Direct browser-to-R2 transfers use credential-free S3-compatible signed URLs.
- The Bin purge cron deletes encrypted blobs before database documents. A TTL
  index on `StorageObject.deletedAt` is forbidden.

## Billing

- Billing code may read Usage byte counters, plan state, and billing models.
- Billing must not import crypto/Vault code or inspect encrypted object fields.
- `syncUserSubscriptionState` is the only Usage plan/limit mutation path.
- `syncOrgSubscriptionState` owns organization entitlements. Initialization,
  admin changes, expiry and refunds use these transactionally audited writers;
  billing reads never create Usage (docs/gpt-6-astra-audit/37-billing-entitlement-contract.md).
- BillingEvent payloads are sanitized and transitions are idempotent.

## Realtime and rendering

- Realtime always requires a short-lived, one-use ticket bound to account,
  product, Space, ProductSession and its expiry, and the exact page origin,
  signed by `REALTIME_TICKET_SECRET`. The socket handshake rejects
  non-allowlisted Origins and sockets end at session expiry.
- Realtime, CDN, Better Auth, admin JWT, and cron secrets are independent.
- `edit.` and `preview.` are static-only origins. Application/API paths return
  404 on those hosts.
- Office plaintext crosses the isolated frame only via the bounded,
  exact-origin bridge. No key, cookie, storage URL, or unrelated filename enters
  the renderer.
