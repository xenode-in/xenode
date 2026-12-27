import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import { FreefallAccount, FreefallGrant, FreefallPromoCode, FreefallUsage, freefallDay, grantFreefallCredits } from "@xenode/database";
import { getAdminSession } from "@/lib/admin/session";
import { BillingError } from "@/lib/billing/http";
import { emitBillingEvent } from "@/lib/billing/events";
import dbConnect from "@/lib/mongodb";
import { User } from "@/models/User";
import { freefallPlan } from "./catalog";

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
  const [users, left, used] = await Promise.all([
    User.find({ _id: { $in: ids } }).select("name email").lean<{ _id: unknown; name?: string; email?: string }[]>(),
    FreefallGrant.aggregate<{ _id: string; left: number }>([
      { $match: { accountId: { $in: ids }, left: { $gt: 0 }, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] } },
      { $group: { _id: "$accountId", left: { $sum: "$left" } } },
    ]),
    FreefallUsage.aggregate<{ _id: string; credits: number }>([
      { $match: { accountId: { $in: ids }, day: { $gte: `${freefallDay(now).slice(0, 7)}-01` } } },
      { $group: { _id: "$accountId", credits: { $sum: "$credits" } } },
    ]),
  ]);
  const user = new Map(users.map((one) => [String(one._id), one]));
  const balance = new Map(left.map((one) => [one._id, one.left]));
  const usage = new Map(used.map((one) => [one._id, one.credits]));
  return accounts.map((one) => ({
    accountId: one.accountId, name: user.get(one.accountId)?.name ?? "", email: user.get(one.accountId)?.email ?? "",
    left: Math.round((balance.get(one.accountId) ?? 0) - one.debt), unlimited: one.unlimited, plan: freefallPlan(one.planSlug)?.name ?? null,
    status: one.status ?? null, usedThisMonth: Math.round(usage.get(one.accountId) ?? 0),
  }));
}

export const accountChange = z.union([
  z.object({ unlimited: z.boolean() }).strict(),
  z.object({ credits: z.number().int().min(1).max(100_000), days: z.number().int().min(0).max(3650).default(0), note: z.string().trim().max(200).default("") }).strict(),
]);

export async function changeFreefallAccount(accountId: string, change: z.infer<typeof accountChange>, admin: { id: string; username: string }) {
  if (!(await FreefallAccount.exists({ accountId }))) throw new BillingError(404, "Not found");
  if ("unlimited" in change) {
    await FreefallAccount.updateOne({ accountId }, { $set: { unlimited: change.unlimited } });
  } else {
    await grantFreefallCredits({
      accountId, source: "admin", ref: randomUUID(), credits: change.credits,
      expiresAt: change.days ? new Date(Date.now() + change.days * DAY) : null, note: change.note || `From ${admin.username}`,
    });
  }
  await emitBillingEvent({
    type: "admin.freefall.account.changed", userId: accountId, actorType: "admin", actorId: admin.id,
    subjectType: "freefall_account", subjectId: accountId, payload: { ...change },
  });
}
