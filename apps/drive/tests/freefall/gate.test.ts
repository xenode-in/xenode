import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FreefallAccount, FreefallGrant, FreefallLog, approveFreefallLink, createFreefallLink, grantFreefallCredits,
  readFreefallAccess, readFreefallBalance, readFreefallUsage, spendFreefallCredits, writeFreefallSettings,
} from "@xenode/database";
import { POST as ask } from "@/app/api/freefall/gate/inference/v1/chat/completions/route";
import { DELETE as forget, POST as share } from "@/app/api/freefall/logs/route";
import { GET as readOne, PATCH as change } from "@/app/api/admin/freefall/accounts/[accountId]/route";
import { GET as readLogs } from "@/app/api/admin/freefall/accounts/[accountId]/logs/route";
import { PATCH as changeRules } from "@/app/api/admin/freefall/settings/route";
import { listFreefallAccounts, readFreefallNumbers } from "@/lib/freefall/admin";

const DAY = 86_400_000;
const MODEL = "accounts/fireworks/models/deepseek-v4p1-flash-1214";
const razorpay = vi.hoisted(() => ({ subscriptions: { cancel: vi.fn() } }));
const admin = vi.hoisted(() => ({ session: null as null | { id: string; username: string; role: string } }));
vi.mock("@/lib/razorpay", () => ({ getRazorpayClient: () => razorpay, default: razorpay }));
vi.mock("@/lib/admin/session", () => ({ getAdminSession: async () => admin.session }));

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
let count = 0;

async function customer(credits = 100) {
  const accountId = new mongoose.Types.ObjectId().toHexString();
  const key = `ffk_${randomBytes(32).toString("base64url")}`;
  const { code } = await createFreefallLink({ keyHash: hash(key), pcHash: hash(`gate pc ${count += 1}`), name: "Asha's PC" });
  await approveFreefallLink({ code, accountId, trial: false });
  if (credits) await grantFreefallCredits({ accountId, source: "admin", ref: accountId, credits });
  return { accountId, key };
}

function request(body: unknown, key?: string, method = "POST") {
  return new Request("http://localhost/api/freefall/x", {
    method, headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

const question = (more: object = {}) => ({ model: MODEL, messages: [{ role: "user", content: "secret words" }], stream: true, ...more });
const usage = { prompt_tokens: 100_000, completion_tokens: 10_000, prompt_tokens_details: { cached_tokens: 50_000 } };
/** (50,000 × 0.15 + 50,000 × 0.003 + 10,000 × 0.6) / 1,000,000 dollars, 90 rupees each, 0.10 for a credit */
const COST = 12.285;
const said = [`data: {"choices":[{"delta":{"content":"done"}}]}\n\n`, `data: {"choices":[],"us`, `age":${JSON.stringify(usage)}}\n\ndata: [DONE]\n\n`];
const upstream = vi.fn<typeof fetch>();

const streamed = (parts: string[], status = 200, headers: Record<string, string> = {}) => new Response(new ReadableStream({
  start(controller) {
    for (const part of parts) controller.enqueue(new TextEncoder().encode(part));
    controller.close();
  },
}), { status, headers: { "content-type": "text/event-stream", ...headers } });

beforeEach(() => {
  vi.stubEnv("FIREWORKS_API_KEY", "fw_our_own_key");
  vi.stubGlobal("fetch", upstream);
  upstream.mockImplementation(async () => streamed(said));
  admin.session = { id: "a".repeat(24), username: "owner", role: "super_admin" };
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });

describe("the gateway to the AI", () => {
  it("passes on the answer as it is, with our key, and takes what it cost", async () => {
    const { accountId, key } = await customer();
    const response = await ask(request(question({ tools: [{ evil: true }], user: accountId }), key));
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "text/event-stream"]);
    expect(await response.text()).toBe(said.join(""));
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe("https://api.fireworks.ai/inference/v1/chat/completions");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer fw_our_own_key");
    expect(JSON.parse(String(init?.body))).toEqual({ ...question(), max_tokens: 4000 });
    expect((await readFreefallBalance(accountId)).left).toBeCloseTo(100 - COST, 2);
    expect((await readFreefallUsage(accountId)).today).toMatchObject({ aiRequests: 1 });
  });

  it("still counts when the PC hangs up before the end", async () => {
    const { accountId, key } = await customer();
    const response = await ask(request(question(), key));
    const reader = response.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect((await readFreefallBalance(accountId)).left).toBeCloseTo(100 - COST, 2);
  });

  it("guesses when the service does not say what it used", async () => {
    const { accountId, key } = await customer();
    upstream.mockImplementation(async () => streamed([`data: {"choices":[]}\n\n`.repeat(10_000)]));
    await (await ask(request(question(), key))).text();
    expect((await readFreefallBalance(accountId)).left).toBeCloseTo(100 - 5.4, 1);
  });

  it("lets nobody in without a key, credits or a proper question", async () => {
    const { key } = await customer(0);
    const poor = await customer(0);
    await FreefallAccount.updateOne({ accountId: poor.accountId }, { debt: 50 });
    const status = async (body: unknown, mine?: string) => {
      const response = await ask(request(body, mine));
      return [response.status, (await response.json()).error.code];
    };
    expect(await status(question())).toEqual([401, "not_connected"]);
    expect(await status(question(), `ffk_${"x".repeat(43)}`)).toEqual([401, "not_connected"]);
    expect(await status(question(), poor.key)).toEqual([402, "credits"]);
    for (const wrong of [question({ model: "accounts/fireworks/models/expensive" }), question({ model: "constructor" }), question({ messages: [] }), question({ max_tokens: 99_999 }), question({ messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "http://10.0.0.1/" } }] }] }), "{"]) {
      expect(await status(wrong, key)).toEqual([400, "request"]);
    }
    expect(await status(question({ messages: [{ role: "user", content: "x".repeat(9 * 1024 * 1024) }] }), key)).toEqual([413, "request"]);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("never shows what is wrong with our own account there", async () => {
    const { accountId, key } = await customer();
    const noted = vi.spyOn(console, "error").mockImplementation(() => {});
    upstream.mockImplementation(async () => streamed(["our account 1234 is out of money"], 402));
    const response = await ask(request(question(), key));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("1234");
    expect(JSON.stringify(noted.mock.calls)).not.toMatch(/secret words|1234|fw_our/u);
    upstream.mockImplementation(async () => streamed(["busy"], 429, { "retry-after": "7" }));
    const busy = await ask(request(question(), key));
    expect([busy.status, busy.headers.get("retry-after")]).toEqual([429, "7"]);
    expect((await readFreefallBalance(accountId)).left).toBe(100);
  });

  it("takes four questions at once, and so many in a minute as the settings say", async () => {
    const { key } = await customer();
    const open = await Promise.all(Array.from({ length: 4 }, () => ask(request(question(), key))));
    expect((await ask(request(question(), key))).status).toBe(429);
    await Promise.all(open.map((one) => one.text()));
    await writeFreefallSettings({ perMinute: 1 });
    const other = await customer();
    await (await ask(request(question(), other.key))).text();
    // A new minute may begin between two questions
    const codes = [];
    for (let n = 0; n < 2; n += 1) {
      const response = await ask(request(question(), other.key));
      codes.push(response.status);
      await response.text();
    }
    expect(codes).toContain(429);
  });
});

describe("limits", () => {
  it("ends with the credits and never with the day, and an admin can fill them up again", async () => {
    const { accountId, key } = await customer();
    const patch = (body: unknown) => change(request(body, undefined, "PATCH"), { params: Promise.resolve({ accountId }) });
    await spendFreefallCredits({ accountId, ref: `day${accountId}`, credits: 99 });
    expect((await readFreefallAccess(accountId)).room).toBe(51);
    await (await ask(request(question(), key))).text();
    await FreefallGrant.create({ accountId, source: "trial", ref: `old${accountId}`, credits: 250, left: 0, expiresAt: new Date(Date.now() - DAY) });
    await spendFreefallCredits({ accountId, ref: `over${accountId}`, credits: 500 });
    const empty = await ask(request(question(), key));
    expect([empty.status, (await empty.json()).error.code]).toEqual([402, "credits"]);
    expect(await (await patch({ action: "refill" })).json()).toMatchObject({ left: 100, debt: 0, refusal: "" });
    expect((await readFreefallUsage(accountId)).today.credits).toBeGreaterThan(590);
    expect((await patch({ action: "daily_limit", credits: 5 })).status).toBe(400);
  });

  it("takes a conversation of many short steps, and writes down why it refuses one", async () => {
    const { key } = await customer();
    const steps = Array.from({ length: 901 }, (_, n) => ({ role: n % 2 ? "assistant" : "user", content: "click Save #5" }));
    expect((await ask(request(question({ messages: steps }), key))).status).toBe(200);
    const noted = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask(request(question({ messages: [{ role: "robot", content: "secret words" }] }), key))).status).toBe(400);
    expect(JSON.stringify(noted.mock.calls)).toMatch(/refused: messages\.role/u);
    expect(JSON.stringify(noted.mock.calls)).not.toContain("secret words");
  });

  it("pauses one account, or everybody", async () => {
    const { accountId, key } = await customer();
    const patch = (body: unknown) => change(request(body, undefined, "PATCH"), { params: Promise.resolve({ accountId }) });
    await patch({ action: "blocked", on: true });
    expect((await ask(request(question(), key))).status).toBe(403);
    await patch({ action: "blocked", on: false });
    expect((await changeRules(request({ paused: true }, undefined, "PATCH"))).status).toBe(200);
    expect((await ask(request(question(), key))).status).toBe(503);
  });

  it("allows an account only so many PCs", async () => {
    await writeFreefallSettings({ devices: 1 });
    const { accountId } = await customer();
    const link = await createFreefallLink({ keyHash: hash("second"), pcHash: hash("second pc"), name: "Second" });
    await expect(approveFreefallLink({ code: link.code, accountId, trial: false })).rejects.toMatchObject({ code: "too_many_pcs" });
  });
});

describe("the admin panel", () => {
  it("extends a trial from today, also one that is over, and gives one to somebody without", async () => {
    const { accountId } = await customer(0);
    const patch = async (body: unknown) => (await change(request(body, undefined, "PATCH"), { params: Promise.resolve({ accountId }) })).json();
    await FreefallGrant.create({ accountId, source: "trial", ref: `t${accountId}`, credits: 250, left: 40, expiresAt: new Date(Date.now() - DAY) });
    const after = await patch({ action: "trial", days: 7, credits: 60 });
    expect(after).toMatchObject({ left: 100, grants: [{ source: "trial", credits: 310, left: 100 }] });
    expect(Math.round((Date.parse(after.grants[0].expiresAt) - Date.now()) / DAY)).toBe(7);
    expect((await listFreefallAccounts())[0].trialUntil).toBe(after.grants[0].expiresAt);
    const other = await customer(0);
    await change(request({ action: "trial", days: 3 }, undefined, "PATCH"), { params: Promise.resolve({ accountId: other.accountId }) });
    expect((await readFreefallBalance(other.accountId)).left).toBe(250);
    expect(await readFreefallNumbers()).toMatchObject({ accounts: 2, trials: 2, paying: 0 });
  });

  it("disconnects a PC and cancels a plan, and writes down who did it", async () => {
    const { accountId, key } = await customer();
    await FreefallAccount.updateOne({ accountId }, { status: "active", planSlug: "starter", subscriptionId: "sub_1" });
    const params = { params: Promise.resolve({ accountId }) };
    await change(request({ action: "cancel_plan" }, undefined, "PATCH"), params);
    expect(razorpay.subscriptions.cancel).toHaveBeenCalledWith("sub_1", true);
    const { devices } = await (await readOne(request(undefined, undefined, "GET"), params)).json();
    const { events, ...rest } = await (await change(request({ action: "disconnect", device: devices[0].id }, undefined, "PATCH"), params)).json();
    expect(rest).toMatchObject({ devices: [], cancelAtEnd: true });
    expect(events.map((one: { payload: { action?: string } }) => one.payload.action).filter(Boolean)).toEqual(expect.arrayContaining(["disconnect"]));
    expect((await ask(request(question(), key))).status).toBe(401);
  });

  it("is for super admins only", async () => {
    const { accountId } = await customer();
    const params = { params: Promise.resolve({ accountId }) };
    for (const session of [null, { id: "b".repeat(24), username: "helper", role: "admin" }]) {
      admin.session = session;
      expect((await readOne(request(undefined, undefined, "GET"), params)).status).toBe(401);
      expect((await readLogs(request(undefined, undefined, "GET"), params)).status).toBe(401);
      expect((await change(request({ action: "credits", credits: 5 }, undefined, "PATCH"), params)).status).toBe(401);
      expect((await changeRules(request({ trialCredits: 1 }, undefined, "PATCH"))).status).toBe(401);
    }
  });
});

describe("the shared log", () => {
  it("is kept only with a yes, read by an admin, and deleted when the user takes the yes back", async () => {
    const { accountId, key } = await customer();
    const lines = [{ at: new Date().toISOString(), kind: "HEARD", text: "open Notepad" }];
    expect((await share(request({ lines }, key))).status).toBe(400);
    expect((await share(request({ agreed: true, lines }))).status).toBe(401);
    expect(await (await share(request({ agreed: true, version: "0.1.0", lines }, key))).json()).toEqual({ kept: 1 });
    const params = { params: Promise.resolve({ accountId }) };
    expect((await (await readLogs(request(undefined, undefined, "GET"), params)).json()).lines).toMatchObject([{ kind: "HEARD", text: "open Notepad", device: "Asha's PC" }]);
    const seen = await (await readOne(request(undefined, undefined, "GET"), params)).json();
    expect(seen.logsSince).toBeTruthy();
    expect(seen.events[0].type).toBe("admin.freefall.logs.read");
    expect((await FreefallLog.findOne({ accountId }).lean())!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    expect(await (await forget(request(undefined, key, "DELETE"))).json()).toEqual({ deleted: 1 });
    expect((await FreefallAccount.findOne({ accountId }).lean())?.logsSince).toBeNull();
  });
});
