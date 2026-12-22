import {
  decodeBase64Url,
  decodeKemPublicKey,
  encodeBase64Url,
  encodeKemPublicKey,
  generateKemKeyPair,
  KEM_OVERHEAD_BYTES,
  KEM_PRIVATE_KEY_BYTES,
  openWithKemKey,
  sealToKemKey,
  type KemContext,
  type KemPrivateKey,
  type KemPublicKey,
} from "@xenode/crypto-core";

export { fetchHandoffResponse, createHandoffAttempt } from "./consume";

export interface HandoffBinding {
  transactionId: string;
  accountId: string;
  clientId: string;
  productId: string;
  spaceId: string;
  destinationOrigin: string;
  state: string;
  nonce: string;
}

/** What the server stores. The preshared secret is deliberately not part of it. */
export interface SealedHandoff {
  binding: HandoffBinding;
  destinationKeyFingerprint: string;
  ciphertext: string;
  expiresAt: string;
}

export interface HandoffStore {
  consume(transactionId: string, now: Date): Promise<boolean>;
}

/**
 * Where a handoff is sealed to: the product tab's ephemeral public key and a
 * one-time secret. Both reach Accounts in the broker URL's fragment, which
 * browsers never send to a server. The secret is mixed into the sealing key, so
 * a server that records every request and stored ciphertext still cannot open a
 * handoff even if both key-agreement algorithms are broken.
 */
export interface HandoffDestination {
  publicKey: KemPublicKey;
  secret: Uint8Array;
}

/** The product tab's half; memory only. */
export interface HandoffRecipient {
  privateKey: KemPrivateKey;
  secret: Uint8Array;
}

export interface PendingHandoff {
  binding: HandoffBinding;
  recipient: HandoffRecipient;
  destinationKeyFingerprint: string;
  brokerUrl: string;
}

const FRAGMENT_KEY = "xenode-destination";
const SECRET_BYTES = 32;

export function createOneTimeHandoffStore(): HandoffStore {
  const consumed = new Set<string>();
  return {
    async consume(transactionId) {
      if (consumed.has(transactionId)) return false;
      consumed.add(transactionId);
      return true;
    },
  };
}

function handoffContext(binding: HandoffBinding, expiresAt: string): KemContext {
  return {
    purpose: "key-handoff",
    fields: [
      binding.transactionId,
      binding.accountId,
      binding.clientId,
      binding.productId,
      binding.spaceId,
      binding.destinationOrigin,
      binding.state,
      binding.nonce,
      expiresAt,
    ],
  };
}

export async function fingerprintHandoffPublicKey(publicKey: KemPublicKey): Promise<string> {
  return encodeBase64Url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", publicKey.encoded as BufferSource)),
  );
}

function randomToken(): string {
  return encodeBase64Url(crypto.getRandomValues(new Uint8Array(24)));
}

export function encodeHandoffDestination(destination: HandoffDestination): string {
  return `${FRAGMENT_KEY}=${encodeKemPublicKey(destination.publicKey)}.${encodeBase64Url(destination.secret)}`;
}

/** Reads a broker URL fragment (with or without "#"); null when it carries no destination. */
export function parseHandoffDestination(fragment: string): HandoffDestination | null {
  const value = new URLSearchParams(fragment.replace(/^#/u, "")).get(FRAGMENT_KEY);
  if (!value) return null;
  const [publicKey, secret, ...rest] = value.split(".");
  if (!publicKey || !secret || rest.length || !/^[A-Za-z0-9_-]{43}$/u.test(secret)) {
    throw new Error("Invalid handoff destination");
  }
  const secretBytes = decodeBase64Url(secret);
  if (secretBytes.length !== SECRET_BYTES) throw new Error("Invalid handoff destination");
  return { publicKey: decodeKemPublicKey(publicKey), secret: secretBytes };
}

export async function createHandoffRecipient(): Promise<HandoffRecipient> {
  return {
    privateKey: await generateKemKeyPair(),
    secret: crypto.getRandomValues(new Uint8Array(SECRET_BYTES)),
  };
}

export function handoffDestinationOf(recipient: HandoffRecipient): HandoffDestination {
  return { publicKey: recipient.privateKey.publicKey, secret: recipient.secret };
}

export async function createProductHandoffRequest(args: {
  accountsOrigin: string;
  accountId: string;
  clientId: string;
  productId: string;
  spaceId: string;
  destinationOrigin: string;
  /**
   * Transport for the sealed key. `"popup"` (default) keeps the window.open +
   * postMessage flow. `"redirect"` makes the broker navigate the whole tab back
   * to `returnPath` on the destination origin when done — no popup, no click.
   */
  mode?: "popup" | "iframe" | "redirect";
  /** Same-origin path (must start with a single "/") to return to in redirect mode. */
  returnPath?: string;
}): Promise<PendingHandoff> {
  const accountsOrigin = new URL(args.accountsOrigin).origin;
  const destinationOrigin = new URL(args.destinationOrigin).origin;
  const recipient = await createHandoffRecipient();
  const destination = handoffDestinationOf(recipient);
  const binding: HandoffBinding = {
    transactionId: randomToken(),
    accountId: args.accountId,
    clientId: args.clientId,
    productId: args.productId,
    spaceId: args.spaceId,
    destinationOrigin,
    state: randomToken(),
    nonce: randomToken(),
  };
  const brokerUrl = new URL("/security/key-handoff", accountsOrigin);
  for (const [name, value] of Object.entries(binding)) {
    brokerUrl.searchParams.set(name, value);
  }
  if (args.mode === "redirect") {
    brokerUrl.searchParams.set("mode", "redirect");
    // Only ever a same-origin path; the broker re-validates before redirecting.
    const returnPath =
      args.returnPath && /^\/(?!\/)/u.test(args.returnPath)
        ? args.returnPath
        : "/";
    brokerUrl.searchParams.set("returnPath", returnPath);
  } else if (args.mode === "iframe") {
    brokerUrl.searchParams.set("mode", "iframe");
  }
  brokerUrl.hash = encodeHandoffDestination(destination);
  return {
    binding,
    recipient,
    destinationKeyFingerprint: await fingerprintHandoffPublicKey(destination.publicKey),
    brokerUrl: brokerUrl.toString(),
  };
}

function hasBinding(value: unknown): value is HandoffBinding {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<HandoffBinding>;
  return [
    candidate.transactionId,
    candidate.accountId,
    candidate.clientId,
    candidate.productId,
    candidate.spaceId,
    candidate.destinationOrigin,
    candidate.state,
    candidate.nonce,
  ].every((item) => typeof item === "string" && item.length > 0);
}

export function parseSealedHandoff(value: unknown): SealedHandoff {
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch {
      throw new Error("Invalid sealed handoff");
    }
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid sealed handoff");
  }
  const sealed = parsed as Partial<SealedHandoff>;
  if (
    !hasBinding(sealed.binding) ||
    typeof sealed.destinationKeyFingerprint !== "string" ||
    !/^[A-Za-z0-9_-]{43}$/u.test(sealed.destinationKeyFingerprint) ||
    typeof sealed.ciphertext !== "string" ||
    !/^[A-Za-z0-9_-]+$/u.test(sealed.ciphertext) ||
    sealed.ciphertext.length < Math.ceil((KEM_OVERHEAD_BYTES * 4) / 3) ||
    typeof sealed.expiresAt !== "string" ||
    !Number.isFinite(new Date(sealed.expiresAt).getTime())
  ) {
    throw new Error("Invalid sealed handoff");
  }
  return sealed as SealedHandoff;
}

async function sealHandoffPayload(
  plaintext: Uint8Array,
  destination: HandoffDestination,
  binding: HandoffBinding,
  expiresAt: Date,
): Promise<SealedHandoff> {
  if (expiresAt.getTime() <= Date.now()) throw new Error("Handoff already expired");
  const expiry = expiresAt.toISOString();
  return {
    binding: { ...binding },
    destinationKeyFingerprint: await fingerprintHandoffPublicKey(destination.publicKey),
    ciphertext: encodeBase64Url(
      await sealToKemKey(
        plaintext,
        destination.publicKey,
        handoffContext(binding, expiry),
        destination.secret,
      ),
    ),
    expiresAt: expiry,
  };
}

async function consumeHandoffPayload(
  sealed: SealedHandoff,
  recipient: HandoffRecipient,
  expected: HandoffBinding,
  store: HandoffStore,
  now: Date,
): Promise<Uint8Array> {
  if (
    JSON.stringify(sealed.binding) !== JSON.stringify(expected) ||
    new Date(sealed.expiresAt).getTime() <= now.getTime()
  ) {
    throw new Error("Handoff binding mismatch or expiry");
  }
  if (!(await store.consume(expected.transactionId, now))) {
    throw new Error("Handoff already consumed");
  }
  try {
    return await openWithKemKey(
      decodeBase64Url(sealed.ciphertext),
      recipient.privateKey,
      handoffContext(expected, sealed.expiresAt),
      recipient.secret,
    );
  } catch (error) {
    throw new Error("Handoff decryption failed", { cause: error });
  }
}

export async function sealProductSpaceKey(
  productSpaceKey: Uint8Array,
  destination: HandoffDestination,
  binding: HandoffBinding,
  expiresAt: Date,
): Promise<SealedHandoff> {
  if (productSpaceKey.length !== 32) {
    throw new Error("ProductSpaceKey must be 256 bits");
  }
  return sealHandoffPayload(productSpaceKey, destination, binding, expiresAt);
}

export async function consumeProductSpaceKey(
  sealed: SealedHandoff,
  recipient: HandoffRecipient,
  expected: HandoffBinding,
  store: HandoffStore,
  now = new Date(),
): Promise<Uint8Array> {
  const key = await consumeHandoffPayload(sealed, recipient, expected, store, now);
  if (key.length !== 32) {
    key.fill(0);
    throw new Error("ProductSpaceKey must be 256 bits");
  }
  return key;
}

/** Drive also needs the sharing private key; its public half derives from it. */
export interface ProductKeyHandoffBundle {
  productSpaceKey: Uint8Array;
  sharingPrivateKey: Uint8Array;
}

const BUNDLE_VERSION = 2;
const BUNDLE_BYTES = 1 + 32 + KEM_PRIVATE_KEY_BYTES;

export async function sealProductKeyBundle(
  bundle: ProductKeyHandoffBundle,
  destination: HandoffDestination,
  binding: HandoffBinding,
  expiresAt: Date,
): Promise<SealedHandoff> {
  if (bundle.productSpaceKey.length !== 32) {
    throw new Error("ProductSpaceKey must be 256 bits");
  }
  if (bundle.sharingPrivateKey.length !== KEM_PRIVATE_KEY_BYTES) {
    throw new Error("Invalid sharing private key");
  }
  const plaintext = new Uint8Array(BUNDLE_BYTES);
  plaintext[0] = BUNDLE_VERSION;
  plaintext.set(bundle.productSpaceKey, 1);
  plaintext.set(bundle.sharingPrivateKey, 33);
  try {
    return await sealHandoffPayload(plaintext, destination, binding, expiresAt);
  } finally {
    plaintext.fill(0);
  }
}

export async function consumeProductKeyBundle(
  sealed: SealedHandoff,
  recipient: HandoffRecipient,
  expected: HandoffBinding,
  store: HandoffStore,
  now = new Date(),
): Promise<ProductKeyHandoffBundle> {
  const plaintext = await consumeHandoffPayload(sealed, recipient, expected, store, now);
  try {
    if (plaintext.length !== BUNDLE_BYTES || plaintext[0] !== BUNDLE_VERSION) {
      throw new Error("Invalid product key handoff bundle");
    }
    return {
      productSpaceKey: plaintext.slice(1, 33),
      sharingPrivateKey: plaintext.slice(33),
    };
  } finally {
    plaintext.fill(0);
  }
}
