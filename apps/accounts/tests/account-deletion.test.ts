import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Types } from "mongoose";
import {
  ProductSession,
  RateLimitWindow,
  Space,
  connectDatabase,
  disconnectDatabaseForTests,
  getDatabase,
} from "@xenode/database";

const mocks = vi.hoisted(() => ({ session: vi.fn(), revoked: vi.fn() }));
vi.mock("@/lib/session", () => ({ getAccountsSession: mocks.session }));
vi.mock("@/lib/realtime", () => ({ publishProductSessionRevoked: mocks.revoked }));

import { DELETE } from "../app/api/account/route";

const origin = "https://accounts.example.test";
const accountId = new Types.ObjectId().toHexString();
const ref = new Types.ObjectId(accountId);
const email = "Owner@example.test";
let server: MongoMemoryReplSet;

function session(ageMs = 60_000, overrides: Record<string, unknown> = {}) {
  return {
    user: { id: accountId, email, twoFactorEnabled: true },
    session: {
      id: "issuer",
      createdAt: new Date(Date.now() - ageMs),
      twoFactorVerifiedAt: new Date(),
      ...overrides,
    },
  };
}
const remove = (confirmEmail: unknown = email, from = origin) =>
  DELETE(new Request(`${origin}/api/account`, {
    method: "DELETE",
    headers: { origin: from, "content-type": "application/json" },
    body: JSON.stringify({ confirmEmail }),
  }));
const exists = async () => (await getDatabase().collection("user").countDocuments({ _id: ref })) === 1;

beforeAll(async () => {
  server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  vi.stubEnv("MONGODB_URI", server.getUri());
  vi.stubEnv("ACCOUNTS_ORIGIN", origin);
  await connectDatabase();
  await RateLimitWindow.init();
}, 120_000);
afterAll(async () => {
  await disconnectDatabaseForTests();
  await server.stop();
  vi.unstubAllEnvs();
});
beforeEach(async () => {
  vi.clearAllMocks();
  mocks.session.mockResolvedValue(session());
  const db = getDatabase();
  await db.collection("user").insertOne({ _id: ref, email });
  await db.collection("userVaults").insertOne({ accountId, envelope: "sealed" });
  await Space.create({
    _id: `space_personal_${accountId}`, type: "personal", ownerAccountId: accountId, createdByAccountId: accountId,
  });
  await ProductSession.create({
    sessionId: "drive-session", accountId, productId: "drive", issuerSessionId: "issuer", clientId: "drive",
    authenticatedAt: new Date(), sessionVersion: 1, expiresAt: new Date(Date.now() + 60_000),
  });
});
afterEach(async () => {
  for (const { name } of await getDatabase().listCollections().toArray()) {
    await getDatabase().collection(name).deleteMany({});
  }
});

describe("self-service account deletion", () => {
  it("removes identity and Vault, closes the Space and tells open products", async () => {
    const response = await remove("  owner@EXAMPLE.test ");
    expect(response.status).toBe(202);
    expect(await exists()).toBe(false);
    expect(await getDatabase().collection("userVaults").countDocuments({ accountId })).toBe(0);
    expect(await ProductSession.countDocuments({ accountId })).toBe(0);
    expect((await Space.findOne({ ownerAccountId: accountId }).lean())?.status).toBe("deleted");
    expect(mocks.revoked).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "drive-session" }));
    expect(await getDatabase().collection("auditEvents").countDocuments({ action: "account.deleted" })).toBe(1);
  });

  it("takes the Freefall credits and PCs with it once the plan ends", async () => {
    const db = getDatabase();
    await db.collection("freefallAccounts").insertOne({ accountId, status: "active", cancelAtEnd: true });
    await db.collection("freefallDevices").insertOne({ accountId, keyHash: "a" });
    await db.collection("freefallGrants").insertOne({ accountId, source: "promo", ref: "x", left: 5 });
    expect((await remove()).status).toBe(202);
    for (const name of ["freefallAccounts", "freefallDevices", "freefallGrants"]) {
      expect(await db.collection(name).countDocuments({ accountId })).toBe(0);
    }
  });

  it("needs a recent, fully authenticated sign-in from Accounts itself", async () => {
    mocks.session.mockResolvedValue(session(11 * 60_000));
    const stale = await remove();
    expect(stale.status).toBe(403);
    expect((await stale.json()).code).toBe("recent_auth_required");
    mocks.session.mockResolvedValue(session(60_000, { twoFactorVerifiedAt: null }));
    expect((await remove()).status).toBe(403);
    mocks.session.mockResolvedValue(null);
    expect((await remove()).status).toBe(401);
    mocks.session.mockResolvedValue(session());
    expect((await remove(email, "https://evil.example")).status).toBe(403);
    expect(await exists()).toBe(true);
  });

  it("needs the exact email", async () => {
    for (const value of ["", "someone@example.test", null, { $ne: "" }]) {
      expect((await remove(value)).status).toBe(400);
    }
    expect(await exists()).toBe(true);
  });

  it.each([
    ["member", { userId: accountId, organizationId: "org" }, "organization_membership"],
    ["subscriptions", { userId: accountId, status: "active" }, "active_subscription"],
    ["freefallAccounts", { accountId, status: "active", cancelAtEnd: false }, "active_subscription"],
  ])("changes nothing while a %s record blocks it", async (collection, record, code) => {
    await getDatabase().collection(collection).insertOne({ ...record });
    const response = await remove();
    expect(response.status).toBe(409);
    expect((await response.json()).code).toBe(code);
    expect(await exists()).toBe(true);
    expect(await ProductSession.countDocuments({ accountId, revokedAt: { $exists: false } })).toBe(1);
    expect((await Space.findOne({ ownerAccountId: accountId }).lean())?.status).toBe("active");
    expect(mocks.revoked).not.toHaveBeenCalled();
  });
});
