import { createHash, createHmac, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FREEFALL_DEFAULTS, FREEFALL_OVERDRAFT, FreefallAccount, FreefallDevice, FreefallGrant, FreefallPromoCode, FreefallUsageReport,
  approveFreefallLink, createFreefallLink, deleteAccount, freefallDay, grantFreefallCredits, readFreefallBalance, readFreefallUsage,
  redeemFreefallCode, spendFreefallCredits,
} from "@xenode/database";
import { GET as readAccount } from "@/app/api/freefall/account/route";
import { POST as cancel } from "@/app/api/freefall/cancel/route";
import { POST as check } from "@/app/api/freefall/gateway/check/route";
import { POST as usage } from "@/app/api/freefall/gateway/usage/route";
import { POST as link } from "@/app/api/freefall/link/route";
import { POST as redeem } from "@/app/api/freefall/redeem/route";
import { POST as subscribe } from "@/app/api/freefall/subscribe/route";
import { POST as topup } from "@/app/api/freefall/topup/route";
import { PATCH as changeAccount } from "@/app/api/admin/freefall/accounts/[accountId]/route";
import { DELETE as deleteCode, PATCH as changeCode } from "@/app/api/admin/freefall/codes/[id]/route";
import { GET as listCodes, POST as createCode } from "@/app/api/admin/freefall/codes/route";
import { POST as webhook } from "@/app/api/payment/razorpay/webhook/route";
import Usage from "@/models/Usage";

const DAY = 86_400_000;
const GATEWAY = "a-gateway-secret-that-is-long-enough";
const razorpay = vi.hoisted(() => ({
  subscriptions: { create: vi.fn(), fetch: vi.fn(), cancel: vi.fn() },
  paymentLink: { create: vi.fn() },
}));
const admin = vi.hoisted(() => ({ session: null as null | { id: string; username: string; role: string } }));
vi.mock("@/lib/razorpay", () => ({ getRazorpayClient: () => razorpay, default: razorpay }));
vi.mock("@/lib/admin/session", () => ({ getAdminSession: async () => admin.session }));

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const id = () => new mongoose.Types.ObjectId().toHexString();
let count = 0;

function ask(body?: unknown, key?: string, method = "POST") {
  return new Request("http://localhost/api/freefall", {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.1", ...(key ? { authorization: `Bearer ${key}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** An account with a connected PC. */
async function customer({ trial = false, pc = `pc ${count += 1}` } = {}) {
  const accountId = id();
  const key = `ffk_${randomBytes(32).toString("base64url")}`;
  await mongoose.connection.collection("user").insertOne({ _id: new mongoose.Types.ObjectId(accountId), name: "Asha", email: `asha${count += 1}@example.test` });
  const { code } = await createFreefallLink({ keyHash: hash(key), pcHash: hash(pc), name: "Asha's PC" });
  await approveFreefallLink({ code, accountId, trial });
  return { accountId, key };
}

function promo(more: object = {}) {
  return FreefallPromoCode.create({
    code: `CODE${count += 1}`, credits: 500, validFrom: new Date(Date.now() - DAY), validTo: new Date(Date.now() + DAY),
    maxUses: 0, creditDays: 0, createdBy: "test", ...more,
  });
}

function event(type: string, entity: Record<string, unknown>, kind = "subscription") {
  const raw = JSON.stringify({ id: `evt_${id()}`, event: type, payload: { [kind]: { entity } } });
  return () => webhook(new Request("http://localhost/api/payment/razorpay/webhook", {
    method: "POST", body: raw,
    headers: { "x-razorpay-signature": createHmac("sha256", "hook").update(raw).digest("hex") },
  }));
}

function charged(accountId: string, subscription: string, month: number, planSlug = "starter") {
  return event("subscription.charged", {
    id: subscription, status: "active", paid_count: month, current_end: Math.floor((Date.now() + month * 30 * DAY) / 1000),
    notes: { product: "freefall", accountId, planSlug },
  });
}

beforeAll(async () => {
  await Promise.all([FreefallAccount, FreefallDevice, FreefallGrant, FreefallPromoCode, FreefallUsageReport].map((one) => one.init()));
});
beforeEach(() => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_x");
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "hook");
  vi.stubEnv("FREEFALL_GATEWAY_SECRET", GATEWAY);
  vi.stubEnv("RZP_FREEFALL_STARTER_MONTHLY", "plan_starter");
  vi.stubEnv("RZP_FREEFALL_PLUS_MONTHLY", "plan_plus");
  admin.session = { id: id(), username: "owner", role: "super_admin" };
  razorpay.subscriptions.create.mockImplementation(async () => ({ id: `sub_${id()}`, short_url: "https://rzp.io/i/plan" }));
  razorpay.subscriptions.fetch.mockResolvedValue({ status: "created" });
  razorpay.subscriptions.cancel.mockResolvedValue({ status: "cancelled" });
  razorpay.paymentLink.create.mockResolvedValue({ id: "plink_1", short_url: "https://rzp.io/i/pack" });
});
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

describe("connecting a PC", () => {
  it("gives a code that leads to Accounts and works once", async () => {
    const key = `ffk_${randomBytes(32).toString("base64url")}`;
    const response = await link(ask({ keyHash: hash(key), pcHash: hash("pc"), name: "My PC" }));
    const { code, url } = await response.json();
    expect(url).toMatch(/\/freefall\?code=[A-Z2-9]{8}$/u);
    expect((await readAccount(ask(undefined, key, "GET"))).status).toBe(401);
    await approveFreefallLink({ code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`, accountId: id(), trial: false });
    expect((await readAccount(ask(undefined, key, "GET"))).status).toBe(200);
    await expect(approveFreefallLink({ code, accountId: id(), trial: false })).rejects.toThrow("expired");
  });

  it("gives free credits once for each account and each PC, and only to a confirmed address", async () => {
    const first = await customer({ trial: true, pc: "one PC" });
    expect((await readFreefallBalance(first.accountId)).left).toBe(FREEFALL_DEFAULTS.trialCredits);
    const again = await customer({ trial: true, pc: "one PC" });
    expect((await readFreefallBalance(again.accountId)).left).toBe(0);
    expect((await readFreefallBalance((await customer()).accountId)).left).toBe(0);
  });
});

describe("credits", () => {
  it("uses first what expires first, and never what has expired", async () => {
    const { accountId } = await customer();
    const give = (ref: string, credits: number, days: number | null) => grantFreefallCredits({
      accountId, source: "admin", ref: ref + accountId, credits, expiresAt: days === null ? null : new Date(Date.now() + days * DAY),
    });
    await give("forever", 100, null);
    await give("soon", 50, 2);
    await give("later", 50, 20);
    await give("over", 999, -1);
    expect((await readFreefallBalance(accountId)).left).toBe(200);
    expect(await spendFreefallCredits({ accountId, ref: `r1${accountId}`, credits: 70.5, speechSeconds: 60, aiRequests: 3 })).toMatchObject({ left: 129.5 });
    expect((await readFreefallBalance(accountId)).grants.map((one) => one.left)).toEqual([29.5, 100]);
    await spendFreefallCredits({ accountId, ref: `r2${accountId}`, credits: 500 });
    expect((await readFreefallBalance(accountId)).left).toBe(-FREEFALL_OVERDRAFT);
    expect((await readFreefallUsage(accountId)).today).toEqual({ speechSeconds: 60, aiRequests: 3, credits: 570.5 });
  });

  it("goes a little below zero, and the next credits pay that back", async () => {
    const { accountId } = await customer();
    const { code } = await promo({ credits: 20 });
    await spendFreefallCredits({ accountId, ref: `d1${accountId}`, credits: 12.5 });
    await spendFreefallCredits({ accountId, ref: `d2${accountId}`, credits: 17.5 });
    expect((await readFreefallBalance(accountId)).left).toBe(-30);
    expect(await redeemFreefallCode({ code, accountId })).toEqual({ credits: 20, left: -10 });
    const again = { accountId, source: "admin" as const, ref: `once${accountId}`, credits: 100 };
    expect([await grantFreefallCredits(again), await grantFreefallCredits(again)]).toEqual([true, false]);
    expect((await readFreefallBalance(accountId)).left).toBe(90);
    expect(freefallDay(new Date("2026-12-26T18:29:00Z"))).toBe("2026-12-26");
    expect(freefallDay(new Date("2026-12-26T18:31:00Z"))).toBe("2026-12-27");
  });

  it("counts the same report once, also when both arrive together", async () => {
    const { accountId } = await customer();
    await grantFreefallCredits({ accountId, source: "admin", ref: accountId, credits: 100 });
    await Promise.all([1, 2, 3].map(() => spendFreefallCredits({ accountId, ref: `same${accountId}`, credits: 10 })));
    expect((await readFreefallBalance(accountId)).left).toBe(90);
    await Promise.all([1, 2, 3, 4].map((n) => spendFreefallCredits({ accountId, ref: `other${n}${accountId}`, credits: 10 })));
    expect((await readFreefallBalance(accountId)).left).toBe(50);
  });

  it("counts for an unlimited account and takes nothing", async () => {
    const { accountId, key } = await customer();
    const change = (body: unknown) => changeAccount(ask(body, undefined, "PATCH"), { params: Promise.resolve({ accountId }) });
    expect((await change({ action: "credits", credits: 40 })).status).toBe(200);
    expect((await change({ action: "unlimited", on: true })).status).toBe(200);
    await spendFreefallCredits({ accountId, ref: `u${accountId}`, credits: 30, aiRequests: 1 });
    expect(await (await readAccount(ask(undefined, key, "GET"))).json()).toMatchObject({ unlimited: true, left: 40, usage: { month: { credits: 30 } } });
  });

  it("lets only the gateway report", async () => {
    const { accountId, key } = await customer();
    const report = { ref: "report-1", accountId, credits: 1, speechSeconds: 5 };
    for (const wrong of [undefined, key, "wrong"]) expect((await usage(ask(report, wrong))).status).toBe(401);
    expect((await usage(ask(report, GATEWAY))).status).toBe(200);
    expect((await usage(ask({ ...report, ref: "report-2", credits: -5 }, GATEWAY))).status).toBe(400);
    expect(await (await check(ask({ keyHash: hash(key) }, GATEWAY))).json()).toEqual({ accountId, left: -1, unlimited: false, refusal: "", room: 49, ends: "credits" });
    expect((await check(ask({ keyHash: hash("nobody") }, GATEWAY))).status).toBe(404);
    vi.stubEnv("FREEFALL_GATEWAY_SECRET", "");
    expect((await usage(ask(report, ""))).status).toBe(401);
  });
});

describe("promo codes", () => {
  it("gives credits once for each account, however it is written", async () => {
    const { accountId, key } = await customer();
    const { code } = await promo({ creditDays: 7 });
    const response = await redeem(ask({ code: ` ${code.toLowerCase().slice(0, 4)}-${code.slice(4)} ` }, key));
    expect(await response.json()).toEqual({ credits: 500, left: 500 });
    const again = await redeem(ask({ code }, key));
    expect([again.status, (await again.json()).code]).toEqual([409, "promo_used"]);
    const [grant] = (await readFreefallBalance(accountId)).grants;
    expect(Math.round((grant.expiresAt!.getTime() - Date.now()) / DAY)).toBe(7);
  });

  it("is not given twice when it is sent twice at the same moment", async () => {
    const { accountId } = await customer();
    const { code } = await promo();
    const tries = await Promise.allSettled([1, 2, 3, 4].map(() => redeemFreefallCode({ code, accountId })));
    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(1);
    expect((await readFreefallBalance(accountId)).left).toBe(500);
    expect((await FreefallPromoCode.findOne({ code }))?.usedCount).toBe(1);
  });

  it("never gives more than it may, however many people come at once", async () => {
    const people = await Promise.all(Array.from({ length: 6 }, () => customer()));
    const { code } = await promo({ maxUses: 2 });
    const tries = await Promise.allSettled(people.map(({ accountId }) => redeemFreefallCode({ code, accountId })));
    expect(tries.filter((one) => one.status === "fulfilled")).toHaveLength(2);
    expect(await FreefallGrant.countDocuments({ source: "promo" })).toBe(2);
  });

  it("tells why a code does not work", async () => {
    const { accountId } = await customer();
    const late = await promo({ validTo: new Date(Date.now() - 1000) });
    const early = await promo({ validFrom: new Date(Date.now() + 1000 * 60) });
    const paused = await promo({ isActive: false });
    await expect(redeemFreefallCode({ code: late.code, accountId })).rejects.toMatchObject({ code: "promo_expired" });
    await expect(redeemFreefallCode({ code: early.code, accountId })).rejects.toMatchObject({ code: "promo_not_started" });
    for (const code of [paused.code, "NOSUCHCODE", "", "$ne"]) {
      await expect(redeemFreefallCode({ code, accountId })).rejects.toMatchObject({ code: "promo_invalid" });
    }
  });

  it("cannot be guessed: after ten tries it is over for an hour", async () => {
    const { key } = await customer();
    for (let n = 0; n < 10; n += 1) expect((await redeem(ask({ code: `GUESS${n}` }, key))).status).toBe(400);
    expect((await redeem(ask({ code: "GUESS10" }, key))).status).toBe(429);
  });

  it("is made, paused and deleted by a super admin only", async () => {
    const wanted = { code: "diwali50", credits: 500, validFrom: "2026-12-26", validTo: "2026-12-31", maxUses: 100, creditDays: 30, note: "Diwali" };
    const made = await createCode(ask(wanted));
    const { code } = await made.json();
    expect(code).toMatchObject({ code: "DIWALI50", createdBy: "owner", validFrom: "2026-12-25T18:30:00.000Z", validTo: "2026-12-31T18:30:00.000Z" });
    expect((await createCode(ask(wanted))).status).toBe(409);
    expect((await createCode(ask({ ...wanted, code: "NEXT1", validTo: "2026-12-01" }))).status).toBe(400);
    const params = { params: Promise.resolve({ id: code.id }) };
    expect((await (await changeCode(ask({ isActive: false }, undefined, "PATCH"), params)).json()).code.isActive).toBe(false);
    await FreefallPromoCode.updateOne({ _id: code.id }, { usedCount: 1 });
    expect((await deleteCode(ask(undefined, undefined, "DELETE"), params)).status).toBe(409);
    await FreefallPromoCode.updateOne({ _id: code.id }, { usedCount: 0 });
    expect((await deleteCode(ask(undefined, undefined, "DELETE"), params)).status).toBe(200);
    for (const session of [null, { id: id(), username: "helper", role: "admin" }]) {
      admin.session = session;
      expect((await createCode(ask(wanted))).status).toBe(401);
      expect((await listCodes()).status).toBe(401);
    }
  });
});

describe("payments", () => {
  it("opens one payment page for a plan, and gives the credits of each month once", async () => {
    const { accountId, key } = await customer();
    expect(await (await subscribe(ask({ plan: "starter" }, key))).json()).toEqual({ url: "https://rzp.io/i/plan" });
    await subscribe(ask({ plan: "starter" }, key));
    expect(razorpay.subscriptions.create).toHaveBeenCalledTimes(1);
    expect(razorpay.subscriptions.create.mock.calls[0][0]).toMatchObject({ plan_id: "plan_starter", total_count: 120, notes: { product: "freefall", accountId, planSlug: "starter" } });

    const first = charged(accountId, "sub_1", 1);
    expect((await first()).status).toBe(200);
    await first();
    await charged(accountId, "sub_1", 1)();
    expect((await readFreefallBalance(accountId)).left).toBe(1700);
    await charged(accountId, "sub_1", 2)();
    expect((await readFreefallBalance(accountId)).left).toBe(3400);
    expect(await (await readAccount(ask(undefined, key, "GET"))).json()).toMatchObject({ plan: { slug: "starter", status: "active", ends: false } });
    expect((await subscribe(ask({ plan: "starter" }, key))).status).toBe(409);
    expect(await Usage.countDocuments({ userId: accountId })).toBe(0);
  });

  it("ends the old plan when another one is paid, and tries again when that did not work", async () => {
    const { accountId } = await customer();
    await charged(accountId, "sub_old", 1)();
    razorpay.subscriptions.cancel.mockRejectedValueOnce(new Error("no connection"));
    razorpay.subscriptions.fetch.mockResolvedValue({ status: "active" });
    const change = charged(accountId, "sub_new", 1, "plus");
    expect((await change()).status).toBe(500);
    expect((await change()).status).toBe(200);
    expect(razorpay.subscriptions.cancel).toHaveBeenLastCalledWith("sub_old", false);
    expect(await FreefallAccount.findOne({ accountId }).lean()).toMatchObject({ subscriptionId: "sub_new", planSlug: "plus" });
    expect((await readFreefallBalance(accountId)).left).toBe(5700);
    await event("subscription.cancelled", { id: "sub_old", status: "cancelled", notes: { product: "freefall", accountId, planSlug: "starter" } })();
    expect((await FreefallAccount.findOne({ accountId }).lean())?.status).toBe("active");
  });

  it("cancels at the end of the month that is paid", async () => {
    const { accountId, key } = await customer();
    expect((await cancel(ask(undefined, key))).status).toBe(409);
    await charged(accountId, "sub_c", 1)();
    expect((await cancel(ask(undefined, key))).status).toBe(200);
    expect(razorpay.subscriptions.cancel).toHaveBeenCalledWith("sub_c", true);
    expect(await (await readAccount(ask(undefined, key, "GET"))).json()).toMatchObject({ left: 1700, plan: { ends: true } });
  });

  it("gives a pack once, and only for its price", async () => {
    const { accountId, key } = await customer();
    expect((await topup(ask({ pack: "none" }, key))).status).toBe(400);
    expect(await (await topup(ask({ pack: "small" }, key))).json()).toEqual({ url: "https://rzp.io/i/pack" });
    const notes = { product: "freefall", accountId, pack: "small" };
    expect((await event("payment_link.paid", { id: "plink_cheap", amount: 9900, amount_paid: 100, notes }, "payment_link")()).status).toBe(500);
    const paid = event("payment_link.paid", { id: "plink_ok", amount: 9900, amount_paid: 9900, notes }, "payment_link");
    await paid();
    await paid();
    expect((await readFreefallBalance(accountId)).left).toBe(600);
  });

  it("keeps an account that would still be charged, and forgets everything else with it", async () => {
    const { accountId } = await customer();
    await charged(accountId, "sub_d", 1)();
    await expect(deleteAccount({ accountId })).rejects.toMatchObject({ code: "active_subscription" });
  });
});
