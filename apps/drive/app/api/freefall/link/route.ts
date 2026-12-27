import { z } from "zod";
import { getServerProductOrigin } from "@xenode/config";
import { createFreefallLink } from "@xenode/database";
import { FREEFALL_RATE_LIMITS, answer, limited } from "@/lib/freefall/access";
import { parseJson } from "@/lib/billing/http";

const hash = z.string().regex(/^[a-f0-9]{64}$/u);
const body = z.object({ keyHash: hash, pcHash: hash, name: z.string().trim().min(1).max(60) }).strict();

/** A new Freefall asks for a code that its user approves in the browser. */
export async function POST(request: Request) {
  return answer(async () => {
    const address = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    await limited(FREEFALL_RATE_LIMITS.link, address);
    const { code, expiresAt } = await createFreefallLink(await parseJson(request, body));
    const url = new URL("/freefall", getServerProductOrigin("accounts"));
    url.searchParams.set("code", code);
    return { code, expiresAt, url: url.toString() };
  });
}
