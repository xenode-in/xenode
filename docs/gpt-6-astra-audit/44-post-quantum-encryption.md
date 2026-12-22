# Post-quantum encryption contract

Goal: recorded ciphertext must stay unreadable to an attacker with any amount
of conventional computing and a large quantum computer. The rule that gets
there is short: **use symmetric AES-256 wherever an account encrypts to itself,
and hybrid post-quantum encryption only where one account must encrypt to
another.** Nothing that opens a file depends on RSA or elliptic curves alone.

## What protects what

| Data | Protection | Public-key maths involved |
| --- | --- | --- |
| File bytes, names, thumbnails, metadata | AES-256-GCM (`xenode-file/1`) | none |
| Personal file keys, owner copies of link keys | AES-256-GCM under `deriveFileWrappingKey` (HKDF of the ProductSpaceKey) | none |
| Workspace file keys | AES-256-GCM under the Space key version | none |
| Product keys, sharing private key | AES-256-GCM under the ARK | none |
| ARK | AES-256-GCM under Argon2id(password), the recovery secret, a device key or passkey PRF | none |
| Link shares | AES-256-GCM; the key travels in the URL fragment | none |
| Direct shares, workspace key grants | `xenode-kem/1` | hybrid |
| Key handoff to Drive/Photos | `xenode-kem/1` plus a 256-bit one-time secret | hybrid, and symmetric |

Grover's algorithm at most halves the effective strength of AES-256, which
still leaves 128 bits. Shor's algorithm breaks RSA and elliptic curves but does
not apply to AES, HKDF, SHA-2 or Argon2id. The weakest input is always the
user's Vault password; Argon2id slows guessing but cannot rescue a poor one.

## `xenode-kem/1`

`@xenode/crypto-core` `kem.ts`, stored algorithm name `X25519-MLKEM1024-A256GCM`.

- Fresh X25519 and ML-KEM-1024 (FIPS 203, category 5) encapsulations per
  message. HKDF-SHA-512 combines both shared secrets, the optional preshared
  secret and the full transcript into one AES-256-GCM key. An attacker must
  break both; either one alone is enough to keep the message secret.
- Every message authenticates its purpose and fields: `space-key` binds the key
  version, `share-key` its share, `key-handoff` the complete handoff binding. A
  message opens for nothing else.
- The leading suite byte (`0x01`) is the agility point. A new suite gets a new
  byte; decoders reject unknown suites, and RSA keys, rather than guess.
- The recipient's X25519 half is a non-extractable `CryptoKey`; the ML-KEM half
  is memory-only. Neither is persisted by a product.

## Handoff secret

The product tab creates a KEM keypair and a random 256-bit secret, and passes
both to Accounts in the broker URL's **fragment**, which browsers do not send to
servers. The handoff record holds only the sealed envelope and public-key
fingerprint, so a stolen database stays useless even if both KEM halves fall.
Never put the secret in a query string, a log or a stored request.

## Known limits

- `@noble/post-quantum` is self-audited; it has had no independent audit and
  JavaScript gives no constant-time guarantee. The X25519 half (WebCrypto) and
  the handoff secret are the hedge. Move to WebCrypto ML-KEM when browsers ship
  it.
- ML-KEM relies on structured lattices. The November 2026 quantum results
  against them are asymptotic and far from practical, but they are the reason
  for the largest parameter set, the hybrid, and keeping owner data off
  public-key encryption altogether.
- Recipients' public keys come from the server. A malicious server could
  substitute its own when somebody shares; there is no safety-code comparison
  yet. This is about trust in the server, not about computing power.
- Space-key grants bind purpose and key version, not the Space id.
- OIDC tokens are signed with RS256 and passkeys with the authenticator's
  algorithm. A future quantum attacker could forge a live sign-in, but could
  not decrypt recorded files with it. Change these when the ecosystem does.
- TLS is set by the proxy. Enable the `X25519MLKEM768` group there.
- X25519 WebCrypto needs Chrome 133, Safari 17 or Firefox 130, or later.
