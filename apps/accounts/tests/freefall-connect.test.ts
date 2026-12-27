import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import { Types } from "mongoose";
import {
  FREEFALL_DEFAULTS, FreefallAccount, FreefallDevice, FreefallGrant, RateLimitWindow,
  connectDatabase, createFreefallLink, disconnectDatabaseForTests, findFreefallDevice, getDatabase, readFreefallBalance,
} from "@xenode/database";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("@/lib/session", () => ({ getAccountsSession: mocks.session }));

import { POST } from "../app/api/freefall/connect/route";

const origin = "https://accounts.example.test";
const accountId = new Types.ObjectId().toHexString();
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
let server: MongoMemoryReplSet;

function signedIn(emailVerified: boolean, more: Record<string, unknown> = {}) {
  mocks.session.mockResolvedValue({
    user: { id: accountId, email: "asha@example.test", emailVerified, twoFactorEnabled: false, ...more },
    session: { id: "issuer", createdAt: new Date(), twoFactorVerifiedAt: null },
  });
}
const connect = (code: unknown, from = origin) => POST(new Request(`${origin}/api/freefall/connect`, {
  method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify({ code }),
}));
const newPc = (name = "Asha's PC") => createFreefallLink({ keyHash: hash(`key of ${name}`), pcHash: hash(name), name });

beforeAll(async () => {
  server = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  vi.stubEnv("MONGODB_URI", server.getUri());
  vi.stubEnv("ACCOUNTS_ORIGIN", origin);
  await connectDatabase();
  await Promise.all([RateLimitWindow.init(), FreefallAccount.init(), FreefallDevice.init(), FreefallGrant.init()]);
}, 120_000);
afterAll(async () => {
  await disconnectDatabaseForTests();
  await server.stop();
  vi.unstubAllEnvs();
});
beforeEach(() => signedIn(true));
afterEach(async () => {
  for (const { name } of await getDatabase().listCollections().toArray()) await getDatabase().collection(name).deleteMany({});
});

describe("connecting Freefall", () => {
  it("connects the PC that shows the code and gives the free credits", async () => {
    const { code } = await newPc();
    const response = await connect(code.toLowerCase());
    expect([response.status, await response.json()]).toEqual([200, { name: "Asha's PC" }]);
    expect((await findFreefallDevice(hash("key of Asha's PC")))?.accountId).toBe(accountId);
    expect((await readFreefallBalance(accountId)).left).toBe(FREEFALL_DEFAULTS.trialCredits);
    expect((await connect(code)).status).toBe(404);
  });

  it("gives no free credits to an address that nobody has confirmed", async () => {
    signedIn(false);
    expect((await connect((await newPc()).code)).status).toBe(200);
    expect((await readFreefallBalance(accountId)).left).toBe(0);
  });

  it("needs a complete sign-in from Accounts itself, and a code", async () => {
    const { code } = await newPc();
    expect((await connect(code, "https://evil.example")).status).toBe(403);
    for (const wrong of [undefined, 5, { $ne: "" }, "x".repeat(41)]) expect((await connect(wrong)).status).toBe(400);
    signedIn(true, { twoFactorEnabled: true });
    expect((await connect(code)).status).toBe(403);
    mocks.session.mockResolvedValue(null);
    expect((await connect(code)).status).toBe(401);
    expect(await FreefallDevice.countDocuments()).toBe(0);
  });

  it("does not let anybody try out codes", async () => {
    for (let n = 0; n < 10; n += 1) expect((await connect(`WRONG${n}AA`)).status).toBe(404);
    expect((await connect("WRONGAAA")).status).toBe(429);
  });
});
