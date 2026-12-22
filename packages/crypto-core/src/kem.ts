import { ml_kem1024 } from "@noble/post-quantum/ml-kem.js";
import { concatBytes, decodeBase64Url, encodeBase64Url, utf8 } from "./encoding";

/**
 * Hybrid post-quantum public-key encryption, `xenode-kem/1`.
 *
 * The only public-key encryption in Xenode. Used solely where one party must
 * encrypt to another account's published key (direct shares, workspace key
 * grants) and, together with a preshared secret, for the product key handoff.
 * Anything an account encrypts to itself uses symmetric keys instead.
 *
 * Each message runs X25519 and ML-KEM-1024 (FIPS 203) with fresh ephemeral
 * secrets and derives one AES-256-GCM key from both shared secrets and the
 * full transcript, so an attacker must break both. The leading suite byte lets
 * a later suite (for example with a code-based KEM) replace this one.
 */
export const KEM_FORMAT = "xenode-kem/1";
/** Stored beside a sealed grant so records say which suite sealed them. */
export const KEM_ALGORITHM = "X25519-MLKEM1024-A256GCM";

const SUITE = 0x01;
const X25519_BYTES = 32;
const MLKEM_SEED_BYTES = 64;
const MLKEM_PUBLIC_BYTES = 1568;
const MLKEM_CIPHERTEXT_BYTES = 1568;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export const KEM_PUBLIC_KEY_BYTES = 1 + X25519_BYTES + MLKEM_PUBLIC_BYTES;
export const KEM_PRIVATE_KEY_BYTES = 1 + X25519_BYTES + MLKEM_SEED_BYTES;
/** Bytes a sealed message adds to its plaintext. */
export const KEM_OVERHEAD_BYTES =
  1 + X25519_BYTES + MLKEM_CIPHERTEXT_BYTES + IV_BYTES + TAG_BYTES;

/** DER header of an RFC 8410 X25519 PKCS#8 key; the 32-byte scalar follows. */
const X25519_PKCS8_PREFIX = Uint8Array.from([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
]);

export interface KemPublicKey {
  readonly kind: "xenode-kem-public";
  readonly encoded: Uint8Array;
}

/**
 * The X25519 half is a non-extractable CryptoKey. Script that reads this
 * object's bytes gets the ML-KEM half only, which opens nothing on its own.
 */
export interface KemPrivateKey {
  readonly kind: "xenode-kem-private";
  readonly x25519: CryptoKey;
  readonly mlkem: Uint8Array;
  readonly publicKey: KemPublicKey;
}

/**
 * What a message is for. Every field is authenticated; a message opens only
 * with the same purpose and fields in the same order.
 */
export interface KemContext {
  purpose: "share-key" | "space-key" | "key-handoff";
  fields: readonly string[];
}

function contextBytes(context: KemContext): Uint8Array {
  const parts = [KEM_FORMAT, context.purpose, ...context.fields];
  for (const part of parts) {
    if (!part || part.includes("\u001f")) throw new Error("Invalid key encryption context");
  }
  return utf8(parts.join("\u001f"));
}

function importX25519Public(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw as BufferSource, { name: "X25519" }, true, []);
}

async function importX25519Private(scalar: Uint8Array, extractable: boolean): Promise<CryptoKey> {
  const pkcs8 = concatBytes(X25519_PKCS8_PREFIX, scalar);
  try {
    return await crypto.subtle.importKey(
      "pkcs8",
      pkcs8 as BufferSource,
      { name: "X25519" },
      extractable,
      ["deriveBits"],
    );
  } finally {
    pkcs8.fill(0);
  }
}

async function x25519Shared(privateKey: CryptoKey, publicRaw: Uint8Array): Promise<Uint8Array> {
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "X25519", public: await importX25519Public(publicRaw) },
      privateKey,
      256,
    ),
  );
  // WebCrypto rejects low-order points; keep the RFC 7748 check regardless.
  if (shared.every((byte) => byte === 0)) throw new Error("Invalid X25519 public key");
  return shared;
}

function splitPublic(encoded: Uint8Array) {
  return {
    x25519: encoded.subarray(1, 1 + X25519_BYTES),
    mlkem: encoded.subarray(1 + X25519_BYTES),
  };
}

/** Parses a published key; refuses any other suite or length (RSA keys included). */
export function decodeKemPublicKey(value: string | Uint8Array): KemPublicKey {
  let encoded: Uint8Array;
  try {
    encoded = typeof value === "string" ? decodeBase64Url(value) : value.slice();
  } catch {
    throw new Error("Invalid public encryption key");
  }
  if (encoded.length !== KEM_PUBLIC_KEY_BYTES || encoded[0] !== SUITE) {
    throw new Error("Invalid public encryption key");
  }
  return { kind: "xenode-kem-public", encoded };
}

export function encodeKemPublicKey(key: KemPublicKey): string {
  return encodeBase64Url(key.encoded);
}

/** New private key bytes: suite, X25519 scalar and ML-KEM seed. Seal, then zero. */
export function generateKemPrivateKeyBytes(): Uint8Array {
  const bytes = new Uint8Array(KEM_PRIVATE_KEY_BYTES);
  crypto.getRandomValues(bytes);
  bytes[0] = SUITE;
  return bytes;
}

/**
 * Imports private key bytes and derives the public key from them, so a caller
 * never has to trust a separately supplied public half.
 */
export async function importKemPrivateKey(bytes: Uint8Array): Promise<KemPrivateKey> {
  if (bytes.length !== KEM_PRIVATE_KEY_BYTES || bytes[0] !== SUITE) {
    throw new Error("Invalid private encryption key");
  }
  const scalar = bytes.slice(1, 1 + X25519_BYTES);
  const seed = bytes.slice(1 + X25519_BYTES);
  try {
    // The public half is only readable through an extractable, short-lived import.
    const jwk = await crypto.subtle.exportKey("jwk", await importX25519Private(scalar, true));
    if (!jwk.x) throw new Error("Invalid private encryption key");
    const mlkem = ml_kem1024.keygen(seed);
    return {
      kind: "xenode-kem-private",
      x25519: await importX25519Private(scalar, false),
      mlkem: mlkem.secretKey,
      publicKey: decodeKemPublicKey(
        concatBytes(Uint8Array.of(SUITE), decodeBase64Url(jwk.x), mlkem.publicKey),
      ),
    };
  } finally {
    scalar.fill(0);
    seed.fill(0);
  }
}

/** An ephemeral key pair whose private bytes never leave this function. */
export async function generateKemKeyPair(): Promise<KemPrivateKey> {
  const bytes = generateKemPrivateKeyBytes();
  try {
    return await importKemPrivateKey(bytes);
  } finally {
    bytes.fill(0);
  }
}

async function deriveMessageKey(args: {
  mlkemShared: Uint8Array;
  x25519Shared: Uint8Array;
  presharedSecret?: Uint8Array;
  mlkemCiphertext: Uint8Array;
  ephemeralPublic: Uint8Array;
  recipient: Uint8Array;
  context: Uint8Array;
}): Promise<CryptoKey> {
  if (args.presharedSecret && args.presharedSecret.length !== 32) {
    throw new Error("Preshared secret must be 256 bits");
  }
  // Every part has a fixed length except the context, which comes last.
  const transcript = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-512",
      concatBytes(
        Uint8Array.of(SUITE, args.presharedSecret ? 1 : 0),
        args.recipient,
        args.ephemeralPublic,
        args.mlkemCiphertext,
        args.context,
      ) as BufferSource,
    ),
  );
  const secret = concatBytes(
    args.mlkemShared,
    args.x25519Shared,
    args.presharedSecret ?? new Uint8Array(0),
  );
  try {
    const hkdf = await crypto.subtle.importKey("raw", secret as BufferSource, "HKDF", false, [
      "deriveKey",
    ]);
    return await crypto.subtle.deriveKey(
      {
        name: "HKDF",
        hash: "SHA-512",
        salt: transcript as BufferSource,
        info: utf8(`${KEM_FORMAT}/message-key`) as BufferSource,
      },
      hkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    secret.fill(0);
  }
}

/**
 * Seals `plaintext` to a public key. Layout: suite, ephemeral X25519 key,
 * ML-KEM ciphertext, IV, AES-GCM ciphertext. With `presharedSecret` the message
 * also needs that secret, and so stays closed even if both KEMs are broken.
 */
export async function sealToKemKey(
  plaintext: Uint8Array,
  recipient: KemPublicKey,
  context: KemContext,
  presharedSecret?: Uint8Array,
): Promise<Uint8Array> {
  const info = contextBytes(context);
  const keys = splitPublic(recipient.encoded);
  const ephemeral = (await crypto.subtle.generateKey({ name: "X25519" }, false, [
    "deriveBits",
  ])) as CryptoKeyPair;
  const ephemeralPublic = new Uint8Array(
    await crypto.subtle.exportKey("raw", ephemeral.publicKey),
  );
  const classical = await x25519Shared(ephemeral.privateKey, keys.x25519);
  const quantum = ml_kem1024.encapsulate(keys.mlkem);
  try {
    const key = await deriveMessageKey({
      mlkemShared: quantum.sharedSecret,
      x25519Shared: classical,
      presharedSecret,
      mlkemCiphertext: quantum.cipherText,
      ephemeralPublic,
      recipient: recipient.encoded,
      context: info,
    });
    const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: info as BufferSource, tagLength: 128 },
      key,
      plaintext as BufferSource,
    );
    return concatBytes(
      Uint8Array.of(SUITE),
      ephemeralPublic,
      quantum.cipherText,
      iv,
      new Uint8Array(ciphertext),
    );
  } finally {
    classical.fill(0);
    quantum.sharedSecret.fill(0);
  }
}

export async function openWithKemKey(
  sealed: Uint8Array,
  privateKey: KemPrivateKey,
  context: KemContext,
  presharedSecret?: Uint8Array,
): Promise<Uint8Array> {
  if (sealed.length < KEM_OVERHEAD_BYTES || sealed[0] !== SUITE) {
    throw new Error("Unsupported key encryption format");
  }
  const info = contextBytes(context);
  const mlkemStart = 1 + X25519_BYTES;
  const ivStart = mlkemStart + MLKEM_CIPHERTEXT_BYTES;
  const ephemeralPublic = sealed.slice(1, mlkemStart);
  const mlkemCiphertext = sealed.slice(mlkemStart, ivStart);
  const classical = await x25519Shared(privateKey.x25519, ephemeralPublic);
  const quantum = ml_kem1024.decapsulate(mlkemCiphertext, privateKey.mlkem);
  try {
    const key = await deriveMessageKey({
      mlkemShared: quantum,
      x25519Shared: classical,
      presharedSecret,
      mlkemCiphertext,
      ephemeralPublic,
      recipient: privateKey.publicKey.encoded,
      context: info,
    });
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: sealed.slice(ivStart, ivStart + IV_BYTES),
          additionalData: info as BufferSource,
          tagLength: 128,
        },
        key,
        sealed.slice(ivStart + IV_BYTES),
      ),
    );
  } finally {
    classical.fill(0);
    quantum.fill(0);
  }
}

/** Seals a 256-bit key and returns it as base64url. */
export async function sealKeyToKemKey(
  key: Uint8Array,
  recipient: KemPublicKey,
  context: KemContext,
): Promise<string> {
  if (key.length !== 32) throw new Error("Sealed keys must be 256 bits");
  return encodeBase64Url(await sealToKemKey(key, recipient, context));
}

export async function openKeyWithKemKey(
  sealed: string,
  privateKey: KemPrivateKey,
  context: KemContext,
): Promise<Uint8Array> {
  const key = await openWithKemKey(decodeBase64Url(sealed), privateKey, context);
  if (key.length !== 32) {
    key.fill(0);
    throw new Error("Sealed keys must be 256 bits");
  }
  return key;
}
