# Xenode

Xenode is a privacy-first, end-to-end encrypted cloud storage monorepo. Files,
filenames, and content metadata are encrypted in the browser before upload. The
server authorizes access, stores ciphertext, coordinates direct uploads, and
maintains billing-safe byte counters; it never receives plaintext file content
or account root keys.

## Applications

| Workspace | Default URL | Responsibility |
| --- | --- | --- |
| `@xenode/accounts` (`apps/accounts`) | `http://localhost:3001` | Better Auth identity authority, OIDC provider, profile/security hub, Vault v2, and one-time key handoff |
| `@xenode/drive` (`apps/drive`) | `http://localhost:3000` | Drive, sharing, organizations, billing, admin, realtime, and the isolated Office editor shell |
| `@xenode/photos-web` (`apps/photos`) | `http://localhost:3002` | Independent Photos product using Accounts OIDC and product key handoff |
| `@xenode/labs` (`apps/labs`) | `http://localhost:3003` | Public [Xenode Labs homepage and journal](apps/labs/README.md) |

Shared packages under `packages/` define contracts, product configuration,
database models, Space authorization, identity helpers, crypto primitives,
React key state, key handoff, uploads, Photos projection, media processing, and
realtime tickets.

## Appearance

Accounts, Drive, Photos and Labs use the same appearance controls from
`@xenode/ui`. The default is Dark with Xenode Green. Open the palette to
choose Dark, Light or System and a preset or custom color. Changing the mode
keeps the color. Page, card and sidebar surfaces stay neutral. Icons and primary
actions use the selected color with adjustments for contrast. Each app remembers
its own choices in this browser and updates other tabs on the same origin.

## Security model

- Accounts is the only user identity authority. Drive and Photos accept only
  their own host-only `ProductSession` cookies (or an explicitly supported
  bearer ProductSession for non-browser clients).
- A user unlocks Vault v2 only on Accounts. Argon2id unwraps the account root key
  (ARK); Accounts then hands a product/space-scoped key to a product through a
  one-time hybrid post-quantum transaction (X25519 + ML-KEM-1024) bound to account, product, client,
  origin, transaction, expiry, and destination key fingerprint.
- The ARK never leaves Accounts. Product keys remain in browser memory. Drive's
  X25519 + ML-KEM-1024 sharing keypair is subordinate to the ARK; only its public key is
  published.
- Anything an account encrypts to itself uses AES-256 only, so it does not rely
  on public-key maths a quantum computer could break
  ([details](docs/gpt-6-astra-audit/44-post-quantum-encryption.md)).
- Files use a per-file AES-256-GCM DEK. The browser uploads ciphertext directly
  to Cloudflare R2 using opaque object keys. Metadata keys are derived with HKDF
  and bound to the active Space.
- Storage is authorized by `spaceId`; product selection is never an authorization
  boundary. Billing may read only `Usage` byte counters and billing collections.
- Realtime tickets are mandatory, short-lived, and bound to product, Space,
  ProductSession, and an independent signing secret.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and
[docs/SECURITY_INVARIANTS.md](docs/SECURITY_INVARIANTS.md).

## Local development

For Labs alone, run `npm ci` and `npm run dev:labs` from the root with Node.js 24 or newer. The homepage has no database or service dependencies.

Requirements: Node.js 20+, npm, a MongoDB replica set (Atlas or local), Redis,
and an S3-compatible bucket. Photos finalization requires transactions; a
standalone MongoDB server is unsupported.

For a local development replica set:

```powershell
docker compose -f docker-compose.mongo.yaml up -d
```

The service binds only to localhost and initializes `rs0`. The example database
URIs use `directConnection=true` because the applications run on the host.

```powershell
npm install
Copy-Item .env.example apps/accounts/.env.local
Copy-Item .env.example apps/drive/.env.local
Copy-Item .env.example apps/photos/.env.local
npm run dev
```

`npm run dev` starts Drive. Run Accounts and Photos in separate terminals:

```powershell
npm run dev --workspace @xenode/accounts
npm run dev --workspace @xenode/photos-web
```

Use deployment-declared local origins (`ACCOUNTS_ORIGIN`, `DRIVE_ORIGIN`, and
`PHOTOS_ORIGIN`) so OIDC callback allowlists remain exact.

Development data is disposable. A schema reset may use a new database name in
the local URI and then rerun the normal onboarding/seed flow; do not add old-format
compatibility or production-data migration scaffolding.

## Verification

```powershell
npm run typecheck
npm run test
npm run check:boundaries
npm run test:security
npm run build
```

Run a single Drive test from `apps/drive`:

```powershell
npx vitest run tests/security/drive-oidc-session.test.ts
```

The repository currently carries known React 19 lint findings in legacy client
components. New and changed files should be linted with the owning workspace's
flat ESLint config.

## Deployment

`docker-compose.yaml` builds and runs Accounts, Drive and Photos from
`deploy/app.Dockerfile`, the static-only `editor` and `preview` runtimes, and the
scheduler; MongoDB, Redis and R2 are external. Each service receives only the
settings it reads, and every required value is checked before anything starts.
Generate every secret independently. See
[Operations](docs/OPERATIONS.md#container-deployment) and
[scheduled jobs](CRON_DEPLOYMENT.md).

## License

Xenode is available under the [MIT License](LICENSE).
