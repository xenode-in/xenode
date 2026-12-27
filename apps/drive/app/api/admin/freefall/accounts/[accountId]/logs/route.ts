import { answer } from "@/lib/freefall/access";
import { readCustomerLogs, requireFreefallAdmin } from "@/lib/freefall/admin";

type Context = { params: Promise<{ accountId: string }> };

/** What a customer shares of their log, the newest first. `before`: older ones than this. */
export async function GET(request: Request, { params }: Context) {
  return answer(async () => {
    const admin = await requireFreefallAdmin();
    const before = new Date(new URL(request.url).searchParams.get("before") ?? "");
    return { lines: await readCustomerLogs((await params).accountId, admin, Number.isNaN(before.getTime()) ? undefined : before) };
  });
}
