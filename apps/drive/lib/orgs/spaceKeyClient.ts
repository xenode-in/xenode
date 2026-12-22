"use client";

import {
  decodeKemPublicKey,
  openKeyWithKemKey,
  sealKeyToKemKey,
  type KemPrivateKey,
  type KemPublicKey,
} from "@xenode/crypto-core";

export function generateOrgSpaceKey(): Uint8Array {
  const raw = new Uint8Array(32);
  crypto.getRandomValues(raw);
  return raw;
}

const grantContext = (keyVersion: number) =>
  ({ purpose: "space-key", fields: [String(keyVersion)] }) as const;

/** Seals one Space key version to a member's published key. */
export function wrapSpaceKey(args: {
  rawSpaceKey: Uint8Array;
  recipient: string | KemPublicKey;
  keyVersion: number;
}): Promise<string> {
  const recipient =
    typeof args.recipient === "string" ? decodeKemPublicKey(args.recipient) : args.recipient;
  return sealKeyToKemKey(args.rawSpaceKey, recipient, grantContext(args.keyVersion));
}

export function unwrapSpaceKeyGrant(args: {
  wrappedSpaceKey: string;
  privateKey: KemPrivateKey;
  keyVersion: number;
}): Promise<Uint8Array> {
  return openKeyWithKemKey(args.wrappedSpaceKey, args.privateKey, grantContext(args.keyVersion));
}

export interface SpaceKeyringEntry {
  keyVersion: number;
  rawSpaceKey: Uint8Array;
}

/** Unwrap every Space key version this member holds, newest first. */
export async function unwrapSpaceKeyring(args: {
  keys: Array<{ wrappedKey: string; keyVersion: number }>;
  privateKey: KemPrivateKey;
}): Promise<SpaceKeyringEntry[]> {
  const keyring = await Promise.all(
    args.keys.map(async (grant) => ({
      keyVersion: grant.keyVersion,
      rawSpaceKey: await unwrapSpaceKeyGrant({
        wrappedSpaceKey: grant.wrappedKey,
        privateKey: args.privateKey,
        keyVersion: grant.keyVersion,
      }),
    })),
  );
  return keyring.sort((left, right) => right.keyVersion - left.keyVersion);
}

/**
 * One grant per version: a new keyholder needs every version to read content
 * written before the latest rotation, and the server refuses partial sets.
 */
export async function wrapSpaceKeyringForPublicKey(args: {
  keyring: SpaceKeyringEntry[];
  recipientPublicKey: string;
}): Promise<Array<{ keyVersion: number; wrappedKey: string }>> {
  return Promise.all(
    args.keyring.map(async (entry) => ({
      keyVersion: entry.keyVersion,
      wrappedKey: await wrapSpaceKey({
        rawSpaceKey: entry.rawSpaceKey,
        recipient: args.recipientPublicKey,
        keyVersion: entry.keyVersion,
      }),
    })),
  );
}
