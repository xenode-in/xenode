"use client";

import {
  decodeKemPublicKey,
  openOwnerShareKey,
  sealKeyToKemKey,
  sealOwnerShareKey,
} from "@xenode/crypto-core";
import { fromB64, toB64 } from "./utils";

export function bytesToBase64Url(bytes: Uint8Array): string {
  return toB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return fromB64(padded + "=".repeat((4 - (padded.length % 4)) % 4));
}

/** The owner's own copy of a link key: symmetric, bound to the link token. */
export async function encryptShareKeyForOwner(
  shareKeyRaw: Uint8Array,
  personalKey: CryptoKey,
  token: string,
): Promise<string> {
  return toB64(await sealOwnerShareKey(shareKeyRaw, personalKey, token));
}

export async function decryptOwnerShareKey(
  ownerEncryptedShareKey: string,
  personalKey: CryptoKey,
  token: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return (await openOwnerShareKey(
    fromB64(ownerEncryptedShareKey),
    personalKey,
    token,
  )) as Uint8Array<ArrayBuffer>;
}

/** Seals a share key to another account's published key, bound to the shared file. */
export function wrapShareKeyForRecipient(
  shareKeyRaw: Uint8Array,
  recipientPublicKey: string,
  fileId: string,
): Promise<string> {
  return sealKeyToKemKey(shareKeyRaw, decodeKemPublicKey(recipientPublicKey), {
    purpose: "share-key",
    fields: [fileId],
  });
}

export async function importShareKey(
  shareKeyRaw: Uint8Array,
  usages: KeyUsage[],
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    shareKeyRaw.buffer.slice(
      shareKeyRaw.byteOffset,
      shareKeyRaw.byteOffset + shareKeyRaw.byteLength,
    ) as ArrayBuffer,
    { name: "AES-GCM" },
    false,
    usages,
  );
}
