import {
  FreefallAccount,
  grantFreefallCredits,
  readFreefallAccess,
  readFreefallUsage,
} from "@xenode/database";
import { BillingError } from "@/lib/billing/http";
import { emitBillingEvent } from "@/lib/billing/events";
import { getRazorpayClient } from "@/lib/razorpay";
import dbConnect from "@/lib/mongodb";
import { User } from "@/models/User";
import { FREEFALL_PACKS, FREEFALL_PLANS, freefallPack, freefallPlan } from "./catalog";

/** Months a subscription may run. Razorpay wants a number; ten years is its longest. */
const TOTAL_COUNT = 120;
/** A renewal may arrive a little late. Nobody is cut off because of that. */
const GRACE_MS = 2 * 24 * 60 * 60 * 1000;
const RUNNING = ["authenticated", "active", "pending"];

function masked(email: string) {
  const [name = "", host = ""] = email.split("@");
  return host ? `${name.slice(0, 2)}…@${host}` : "";
}

/** Everything that Freefall shows about an account. */
export async function freefallOverview(accountId: string) {
  await dbConnect();
  const [access, usage, user] = await Promise.all([
    readFreefallAccess(accountId),
    readFreefallUsage(accountId),
    User.findById(accountId).select("name email").lean<{ name?: string; email?: string } | null>(),
  ]);
  const { balance } = access;
  const plan = freefallPlan(balance.account?.planSlug);
  return {
    name: user?.name ?? "",
    email: masked(user?.email ?? ""),
    unlimited: balance.unlimited,
    left: balance.left,
    grants: balance.grants.map((grant) => ({
      source: grant.source, credits: grant.credits, left: grant.left, expiresAt: grant.expiresAt ?? null,
    })),
    plan: plan && balance.account && {
      slug: plan.slug,
      name: plan.name,
      credits: plan.credits,
      status: balance.account.status ?? null,
      until: balance.account.currentEnd ?? null,
      ends: balance.account.cancelAtEnd,
    },
    usage,
    /** Credits for one day, 0 without a limit, and what counts toward it. */
    day: { limit: access.dailyLimit, used: access.usedToday },
    /** Why nothing works right now: "", "paused", "blocked", "credits" or "daily". */
    refusal: access.refusal,
    /** Where the app can go straight to, or null. It checks the certificate of this host there in any case. */
    near: process.env.FREEFALL_NEAR?.trim() || null,
    plans: FREEFALL_PLANS.filter((one) => process.env[one.env]).map(({ slug, name, pricePaise, credits }) => ({ slug, name, pricePaise, credits })),
    packs: process.env.RAZORPAY_KEY_ID ? FREEFALL_PACKS : [],
  };
}

/** Opens a page of Razorpay on which a monthly plan is paid. */
export async function startFreefallPlan(accountId: string, slug: string) {
  const plan = freefallPlan(slug);
  const planId = plan && process.env[plan.env];
  if (!plan || !planId) throw new BillingError(400, "This plan cannot be bought yet.", "plan_unavailable");
  await dbConnect();
  const account = await FreefallAccount.findOne({ accountId }).lean();
  if (account?.planSlug === slug && RUNNING.includes(account.status ?? "") && !account.cancelAtEnd) {
    throw new BillingError(409, `You already have the ${plan.name} plan.`, "plan_active");
  }
  const razorpay = getRazorpayClient();
  if (account?.pending?.planSlug === slug) {
    const before = await razorpay.subscriptions.fetch(account.pending.subscriptionId);
    if (before.status === "created") return { url: account.pending.url };
  }
  const made = await razorpay.subscriptions.create({
    plan_id: planId,
    total_count: TOTAL_COUNT,
    quantity: 1,
    customer_notify: true,
    notes: { product: "freefall", accountId, planSlug: slug },
  } as never);
  if (!made.short_url) throw new BillingError(502, "The payment page could not be opened. Please try again.", "gateway_error");
  await FreefallAccount.updateOne(
    { accountId },
    { $set: { pending: { subscriptionId: made.id, planSlug: slug, url: made.short_url } } },
    { upsert: true },
  );
  return { url: made.short_url };
}

/** Opens a page of Razorpay on which extra credits are paid once. */
export async function buyFreefallPack(accountId: string, slug: string) {
  const pack = freefallPack(slug);
  if (!pack) throw new BillingError(400, "There is no such pack.", "pack_unknown");
  const link = await getRazorpayClient().paymentLink.create({
    amount: pack.pricePaise,
    currency: "INR",
    description: `Xenode Ease: ${pack.name}`,
    expire_by: Math.floor(Date.now() / 1000) + 60 * 60,
    notes: { product: "freefall", accountId, pack: slug },
  } as never);
  return { url: (link as { short_url: string }).short_url };
}

/** The plan runs until the end of the month that is paid, and is not renewed. */
export async function cancelFreefallPlan(accountId: string, by: { actorType: "user" | "admin"; actorId: string } = { actorType: "user", actorId: accountId }) {
  await dbConnect();
  const account = await FreefallAccount.findOne({ accountId }).lean();
  if (!account?.subscriptionId || !RUNNING.includes(account.status ?? "")) {
    throw new BillingError(409, "You have no monthly plan that is running.", "no_plan");
  }
  if (!account.cancelAtEnd) {
    await getRazorpayClient().subscriptions.cancel(account.subscriptionId, true);
    await FreefallAccount.updateOne({ accountId }, { $set: { cancelAtEnd: true } });
    await emitBillingEvent({
      type: "freefall.plan.cancelled", userId: accountId, ...by,
      subjectType: "subscription", subjectId: account.subscriptionId, payload: { planSlug: account.planSlug },
    });
  }
  return { until: account.currentEnd ?? null };
}

// ---- what Razorpay tells us

interface Entity {
  id?: string;
  status?: string;
  amount?: number;
  amount_paid?: number;
  paid_count?: number;
  current_end?: number;
  notes?: Record<string, string>;
}

interface FreefallEvent {
  eventId: string;
  eventType: string;
  event: { payload?: Partial<Record<string, { entity?: Entity }>> };
}

function entityOf(event: FreefallEvent["event"]) {
  return event.payload?.payment_link?.entity ?? event.payload?.subscription?.entity;
}

export function isFreefallEvent(event: FreefallEvent["event"]) {
  return entityOf(event)?.notes?.product === "freefall";
}

/** Ends a subscription. One that has ended already is fine; anything else makes Razorpay send the event again. */
async function endAtOnce(subscriptionId: string) {
  const { subscriptions } = getRazorpayClient();
  try {
    await subscriptions.cancel(subscriptionId, false);
  } catch (error) {
    const now = await subscriptions.fetch(subscriptionId);
    if (RUNNING.includes(now.status)) throw error;
  }
}

/**
 * Signed events about Freefall subscriptions and payment links. Razorpay sends
 * them more than once and in any order: each payment gives its credits once.
 */
export async function handleFreefallEvent({ eventId, eventType, event }: FreefallEvent) {
  await dbConnect();
  const entity = entityOf(event);
  const accountId = entity?.notes?.accountId;
  if (!entity?.id || !accountId) return { status: "ignored" as const, message: "No Freefall account in the event" };
  const audit = (type: string, payload: Record<string, unknown>) => emitBillingEvent({
    type, userId: accountId, actorType: "webhook", actorId: eventId,
    subjectType: eventType.split(".")[0], subjectId: entity.id, payload,
  });

  if (eventType === "payment_link.paid") {
    const pack = freefallPack(entity.notes?.pack);
    if (!pack || (entity.amount_paid ?? entity.amount) !== pack.pricePaise) {
      return { status: "failed" as const, message: "The payment does not match a pack" };
    }
    if (await grantFreefallCredits({ accountId, source: "pack", ref: entity.id, credits: pack.credits, note: pack.name })) {
      await audit("freefall.pack.paid", { pack: pack.slug, amountPaise: pack.pricePaise, credits: pack.credits });
    }
    return { status: "processed" as const };
  }
  if (!eventType.startsWith("subscription.")) return { status: "ignored" as const, message: `Unhandled event: ${eventType}` };

  const plan = freefallPlan(entity.notes?.planSlug);
  if (!plan) return { status: "failed" as const, message: "Unknown Freefall plan" };
  const currentEnd = entity.current_end ? new Date(entity.current_end * 1000) : null;
  const account = await FreefallAccount.findOne({ accountId }).lean();
  const mine = account?.subscriptionId === entity.id;

  if (eventType === "subscription.activated" || eventType === "subscription.charged") {
    if (eventType === "subscription.charged" && currentEnd && entity.paid_count) {
      const given = await grantFreefallCredits({
        accountId, source: "plan", ref: `${entity.id}:${entity.paid_count}`, credits: plan.credits,
        expiresAt: new Date(currentEnd.getTime() + GRACE_MS), note: `${plan.name}, month ${entity.paid_count}`,
      });
      if (given) await audit("freefall.plan.charged", { planSlug: plan.slug, credits: plan.credits, month: entity.paid_count });
    }
    // An event that arrives late must not bring back a month that is over.
    if (mine && account?.currentEnd && currentEnd && currentEnd < account.currentEnd) return { status: "processed" as const };
    // Another plan was bought: the old one must not charge again. Its credits stay until they expire.
    if (!mine && account?.subscriptionId && RUNNING.includes(account.status ?? "")) await endAtOnce(account.subscriptionId);
    await FreefallAccount.updateOne(
      { accountId },
      { $set: { subscriptionId: entity.id, planSlug: plan.slug, status: "active", currentEnd, pending: null, ...(mine ? {} : { cancelAtEnd: false }) } },
      { upsert: true },
    );
    return { status: "processed" as const };
  }
  if (mine) {
    await FreefallAccount.updateOne(
      { accountId, subscriptionId: entity.id },
      { $set: { status: entity.status ?? eventType.slice("subscription.".length), ...(currentEnd ? { currentEnd } : {}) } },
    );
    await audit(`freefall.${eventType}`, { planSlug: plan.slug });
  }
  return { status: "processed" as const };
}
