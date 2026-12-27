import { removeFreefallDevice } from "@xenode/database";
import { answer, requireFreefallDevice } from "@/lib/freefall/access";
import { freefallOverview } from "@/lib/freefall/billing";

/** Credits, plan and use of the account that this PC belongs to. */
export async function GET(request: Request) {
  return answer(async () => freefallOverview((await requireFreefallDevice(request)).accountId));
}

/** This PC is not to belong to the account any more. */
export async function DELETE(request: Request) {
  return answer(async () => {
    await removeFreefallDevice((await requireFreefallDevice(request)).keyHash);
    return { ok: true };
  });
}
