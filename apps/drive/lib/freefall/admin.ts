import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import {
  FreefallAccount, FreefallDevice, FreefallGrant, FreefallPromoCode, FreefallUsage, extendFreefallTrial, forgiveFreefallDay, freefallDay,
  grantFreefallCredits, readFreefallAccess, readFreefallLogs,
} from "@xenode/database";
import { getAdminSession } from "@/lib/admin/session";
import { BillingError } from "@/lib/billing/http";
import { emitBillingEvent } from "@/lib/billing/events";
import dbConnect from "@/lib/mongodb";
import BillingEvent from "@/models/BillingEvent";
import { User } from "@/models/User";
import { cancelFreefallPlan } from "./billing";
import { FREEFALL_PLANS, freefallPlan } from "./catalog";

export type { FreefallRules } from "@xenode/database";

const DAY = 24 * 60 * 60 * 1000;

export async function requireFreefallAdmin() {
  const session = await getAdminSession();
  if (!session || session.role !== "super_admin") throw new BillingError(401, "Unauthorized", "unauthorized");
  await dbConnect();
  return session;
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u, "Expected a date");

export const newCode = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,24}$/u, "Use 4 to 24 letters and digits"),
  credits: z.number().int().min(1).max(100_000),
  validFrom: day,
  /** The last day on which it can be redeemed. */
  validTo: day,
  maxUses: z.number().int().min(0).max(1_000_000).default(0),
  creditDays: z.number().int().min(0).max(3650).default(0),
  note: z.string().trim().max(200).default(""),
}).strict().refine((one) => one.validTo >= one.validFrom, { path: ["validTo"], message: "Must not be before the first day" });

export interface PromoCodeRow {
  id: string;
  code: string;
  credits: number;
  validFrom: string;
  validTo: string;
  maxUses: number;
  usedCount: number;
  creditDays: number;
  isActive: boolean;
  note: string;
  createdBy: string;
}

type PromoCodeDocument = Awaited<ReturnType<typeof findCodes>>[number];

function findCodes() {
  return FreefallPromoCode.find().sort({ createdAt: -1 }).limit(500).lean();
}

function codeRow(one: PromoCodeDocument): PromoCodeRow {
  return {
    id: one._id.toString(), code: one.code, credits: one.credits, validFrom: one.validFrom.toISOString(),
    validTo: one.validTo.toISOString(), maxUses: one.maxUses, usedCount: one.usedCount, creditDays: one.creditDays,
    isActive: one.isActive, note: one.note, createdBy: one.createdBy,
  };
}

export async function listPromoCodes() {
  await dbConnect();
  return (await findCodes()).map(codeRow);
}

/** Dates are days in India, where the promotions run: the last day counts until midnight there. */
export async function createPromoCode(input: z.infer<typeof newCode>, admin: { id: string; username: string }) {
  const { validFrom, validTo, ...rest } = input;
  await FreefallPromoCode.init(); // two codes of the same name can never be made at once
  try {
    const made = await FreefallPromoCode.create({
      ...rest,
      validFrom: new Date(`${validFrom}T00:00:00+05:30`),
      validTo: new Date(new Date(`${validTo}T00:00:00+05:30`).getTime() + DAY),
      createdBy: admin.username,
    });
    await emitBillingEvent({
      type: "admin.freefall.promo.created", actorType: "admin", actorId: admin.id, subjectType: "promo",
      subjectId: made._id.toString(), payload: { code: made.code, credits: made.credits, maxUses: made.maxUses },
    });
    return codeRow(made.toObject());
  } catch (error) {
    if ((error as { code?: number })?.code === 11000) throw new BillingError(409, "This code exists already", "code_exists");
    throw error;
  }
}

export async function setPromoCodeActive(id: string, isActive: boolean) {
  if (!mongoose.isValidObjectId(id)) throw new BillingError(404, "Not found");
  const one = await FreefallPromoCode.findByIdAndUpdate(id, { $set: { isActive } }, { returnDocument: "after" }).lean();
  if (!one) throw new BillingError(404, "Not found");
  return codeRow(one);
}

/** Only a code that nobody has used can go: the others belong to the history of credits. */
export async function deletePromoCode(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new BillingError(404, "Not found");
  const { deletedCount } = await FreefallPromoCode.deleteOne({ _id: id, usedCount: 0 });
  if (!deletedCount) throw new BillingError(409, "This code has been used. Pause it instead.", "code_used");
}

export interface FreefallAccountRow {
  accountId: string;
  name: string;
  email: string;
  left: number;
  unlimited: boolean;
  plan: string | null;
  status: string | null;
  usedThisMonth: number;
  blocked: boolean;
  /** Until when the free start runs. null: there is none that still runs. */
  trialUntil: string | null;
}

export async function listFreefallAccounts(search = ""): Promise<FreefallAccountRow[]> {
  await dbConnect();
  const text = search.trim().replace(/[.*+?^${}()|[\]\\]/gu, "\\$&").slice(0, 100);
  const wanted = text
    ? (await User.find({ $or: [{ email: new RegExp(text, "iu") }, { name: new RegExp(text, "iu") }] }).select("_id").limit(200).lean()).map((one) => String(one._id))
    : null;
  const accounts = await FreefallAccount.find(wanted ? { accountId: { $in: wanted } } : {}).sort({ createdAt: -1 }).limit(100).lean();
  const ids = accounts.map((one) => one.accountId);
  const now = new Date();
  const [users, left, used, trials] = await Promise.all([
    User.find({ _id: { $in: ids } }).select("name email").lean<{ _id: unknown; name?: string; email?: string }[]>(),
    FreefallGrant.aggregate<{ _id: string; left: number }>([
      { $match: { accountId: { $in: ids }, left: { $gt: 0 }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] } },
      { $group: { _id: "$accountId", left: { $sum: "$left" } } },
    ]),
    FreefallUsage.aggregate<{ _id: string; credits: number }>([
      { $match: { accountId: { $in: ids }, day: { $gte: `${freefallDay(now).slice(0, 7)}-01` } } },
      { $group: { _id: "$accountId", credits: { $sum: "$credits" } } },
    ]),
    FreefallGrant.find({ accountId: { $in: ids }, source: "trial", left: { $gt: 0 }, expiresAt: { $gt: now } }).select("accountId expiresAt").lean(),
  ]);
  const trial = new Map(trials.map((one) => [one.accountId, one.expiresAt?.toISOString() ?? null]));
  const user = new Map(users.map((one) => [String(one._id), one]));
  const balance = new Map(left.map((one) => [one._id, one.left]));
  const usage = new Map(used.map((one) => [one._id, one.credits]));
  return accounts.map((one) => ({
    accountId: one.accountId, name: user.get(one.accountId)?.name ?? "", email: user.get(one.accountId)?.email ?? "",
    left: Math.round((balance.get(one.accountId) ?? 0) - one.debt), unlimited: one.unlimited, plan: freefallPlan(one.planSlug)?.name ?? null,
    status: one.status ?? null, usedThisMonth: Math.round(usage.get(one.accountId) ?? 0),
    blocked: one.blocked === true, trialUntil: trial.get(one.accountId) ?? null,
  }));
}

const note = z.string().trim().max(200).default("");

export const accountChange = z.discriminatedUnion("action", [
  z.object({ action: z.literal("credits"), credits: z.number().int().min(1).max(100_000), days: z.number().int().min(0).max(3650).default(0), note }).strict(),
  z.object({ action: z.literal("trial"), days: z.number().int().min(1).max(365), credits: z.number().int().min(0).max(100_000).default(0) }).strict(),
  z.object({ action: z.literal("reset_day") }).strict(),
  z.object({ action: z.literal("clear_debt") }).strict(),
  /** null: what the settings say. 0: no limit. */
  z.object({ action: z.literal("daily_limit"), credits: z.number().int().min(0).max(1_000_000).nullable() }).strict(),
  z.object({ action: z.literal("unlimited"), on: z.boolean() }).strict(),
  z.object({ action: z.literal("blocked"), on: z.boolean() }).strict(),
  z.object({ action: z.literal("disconnect"), device: z.string().regex(/^[a-f0-9]{24}$/u) }).strict(),
  z.object({ action: z.literal("cancel_plan") }).strict(),
]);

export async function changeFreefallAccount(accountId: string, change: z.infer<typeof accountChange>, admin: { id: string; username: string }) {
  if (!(await FreefallAccount.exists({ accountId }))) throw new BillingError(404, "Not found");
  const set = (fields: Record<string, unknown>) => FreefallAccount.updateOne({ accountId }, { $set: fields });
  switch (change.action) {
    case "credits":
      await grantFreefallCredits({
        accountId, source: "admin", ref: randomUUID(), credits: change.credits,
        expiresAt: change.days ? new Date(Date.now() + change.days * DAY) : null, note: change.note || `From ${admin.username}`,
      });
      break;
    case "trial":
      await extendFreefallTrial({ accountId, days: change.days, credits: change.credits, ref: randomUUID(), note: `Trial from ${admin.username}` });
      break;
    case "reset_day": await forgiveFreefallDay(accountId); break;
    case "clear_debt": await set({ debt: 0 }); break;
    case "daily_limit": await set({ dailyLimit: change.credits }); break;
    case "unlimited": await set({ unlimited: change.on }); break;
    case "blocked": await set({ blocked: change.on }); break;
    case "disconnect": {
      const { deletedCount } = await FreefallDevice.deleteOne({ _id: change.device, accountId });
      if (!deletedCount) throw new BillingError(404, "This PC is not connected any more");
      break;
    }
    case "cancel_plan": await cancelFreefallPlan(accountId, { actorType: "admin", actorId: admin.id }); break;
  }
  await emitBillingEvent({
    type: "admin.freefall.account.changed", userId: accountId, actorType: "admin", actorId: admin.id,
    subjectType: "freefall_account", subjectId: accountId, payload: { ...change, by: admin.username },
  });
}

/** Everything about one customer. */
export async function readFreefallCustomer(accountId: string) {
  await dbConnect();
  const account = await FreefallAccount.findOne({ accountId }).lean();
  if (!account) throw new BillingError(404, "Not found");
  const [access, user, grants, devices, usage, events] = await Promise.all([
    readFreefallAccess(accountId),
    User.findById(accountId).select("name email").lean<{ name?: string; email?: string } | null>(),
    FreefallGrant.find({ accountId }).sort({ createdAt: -1 }).limit(50).lean(),
    FreefallDevice.find({ accountId }).sort({ lastSeenAt: -1 }).lean(),
    readDays(30, accountId),
    BillingEvent.find({ userId: accountId, type: /^(?:admin\.)?freefall\./u }).sort({ createdAt: -1 }).limit(30).lean<{ _id: unknown; type: string; createdAt: Date; payload?: Record<string, unknown> }[]>(),
  ]);
  return {
    accountId, name: user?.name ?? "", email: user?.email ?? "",
    left: access.left, debt: account.debt, unlimited: account.unlimited, blocked: account.blocked === true, refusal: access.refusal,
    dailyLimit: access.dailyLimit, ownDailyLimit: account.dailyLimit ?? null, usedToday: access.usedToday,
    plan: freefallPlan(account.planSlug)?.name ?? null, status: account.status ?? null, subscriptionId: account.subscriptionId ?? null,
    currentEnd: account.currentEnd?.toISOString() ?? null, cancelAtEnd: account.cancelAtEnd,
    since: account.createdAt.toISOString(), logsSince: account.logsSince?.toISOString() ?? null,
    grants: grants.map((one) => ({
      id: one._id.toString(), source: one.source, credits: one.credits, left: one.left, note: one.note,
      createdAt: one.createdAt.toISOString(), expiresAt: one.expiresAt?.toISOString() ?? null,
    })),
    devices: devices.map((one) => ({ id: one._id.toString(), name: one.name, lastSeenAt: one.lastSeenAt.toISOString() })),
    usage,
    events: events.map((one) => ({ id: String(one._id), type: one.type, at: one.createdAt.toISOString(), payload: one.payload ?? {} })),
  };
}

export type FreefallCustomer = Awaited<ReturnType<typeof readFreefallCustomer>>;

/** The shared log of a customer. That somebody has read it is noted, because it is about what they said. */
export async function readCustomerLogs(accountId: string, admin: { id: string; username: string }, before?: Date) {
  await dbConnect();
  const lines = await readFreefallLogs(accountId, before);
  await emitBillingEvent({
    type: "admin.freefall.logs.read", userId: accountId, actorType: "admin", actorId: admin.id,
    subjectType: "freefall_account", subjectId: accountId, payload: { by: admin.username, lines: lines.length },
  });
  return lines.map((one) => ({ id: one._id.toString(), at: one.at.toISOString(), kind: one.kind, text: one.text, device: one.device, version: one.version }));
}

export type FreefallLogRow = Awaited<ReturnType<typeof readCustomerLogs>>[number];

/** Each of the last days, also those on which nothing was used. */
async function readDays(many: number, accountId?: string) {
  const days = Array.from({ length: many }, (_, n) => freefallDay(new Date(Date.now() - (many - 1 - n) * DAY)));
  const found = await FreefallUsage.aggregate<{ _id: string; credits: number; speech: number; requests: number; people: number }>([
    { $match: { ...(accountId ? { accountId } : {}), day: { $gte: days[0] } } },
    { $group: { _id: "$day", credits: { $sum: "$credits" }, speech: { $sum: "$speechSeconds" }, requests: { $sum: "$aiRequests" }, people: { $sum: 1 } } },
  ]);
  const by = new Map(found.map((one) => [one._id, one]));
  return days.map((day) => {
    const one = by.get(day);
    return {
      day, credits: Math.round(one?.credits ?? 0), speechMinutes: Math.round((one?.speech ?? 0) / 60),
      aiRequests: one?.requests ?? 0, people: one?.people ?? 0,
    };
  });
}

/** The numbers at the top of the page. Money is what the running plans bring in each month, before fees and taxes. */
export async function readFreefallNumbers() {
  await dbConnect();
  const now = new Date();
  const [accounts, running, trials, days] = await Promise.all([
    FreefallAccount.countDocuments({}),
    FreefallAccount.aggregate<{ _id: string; count: number }>([
      { $match: { status: "active", cancelAtEnd: false } }, { $group: { _id: "$planSlug", count: { $sum: 1 } } },
    ]),
    FreefallGrant.countDocuments({ source: "trial", left: { $gt: 0 }, expiresAt: { $gt: now } }),
    readDays(30),
  ]);
  const count = new Map(running.map((one) => [one._id, one.count]));
  const plans = FREEFALL_PLANS.map(({ slug, name, pricePaise }) => ({ slug, name, count: count.get(slug) ?? 0, pricePaise }));
  return {
    accounts, trials, plans, days,
    paying: plans.reduce((sum, one) => sum + one.count, 0),
    monthlyPaise: plans.reduce((sum, one) => sum + one.count * one.pricePaise, 0),
  };
}

export type FreefallNumbers = Awaited<ReturnType<typeof readFreefallNumbers>>;

export const rulesChange = z.object({
  trialCredits: z.number().int().min(0).max(100_000),
  trialDays: z.number().int().min(1).max(365),
  freeDaily: z.number().int().min(0).max(1_000_000),
  paidDaily: z.number().int().min(0).max(1_000_000),
  perMinute: z.number().int().min(1).max(600),
  devices: z.number().int().min(1).max(100),
  paused: z.boolean(),
}).partial().strict();
