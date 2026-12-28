import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Agent } from "undici";
import { z } from "zod";
import {
  consumeRateLimit, findFreefallDevice, readFreefallAccess, spendFreefallCredits, type FreefallRefusal,
} from "@xenode/database";
import dbConnect from "@/lib/mongodb";
import { bearer, fingerprint } from "./access";
import { FREEFALL_MODELS, Meter } from "./meter";

/**
 * The gateway of the plan. The app sends the same question here that it would
 * send to Fireworks with a key of its own. The key of the PC is exchanged for
 * ours, which never leaves this server, and what is used is taken from the
 * credits. What is asked and answered is neither kept nor logged.
 */

const BRAIN = "https://api.fireworks.ai/inference/v1/chat/completions";
const MOST_BYTES = 8 * 1024 * 1024;
/** Questions of one account at the same time. */
const AT_ONCE = 4;
/** For how long an answer is still read after the PC has hung up: only its end says what it cost. */
const LAST_MS = 20_000;
const LONGEST_MS = 300_000;

/**
 * Lines to the AI that stay open between two questions. A new one costs 130 ms,
 * and usually it would be closed after four seconds.
 */
const lines = new Agent({ keepAliveTimeout: 55_000, keepAliveMaxTimeout: 300_000, connections: 128 });

const running = new Map<string, number>();

const part = z.union([
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image_url"), image_url: z.object({ url: z.string().startsWith("data:image/") }) }),
]);
/**
 * Only this goes on. Everything else that somebody writes into a question is
 * left out. A conversation of short steps has hundreds of messages: how long it
 * may be is a matter of its bytes, and never of their number.
 */
const question = z.object({
  model: z.string().refine((name) => Object.hasOwn(FREEFALL_MODELS, name)),
  messages: z.array(z.object({
    role: z.enum(["system", "user", "assistant"]),
    content: z.union([z.string(), z.array(part).max(20)]),
  })).min(1).max(5000),
  max_tokens: z.number().int().min(1).max(32_768).default(4000),
  temperature: z.number().min(0).max(2).optional(),
  reasoning_effort: z.enum(["none", "low", "medium", "high"]).optional(),
  stream: z.boolean().optional(),
  prompt_cache_key: z.string().max(64).optional(),
});

function no(status: number, code: string, message: string, retryAfter?: string | number | null) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "Cache-Control": "no-store", ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } },
  );
}

/** Never what was said, only what went wrong. */
function problem(what: string | number) {
  const ours = what === 401 || what === 402 || what === 403;
  console.error(`[FREEFALL] the AI service: ${what}${ours ? " (it does not accept our key, or our credits there are used up)" : ""}`);
}

const REFUSALS: Record<Exclude<FreefallRefusal, "">, () => NextResponse> = {
  paused: () => no(503, "paused", "Xenode Ease is being worked on right now."),
  blocked: () => no(403, "blocked", "This account is paused."),
  credits: () => no(402, "credits", "The credits of this account are used up."),
};

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Reads at most so much. null: it is more. */
async function bodyOf(request: Request) {
  if (Number(request.headers.get("content-length") ?? 0) > MOST_BYTES) return null;
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  for (let size = 0; reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MOST_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function askFreefallModel(request: Request) {
  const ours = process.env.FIREWORKS_API_KEY?.trim();
  if (!ours) {
    problem("FIREWORKS_API_KEY is missing");
    return no(503, "model", "The AI service is not there right now.");
  }
  const key = bearer(request);
  await dbConnect();
  const device = /^ffk_[A-Za-z0-9_-]{43}$/u.test(key) ? await findFreefallDevice(fingerprint(key)) : null;
  if (!device) return no(401, "not_connected", "This PC is not connected to an account.");
  const { accountId } = device;
  const access = await readFreefallAccess(accountId);
  if (access.refusal) return REFUSALS[access.refusal]();

  const text = await bodyOf(request);
  if (text === null) return no(413, "request", "This question is too long.");
  const read = question.safeParse(parsed(text));
  if (!read.success) {
    // Which part of it was wrong, and never what stands in it
    problem(`a question was refused: ${read.error.issues.slice(0, 3).map((one) => `${one.path.filter((part) => typeof part === "string").join(".") || "all"} ${one.code}`).join(", ")}`);
    return no(400, "request", "This is no question for the model of the plan.");
  }
  const asked = read.data;
  const now = running.get(accountId) ?? 0;
  if (now >= AT_ONCE) return no(429, "too_many", "Too many questions at once.", 5);
  running.set(accountId, now + 1);

  const meter = new Meter(asked.model, asked.messages);
  let open = true;
  /** Once, however it ends: counts what was used, and lets the next question in. */
  const over = async () => {
    if (!open) return;
    open = false;
    const left = (running.get(accountId) ?? 1) - 1;
    if (left > 0) running.set(accountId, left);
    else running.delete(accountId);
    if (!meter.answered) return;
    const report = { accountId, ref: randomUUID(), credits: meter.credits(), aiRequests: 1 };
    // A report has a number, so trying again never counts twice
    for (let attempt = 0; ; attempt += 1) {
      try {
        await spendFreefallCredits(report);
        return;
      } catch (error) {
        if (attempt >= 4) {
          console.error("[FREEFALL] usage was not counted", error instanceof Error ? error.name : "unknown");
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
  };

  const stop = new AbortController();
  const longest = setTimeout(() => stop.abort(), LONGEST_MS);
  try {
    const rate = await consumeRateLimit({ bucket: "freefall:ai", limit: access.perMinute, windowMs: 60_000 }, accountId);
    if (!rate.allowed) {
      clearTimeout(longest);
      await over();
      return no(429, "too_many", "Too many questions in one minute.", rate.retryAfterSeconds);
    }
    const reply = await fetch(process.env.FREEFALL_BRAIN_URL || BRAIN, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${ours}` },
      body: JSON.stringify(asked),
      redirect: "error",
      signal: stop.signal,
      cache: "no-store",
      dispatcher: lines,
    } as RequestInit);
    if (!reply.ok || !reply.body) {
      clearTimeout(longest);
      await reply.body?.cancel();
      await over();
      if (![400, 413, 422, 429].includes(reply.status)) {
        problem(reply.status);
        return no(503, "model", "The AI service is not there right now.");
      }
      return no(reply.status === 422 ? 400 : reply.status, "model", "The AI service did not take this question.", reply.headers.get("retry-after"));
    }

    const reader = reply.body.getReader();
    let gone = false;
    const answer = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          // Counted first: the PC may have hung up while this was on its way
          if (value) meter.hear(value);
          if (gone) return;
          if (done) {
            clearTimeout(longest);
            await over();
            controller.close();
          } else {
            controller.enqueue(value);
          }
        } catch (error) {
          clearTimeout(longest);
          problem(error instanceof Error ? error.name : "unknown");
          await over();
          if (!gone) controller.error(error); // the PC is to notice that this was not all
        }
      },
      async cancel() {
        // The PC has hung up. The rest is read for a moment, because its end says what all of it cost
        gone = true;
        const last = setTimeout(() => stop.abort(), LAST_MS);
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            meter.hear(value);
          }
        } catch {
          // Cut off: it is guessed
        } finally {
          clearTimeout(last);
          clearTimeout(longest);
          await over();
        }
      },
    });
    return new Response(answer, {
      headers: {
        "Content-Type": reply.headers.get("content-type") ?? "application/json",
        "Cache-Control": "no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    clearTimeout(longest);
    await over();
    problem(error instanceof Error ? error.name : "unknown");
    return no(503, "model", "The AI service is not there right now.");
  }
}
