import { z } from "zod";
import { findFreefallDevice, readFreefallAccess } from "@xenode/database";
import { answer, requireFreefallGateway } from "@/lib/freefall/access";
import { BillingError, parseJson } from "@/lib/billing/http";

const body = z.object({ keyHash: z.string().regex(/^[a-f0-9]{64}$/u) }).strict();

/** Whose key this is, and how much may still be used with it. */
export async function POST(request: Request) {
  return answer(async () => {
    requireFreefallGateway(request);
    const device = await findFreefallDevice((await parseJson(request, body)).keyHash);
    if (!device) throw new BillingError(404, "This PC is not connected to an account.", "not_connected");
    const { left, unlimited, refusal, room, ends } = await readFreefallAccess(device.accountId);
    return { accountId: device.accountId, left, unlimited, refusal, room, ends };
  });
}
