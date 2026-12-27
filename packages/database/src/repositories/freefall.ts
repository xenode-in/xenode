import { randomInt } from "node:crypto";
import type { ClientSession } from "mongoose";
import { connectDatabase, withTransaction } from "../connection";
import {
  FreefallAccount,
  FreefallDevice,
  FreefallGrant,
  FreefallLink,
  FreefallPromoCode,
  FreefallUsage,
  FreefallUsageReport,
  type FreefallGrantSource,
} from "../models/freefall";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const LINK_MINUTES = 15;
/** No letters or digits that are mixed up when somebody reads them out. */
const LINK_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Free credits to begin with: once for each account, and once for each PC. */
export const FREEFALL_TRIAL = { credits: 250, days: 14 } as const;

/**
 * So many credits somebody may use after the last one is gone, until they get
 * new ones: enough to buy some by voice for a person who cannot use their hands.
 * The gateway stops them there (OVERDRAFT in its gate.py).
 */
export const FREEFALL_OVERDRAFT = 50;

/** Something the user can be told as it is. */
export class FreefallError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "FreefallError";
  }
}

function isDuplicateKey(error: unknown) {
  return !!error && typeof error === "object" && (error as { code?: unknown }).code === 11000;
}

/**
 * A payment, a month and a promo code count once because of unique indexes. So
 * those have to be there before the first of them is written.
 */
async function connectWithIndexes() {
  await connectDatabase();
  await Promise.all(
    [FreefallAccount, FreefallDevice, FreefallGrant, FreefallPromoCode, FreefallUsage].map((model) => model.init()),
  );
}

/** Tenths of a paisa are as exact as the providers' own bills. */
function rounded(credits: number) {
  return Math.round(credits * 1000) / 1000;
}

/** The day in India, where nearly all of the users are: "today" ends there at midnight. */
export function freefallDay(now = new Date()) {
  return new Date(now.getTime() + 330 * MINUTE).toISOString().slice(0, 10);
}

// ---- a PC and its account

export async function createFreefallLink(
  { keyHash, pcHash, name }: { keyHash: string; pcHash: string; name: string },
  now = new Date(),
) {
  await connectDatabase();
  await FreefallLink.deleteMany({ keyHash });
  const expiresAt = new Date(now.getTime() + LINK_MINUTES * MINUTE);
  for (let attempt = 0; ; attempt += 1) {
    const code = Array.from({ length: 8 }, () => LINK_LETTERS[randomInt(LINK_LETTERS.length)]).join("");
    try {
      await FreefallLink.create({ _id: code, keyHash, pcHash, name, expiresAt });
      return { code, expiresAt };
    } catch (error) {
      if (!isDuplicateKey(error) || attempt > 4) throw error;
    }
  }
}

function linkCode(code: string) {
  return code.toUpperCase().replace(/[^A-Z0-9]/gu, "");
}

export async function findFreefallLink(code: string, now = new Date()) {
  await connectDatabase();
  return FreefallLink.findOne({ _id: linkCode(code), expiresAt: { $gt: now } }).lean();
}

/**
 * The signed-in user says that this PC is theirs. The first time, an account
 * gets its free credits: once for each account and once for each PC.
 */
export async function approveFreefallLink(
  { code, accountId, trial }: { code: string; accountId: string; trial: boolean },
  now = new Date(),
) {
  await connectWithIndexes();
  const link = await findFreefallLink(code, now);
  if (!link) throw new FreefallError("link_expired", "This code has expired. Start again in Freefall.", 404);
  await FreefallDevice.findOneAndUpdate(
    { keyHash: link.keyHash },
    { $set: { accountId, name: link.name, lastSeenAt: now } },
    { upsert: true },
  );
  await FreefallAccount.updateOne({ accountId }, { $setOnInsert: { accountId } }, { upsert: true });
  await FreefallLink.deleteOne({ _id: link._id });
  // An address that nobody has confirmed could be made up again and again.
  if (trial && !(await FreefallGrant.exists({ accountId, source: "trial" }))) {
    await grantFreefallCredits({
      accountId,
      source: "trial",
      ref: `pc:${link.pcHash}`,
      credits: FREEFALL_TRIAL.credits,
      expiresAt: new Date(now.getTime() + FREEFALL_TRIAL.days * DAY),
      note: "Free credits to begin with",
    });
  }
  return { name: link.name };
}

export async function findFreefallDevice(keyHash: string, now = new Date()) {
  await connectDatabase();
  const device = await FreefallDevice.findOne({ keyHash }).lean();
  if (!device) return null;
  if (now.getTime() - device.lastSeenAt.getTime() > 60 * MINUTE) {
    await FreefallDevice.updateOne({ keyHash }, { $set: { lastSeenAt: now } });
  }
  return { accountId: device.accountId, name: device.name };
}

export async function removeFreefallDevice(keyHash: string) {
  await connectDatabase();
  await FreefallDevice.deleteOne({ keyHash });
}

// ---- credits

export interface FreefallGrantInput {
  accountId: string;
  source: FreefallGrantSource;
  /** Unique within its source, such as a payment ID. */
  ref: string;
  credits: number;
  expiresAt?: Date | null;
  note?: string;
}

async function addGrant(input: FreefallGrantInput, session: ClientSession) {
  const { accountId, source, ref, credits, expiresAt = null, note = "" } = input;
  const debt = (await FreefallAccount.findOne({ accountId }).session(session).lean())?.debt ?? 0;
  const paid = Math.min(debt, credits);
  await FreefallGrant.create(
    [{ accountId, source, ref, credits, left: rounded(credits - paid), expiresAt, note }],
    { session },
  );
  if (paid) await FreefallAccount.updateOne({ accountId }, { $set: { debt: rounded(debt - paid) } }, { session });
}

/**
 * Adds credits, after what was used too much is paid back. False when exactly
 * these were added before. In a transaction of the caller that is an error.
 */
export async function grantFreefallCredits(input: FreefallGrantInput, session?: ClientSession) {
  await connectWithIndexes();
  if (session) {
    await addGrant(input, session);
    return true;
  }
  try {
    await withTransaction((own) => addGrant(input, own));
    return true;
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

/** Those that can be used, the ones that expire first before the others. */
async function usableGrants(accountId: string, now: Date, session?: ClientSession) {
  const grants = await FreefallGrant.find({
    accountId,
    left: { $gt: 0 },
    $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
  })
    .session(session ?? null)
    .lean();
  const end = (grant: { expiresAt?: Date | null }) => grant.expiresAt?.getTime() ?? Number.POSITIVE_INFINITY;
  return grants.sort((a, b) => end(a) - end(b) || a.createdAt.getTime() - b.createdAt.getTime());
}

export async function readFreefallBalance(accountId: string, now = new Date()) {
  await connectDatabase();
  const [account, grants] = await Promise.all([
    FreefallAccount.findOne({ accountId }).lean(),
    usableGrants(accountId, now),
  ]);
  return {
    unlimited: account?.unlimited === true,
    /** Below zero when more was used than there was. */
    left: rounded(grants.reduce((sum, grant) => sum + grant.left, 0) - (account?.debt ?? 0)),
    account,
    grants,
  };
}

/**
 * Takes away what was used. `ref` names the report of the gateway: the same one
 * counts only once. What nobody has credits for becomes a debt, up to the
 * overdraft. The rest is on us.
 */
export async function spendFreefallCredits(
  { accountId, ref, credits, speechSeconds = 0, aiRequests = 0 }: {
    accountId: string;
    ref: string;
    credits: number;
    speechSeconds?: number;
    aiRequests?: number;
  },
  now = new Date(),
) {
  const amount = rounded(credits);
  if (!(amount >= 0) || !(speechSeconds >= 0) || !(aiRequests >= 0)) throw new Error("Usage cannot be negative");
  await connectWithIndexes();
  try {
    await withTransaction(async (session) => {
      await FreefallUsageReport.create([{ _id: ref, expiresAt: new Date(now.getTime() + 7 * DAY) }], { session });
      const day = freefallDay(now);
      await FreefallUsage.updateOne(
        { _id: `${accountId}:${day}` },
        { $setOnInsert: { accountId, day }, $inc: { speechSeconds, aiRequests, credits: amount } },
        { upsert: true, session },
      );
      const account = await FreefallAccount.findOne({ accountId }).session(session).lean();
      if (account?.unlimited) return;
      let open = amount;
      for (const grant of await usableGrants(accountId, now, session)) {
        if (open <= 0) break;
        const part = Math.min(open, grant.left);
        await FreefallGrant.updateOne({ _id: grant._id }, { $set: { left: rounded(grant.left - part) } }, { session });
        open = rounded(open - part);
      }
      if (open > 0) {
        const debt = rounded(Math.min(FREEFALL_OVERDRAFT, (account?.debt ?? 0) + open));
        await FreefallAccount.updateOne({ accountId }, { $set: { debt } }, { session });
      }
    });
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
  }
  const balance = await readFreefallBalance(accountId, now);
  return { left: balance.left, unlimited: balance.unlimited };
}

/** Sums of this calendar month and of today. */
export async function readFreefallUsage(accountId: string, now = new Date()) {
  await connectDatabase();
  const today = freefallDay(now);
  const days = await FreefallUsage.find({ accountId, day: { $gte: `${today.slice(0, 7)}-01`, $lte: today } }).lean();
  const sum = (some: typeof days) => ({
    speechSeconds: Math.round(some.reduce((all, one) => all + one.speechSeconds, 0)),
    aiRequests: some.reduce((all, one) => all + one.aiRequests, 0),
    credits: rounded(some.reduce((all, one) => all + one.credits, 0)),
  });
  return { today: sum(days.filter((one) => one.day === today)), month: sum(days) };
}

// ---- promo codes

const ALREADY = "You have already used this code.";

/**
 * Gives the credits of a code, once for each account. The use is counted in the
 * same transaction, so a code never gives more than it may.
 */
export async function redeemFreefallCode(
  { code, accountId }: { code: string; accountId: string },
  now = new Date(),
) {
  await connectWithIndexes();
  const wanted = linkCode(code);
  const promo = wanted ? await FreefallPromoCode.findOne({ code: wanted }).lean() : null;
  if (!promo || !promo.isActive) throw new FreefallError("promo_invalid", "This code is not valid.");
  if (now < promo.validFrom) throw new FreefallError("promo_not_started", "This code is not valid yet.");
  if (now >= promo.validTo) throw new FreefallError("promo_expired", "This code has expired.");
  const ref = `${promo._id.toString()}:${accountId}`;
  if (await FreefallGrant.exists({ source: "promo", ref })) throw new FreefallError("promo_used", ALREADY, 409);
  try {
    await withTransaction(async (session) => {
      const counted = await FreefallPromoCode.updateOne(
        {
          _id: promo._id,
          isActive: true,
          validTo: { $gt: now },
          $or: [{ maxUses: 0 }, { $expr: { $lt: ["$usedCount", "$maxUses"] } }],
        },
        { $inc: { usedCount: 1 } },
        { session },
      );
      if (!counted.modifiedCount) {
        throw new FreefallError("promo_exhausted", "This code has been used up.", 409);
      }
      await grantFreefallCredits(
        {
          accountId,
          source: "promo",
          ref,
          credits: promo.credits,
          expiresAt: promo.creditDays ? new Date(now.getTime() + promo.creditDays * DAY) : null,
          note: `Promo code ${promo.code}`,
        },
        session,
      );
    });
  } catch (error) {
    if (isDuplicateKey(error)) throw new FreefallError("promo_used", ALREADY, 409);
    throw error;
  }
  const { left } = await readFreefallBalance(accountId, now);
  return { credits: promo.credits, left };
}
