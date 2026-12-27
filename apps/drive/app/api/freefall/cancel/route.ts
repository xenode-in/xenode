import { answer, requireFreefallDevice } from "@/lib/freefall/access";
import { cancelFreefallPlan } from "@/lib/freefall/billing";

export async function POST(request: Request) {
  return answer(async () => cancelFreefallPlan((await requireFreefallDevice(request)).accountId));
}
