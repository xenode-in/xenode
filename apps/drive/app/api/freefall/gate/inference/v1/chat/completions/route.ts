import { askFreefallModel } from "@/lib/freefall/gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** A question to the AI of the plan, as at Fireworks. The answer goes on word by word. */
export async function POST(request: Request) {
  return askFreefallModel(request);
}
