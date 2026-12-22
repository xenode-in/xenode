import { describe, expect, it } from "vitest";
import {
  decodeKemPublicKey,
  encodeKemPublicKey,
  generateKemKeyPair,
  generateKemPrivateKeyBytes,
  importKemPrivateKey,
  KEM_OVERHEAD_BYTES,
  KEM_PUBLIC_KEY_BYTES,
  openKeyWithKemKey,
  openWithKemKey,
  sealKeyToKemKey,
  sealToKemKey,
  type KemContext,
  type KemPrivateKey,
} from "../src";

const context: KemContext = { purpose: "share-key", fields: ["65f0aaaaaaaaaaaaaaaaaaaa"] };
const random = () => crypto.getRandomValues(new Uint8Array(32));

describe("xenode-kem/1", () => {
  it("round-trips a key and never repeats a ciphertext", async () => {
    const recipient = await generateKemKeyPair();
    const key = random();
    const first = await sealKeyToKemKey(key, recipient.publicKey, context);
    const second = await sealKeyToKemKey(key, recipient.publicKey, context);
    expect(first).not.toBe(second);
    expect(await openKeyWithKemKey(first, recipient, context)).toEqual(key);
    expect(await openKeyWithKemKey(second, recipient, context)).toEqual(key);
  });

  it("derives the published key from the private bytes and round-trips its encoding", async () => {
    const bytes = generateKemPrivateKeyBytes();
    const [one, two] = [await importKemPrivateKey(bytes), await importKemPrivateKey(bytes)];
    const encoded = encodeKemPublicKey(one.publicKey);
    expect(encodeKemPublicKey(two.publicKey)).toBe(encoded);
    expect(one.publicKey.encoded).toHaveLength(KEM_PUBLIC_KEY_BYTES);
    const key = random();
    const sealed = await sealKeyToKemKey(key, decodeKemPublicKey(encoded), context);
    expect(await openKeyWithKemKey(sealed, two, context)).toEqual(key);
    expect(one.x25519.extractable).toBe(false);
  });

  // The point of the hybrid: holding either half alone opens nothing.
  it("needs both the X25519 and the ML-KEM private key", async () => {
    const recipient = await generateKemKeyPair();
    const attacker = await generateKemKeyPair();
    const sealed = await sealToKemKey(random(), recipient.publicKey, context);
    const brokenCurve: KemPrivateKey = { ...recipient, mlkem: attacker.mlkem };
    const brokenLattice: KemPrivateKey = { ...recipient, x25519: attacker.x25519 };
    await expect(openWithKemKey(sealed, brokenCurve, context)).rejects.toThrow();
    await expect(openWithKemKey(sealed, brokenLattice, context)).rejects.toThrow();
    await expect(openWithKemKey(sealed, attacker, context)).rejects.toThrow();
  });

  it("stays closed without the preshared secret even with both private keys", async () => {
    const recipient = await generateKemKeyPair();
    const secret = random();
    const message = random();
    const sealed = await sealToKemKey(message, recipient.publicKey, context, secret);
    expect(await openWithKemKey(sealed, recipient, context, secret)).toEqual(message);
    await expect(openWithKemKey(sealed, recipient, context)).rejects.toThrow();
    await expect(openWithKemKey(sealed, recipient, context, random())).rejects.toThrow();
    await expect(
      sealToKemKey(message, recipient.publicKey, context, new Uint8Array(16)),
    ).rejects.toThrow("256 bits");
  });

  it("binds purpose, fields and every byte of the message", async () => {
    const recipient = await generateKemKeyPair();
    const sealed = await sealToKemKey(random(), recipient.publicKey, context);
    for (const other of [
      { ...context, purpose: "space-key" },
      { ...context, fields: ["65f0bbbbbbbbbbbbbbbbbbbb"] },
      { ...context, fields: [...context.fields, "extra"] },
    ] as KemContext[]) {
      await expect(openWithKemKey(sealed, recipient, other)).rejects.toThrow();
    }
    // Suite, ephemeral key, ML-KEM ciphertext, IV, body and tag.
    for (const index of [0, 1, 40, 1_600, 1_605, 1_620, sealed.length - 1]) {
      const tampered = sealed.slice();
      tampered[index] ^= 1;
      await expect(openWithKemKey(tampered, recipient, context)).rejects.toThrow();
    }
    await expect(
      openWithKemKey(sealed.slice(0, KEM_OVERHEAD_BYTES - 1), recipient, context),
    ).rejects.toThrow("Unsupported");
    await expect(
      sealToKemKey(random(), recipient.publicKey, { purpose: "share-key", fields: ["a\u001fb"] }),
    ).rejects.toThrow("context");
  });

  it("refuses RSA, truncated, unknown-suite and low-order public keys", async () => {
    const { publicKey } = await generateKemKeyPair();
    const rsa = (await crypto.subtle.generateKey(
      { name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["encrypt", "decrypt"],
    )) as CryptoKeyPair;
    const spki = new Uint8Array(await crypto.subtle.exportKey("spki", rsa.publicKey));
    const otherSuite = publicKey.encoded.slice();
    otherSuite[0] = 2;
    for (const bad of [spki, publicKey.encoded.slice(1), otherSuite, "not base64!", ""]) {
      expect(() => decodeKemPublicKey(bad)).toThrow("Invalid public encryption key");
    }
    const lowOrder = publicKey.encoded.slice();
    lowOrder.fill(0, 1, 33);
    await expect(sealToKemKey(random(), decodeKemPublicKey(lowOrder), context)).rejects.toThrow();
  });
});
