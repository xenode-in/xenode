import { readFreefallSettings, writeFreefallSettings } from "@xenode/database";
import { answer } from "@/lib/freefall/access";
import { requireFreefallAdmin, rulesChange } from "@/lib/freefall/admin";
import { emitBillingEvent } from "@/lib/billing/events";
import { parseJson } from "@/lib/billing/http";

export async function GET() {
  return answer(async () => {
    await requireFreefallAdmin();
    return readFreefallSettings();
  });
}

/** The trial and the limits that count for everybody. */
export async function PATCH(request: Request) {
  return answer(async () => {
    const admin = await requireFreefallAdmin();
    const change = await parseJson(request, rulesChange);
    const rules = await writeFreefallSettings(change);
    await emitBillingEvent({
      type: "admin.freefall.settings.changed", actorType: "admin", actorId: admin.id, subjectType: "freefall_settings", payload: { ...change },
    });
    return rules;
  });
}
