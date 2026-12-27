import { z } from "zod";
import { dropFreefallLogs, keepFreefallLogs } from "@xenode/database";
import { FREEFALL_RATE_LIMITS, answer, requireFreefallDevice } from "@/lib/freefall/access";
import { parseJson } from "@/lib/billing/http";

const DAY = 24 * 60 * 60 * 1000;
const body = z.object({
  /** The app sends this only while its user has switched it on. */
  agreed: z.literal(true),
  version: z.string().max(40).default(""),
  lines: z.array(z.object({
    at: z.coerce.date().refine((at) => Math.abs(Date.now() - at.getTime()) < 7 * DAY, "Too old"),
    kind: z.string().trim().min(1).max(12),
    text: z.string().max(2000),
  }).strict()).min(1).max(200),
}).strict();

/** Some lines of the log, from somebody who has agreed to share it. */
export async function POST(request: Request) {
  return answer(async () => {
    const { accountId, name } = await requireFreefallDevice(request, FREEFALL_RATE_LIMITS.logs);
    const { version, lines } = await parseJson(request, body);
    return keepFreefallLogs({ accountId, device: name, version, lines });
  });
}

/** They do not share it any more. What was kept is deleted. */
export async function DELETE(request: Request) {
  return answer(async () => dropFreefallLogs((await requireFreefallDevice(request)).accountId));
}
