import { z } from "zod";
import { spendFreefallCredits } from "@xenode/database";
import { answer, requireFreefallGateway } from "@/lib/freefall/access";
import { parseJson } from "@/lib/billing/http";

const amount = z.number().finite().min(0).max(1_000_000);
const body = z.object({
  ref: z.string().min(8).max(80),
  accountId: z.string().regex(/^[a-f0-9]{24}$/u),
  credits: amount,
  speechSeconds: amount.default(0),
  aiRequests: amount.default(0),
}).strict();

/** What was used since the last report. The same report counts once. */
export async function POST(request: Request) {
  return answer(async () => {
    requireFreefallGateway(request);
    return spendFreefallCredits(await parseJson(request, body));
  });
}
