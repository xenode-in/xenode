import { generateKemPrivateKeyBytes } from "@xenode/crypto-core";
import { describe, expect, it } from "vitest";
import {
  consumeProductSpaceKey,
  consumeProductKeyBundle,
  createProductHandoffRequest,
  createHandoffRecipient,
  handoffDestinationOf,
  parseHandoffDestination,
  parseSealedHandoff,
  sealProductSpaceKey,
  sealProductKeyBundle,
  type HandoffBinding,
  type HandoffStore,
} from "../src";

function oneTimeStore(): HandoffStore {
  const consumed = new Set<string>();
  return {
    async consume(id) {
      if (consumed.has(id)) return false;
      consumed.add(id);
      return true;
    },
  };
}

const binding: HandoffBinding = {
  transactionId: "tx_1",
  accountId: "acct_1",
  clientId: "photos-web",
  productId: "photos",
  spaceId: "space_1",
  destinationOrigin: "https://photos.xenode.in",
  state: "state_1",
  nonce: "nonce_1",
};

describe("encrypted key handoff", () => {
  it("delivers only the requested product key and is single use", async () => {
    const destination = await createHandoffRecipient();
    const key = crypto.getRandomValues(new Uint8Array(32));
    const sealed = await sealProductSpaceKey(
      key,
      handoffDestinationOf(destination),
      binding,
      new Date(Date.now() + 60_000),
    );
    const store = oneTimeStore();

    expect(
      await consumeProductSpaceKey(
        sealed,
        destination,
        binding,
        store,
      ),
    ).toEqual(key);
    await expect(
      consumeProductSpaceKey(sealed, destination, binding, store),
    ).rejects.toThrow("consumed");
  });

  it("rejects wrong origin, client, product, Space, state, and nonce", async () => {
    const destination = await createHandoffRecipient();
    const sealed = await sealProductSpaceKey(
      crypto.getRandomValues(new Uint8Array(32)),
      handoffDestinationOf(destination),
      binding,
      new Date(Date.now() + 60_000),
    );

    for (const changed of [
      { destinationOrigin: "https://evil.example" },
      { clientId: "drive-web" },
      { productId: "drive" },
      { spaceId: "space_2" },
      { state: "other" },
      { nonce: "other" },
    ]) {
      await expect(
        consumeProductSpaceKey(
          sealed,
          destination,
          { ...binding, ...changed },
          oneTimeStore(),
        ),
      ).rejects.toThrow("binding");
    }
  });

  it("delivers the Drive product and subordinate sharing keys only to the bound Space", async () => {
    const destination = await createHandoffRecipient();
    const driveBinding: HandoffBinding = {
      ...binding,
      clientId: "xenode-drive-web",
      productId: "drive",
      destinationOrigin: "https://drive.xenode.in",
    };
    const bundle = {
      productSpaceKey: crypto.getRandomValues(new Uint8Array(32)),
      sharingPrivateKey: generateKemPrivateKeyBytes(),
    };
    const sealed = await sealProductKeyBundle(
      bundle,
      handoffDestinationOf(destination),
      driveBinding,
      new Date(Date.now() + 60_000),
    );
    const serialized = JSON.stringify(sealed);
    expect(serialized).not.toContain(
      Buffer.from(bundle.productSpaceKey).toString("base64url"),
    );
    expect(serialized).not.toContain(
      Buffer.from(bundle.sharingPrivateKey).toString("base64url"),
    );

    const opened = await consumeProductKeyBundle(
      sealed,
      destination,
      driveBinding,
      oneTimeStore(),
    );
    expect(opened).toEqual(bundle);
    await expect(
      consumeProductKeyBundle(
        sealed,
        destination,
        { ...driveBinding, spaceId: "space_2" },
        oneTimeStore(),
      ),
    ).rejects.toThrow("binding");
  });

  it("creates a fully bound broker request and rejects malformed payloads", async () => {
    const request = await createProductHandoffRequest({
      accountsOrigin: "https://accounts.xenode.in",
      accountId: "acct_1",
      clientId: "xenode-photos-web",
      productId: "photos",
      spaceId: "space_1",
      destinationOrigin: "https://photos.xenode.in",
      mode: "iframe",
    });
    const broker = new URL(request.brokerUrl);
    expect(broker.origin).toBe("https://accounts.xenode.in");
    expect(broker.pathname).toBe("/security/key-handoff");
    expect(broker.searchParams.get("transactionId")).toBe(
      request.binding.transactionId,
    );
    expect(broker.searchParams.get("productId")).toBe("photos");
    expect(broker.searchParams.get("mode")).toBe("iframe");
    expect(request.recipient.privateKey.x25519.extractable).toBe(false);

    // The key and secret travel only in the fragment, which no server receives.
    const destination = parseHandoffDestination(broker.hash);
    expect(destination).toEqual(handoffDestinationOf(request.recipient));
    const secret = Buffer.from(request.recipient.secret).toString("base64url");
    expect(broker.hash).toContain(secret);
    expect(broker.pathname + broker.search).not.toContain(secret);
    expect(broker.searchParams.has("publicKey")).toBe(false);

    const sealed = await sealProductSpaceKey(
      crypto.getRandomValues(new Uint8Array(32)),
      destination!,
      request.binding,
      new Date(Date.now() + 60_000),
    );
    expect(parseSealedHandoff(JSON.stringify(sealed))).toEqual(sealed);
    expect(JSON.stringify(sealed)).not.toContain(secret);
    expect(() =>
      parseSealedHandoff({
        ...sealed,
        destinationKeyFingerprint: "tampered",
      }),
    ).toThrow("Invalid sealed handoff");
  });

  it("stays closed without the fragment secret and when its expiry is extended", async () => {
    const recipient = await createHandoffRecipient();
    const seal = () => sealProductSpaceKey(
      crypto.getRandomValues(new Uint8Array(32)),
      handoffDestinationOf(recipient),
      binding,
      new Date(Date.now() + 60_000),
    );
    // Everything a server or database holds, plus both private keys.
    await expect(consumeProductSpaceKey(
      await seal(),
      { ...recipient, secret: crypto.getRandomValues(new Uint8Array(32)) },
      binding,
      oneTimeStore(),
    )).rejects.toThrow("decryption failed");
    await expect(consumeProductSpaceKey(
      { ...(await seal()), expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
      recipient,
      binding,
      oneTimeStore(),
    )).rejects.toThrow("decryption failed");
  });

  it("rejects malformed destination fragments", () => {
    expect(parseHandoffDestination("")).toBeNull();
    expect(parseHandoffDestination("#other=1")).toBeNull();
    for (const bad of ["AQ", "AQ.short", `AQ.${"A".repeat(43)}`, `AQ.${"A".repeat(43)}.x`]) {
      expect(() => parseHandoffDestination(`#xenode-destination=${bad}`)).toThrow();
    }
  });
});
