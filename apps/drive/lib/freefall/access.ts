import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { FreefallError, consumeRateLimit, findFreefallDevice, type RateLimitRule } from "@xenode/database";
import { BillingError, jsonError } from "@/lib/billing/http";
import dbConnect from "@/lib/mongodb";

const MINUTE = 60_000;

export const FREEFALL_RATE_LIMITS = {
  /** Codes to connect a PC, for each address. */
  link: { bucket: "freefall:link", limit: 20, windowMs: 60 * MINUTE },
  /** Everything a connected PC asks for. */
  account: { bucket: "freefall:account", limit: 300, windowMs: 10 * MINUTE },
  /** New payment pages. */
  checkout: { bucket: "freefall:checkout", limit: 10, windowMs: 10 * MINUTE },
  /** Promo codes: nobody can try out many of them. */
  redeem: { bucket: "freefall:redeem", limit: 10, windowMs: 60 * MINUTE },
  /** Shared logs: a few parcels a minute. */
  logs: { bucket: "freefall:logs", limit: 60, windowMs: 10 * MINUTE },
} as const satisfies Record<string, RateLimitRule>;

export function fingerprint(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

export function bearer(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

export async function limited(rule: RateLimitRule, subject: string) {
  await dbConnect();
  const decision = await consumeRateLimit(rule, subject);
  if (!decision.allowed) {
    throw new BillingError(429, "Too many requests. Please try again later.", "rate_limited");
  }
}

/** The account behind the key of an installed Xenode Ease. */
export async function requireFreefallDevice(request: Request, rule: RateLimitRule = FREEFALL_RATE_LIMITS.account) {
  const key = bearer(request);
  await dbConnect();
  const device = /^ffk_[A-Za-z0-9_-]{43}$/u.test(key) ? await findFreefallDevice(fingerprint(key)) : null;
  if (!device) throw new BillingError(401, "This PC is not connected to an account.", "not_connected");
  await limited(rule, device.accountId);
  return { ...device, keyHash: fingerprint(key) };
}

/** The speech part of our gateway, which runs beside Next.js in server.mjs. Nobody else may report usage. */
export function requireFreefallGateway(request: Request) {
  const secret = process.env.FREEFALL_GATEWAY_SECRET ?? "";
  const given = Buffer.from(fingerprint(bearer(request)), "hex");
  if (secret.length < 32 || !timingSafeEqual(given, Buffer.from(fingerprint(secret), "hex"))) {
    throw new BillingError(401, "Unauthorized", "unauthorized");
  }
}

/** Every Freefall route answers through this: no caches, and errors in words that can be shown. */
export async function answer(work: () => Promise<unknown>) {
  let response: NextResponse;
  try {
    response = NextResponse.json(await work());
  } catch (error) {
    if (error instanceof FreefallError) {
      response = NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    } else {
      response = jsonError(error);
      if (response.status === 500) {
        console.error("[FREEFALL]", error);
        response = NextResponse.json({ error: "Something went wrong. Please try again.", code: "internal" }, { status: 500 });
      }
    }
  }
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
