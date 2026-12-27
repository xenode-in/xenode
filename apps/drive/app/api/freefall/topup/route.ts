import { z } from "zod";
import { FREEFALL_RATE_LIMITS, answer, requireFreefallDevice } from "@/lib/freefall/access";
import { buyFreefallPack } from "@/lib/freefall/billing";
import { parseJson } from "@/lib/billing/http";

const body = z.object({ pack: z.string().max(40) }).strict();

export async function POST(request: Request) {
  return answer(async () => {
    const { accountId } = await requireFreefallDevice(request, FREEFALL_RATE_LIMITS.checkout);
    return buyFreefallPack(accountId, (await parseJson(request, body)).pack);
  });
}
