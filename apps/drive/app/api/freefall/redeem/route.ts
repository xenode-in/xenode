import { z } from "zod";
import { redeemFreefallCode } from "@xenode/database";
import { FREEFALL_RATE_LIMITS, answer, requireFreefallDevice } from "@/lib/freefall/access";
import { emitBillingEvent } from "@/lib/billing/events";
import { parseJson } from "@/lib/billing/http";

const body = z.object({ code: z.string().trim().min(1).max(60) }).strict();

/** Credits for a promo code, once for each account. */
export async function POST(request: Request) {
  return answer(async () => {
    const { accountId } = await requireFreefallDevice(request, FREEFALL_RATE_LIMITS.redeem);
    const { code } = await parseJson(request, body);
    const given = await redeemFreefallCode({ code, accountId });
    await emitBillingEvent({
      type: "freefall.promo.redeemed", userId: accountId, actorType: "user", actorId: accountId,
      subjectType: "promo", payload: { code: code.toUpperCase(), credits: given.credits },
    });
    return given;
  });
}
