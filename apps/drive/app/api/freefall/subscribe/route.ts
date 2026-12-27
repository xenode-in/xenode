import { z } from "zod";
import { FREEFALL_RATE_LIMITS, answer, requireFreefallDevice } from "@/lib/freefall/access";
import { startFreefallPlan } from "@/lib/freefall/billing";
import { parseJson } from "@/lib/billing/http";

const body = z.object({ plan: z.string().max(40) }).strict();

export async function POST(request: Request) {
  return answer(async () => {
    const { accountId } = await requireFreefallDevice(request, FREEFALL_RATE_LIMITS.checkout);
    return startFreefallPlan(accountId, (await parseJson(request, body)).plan);
  });
}
