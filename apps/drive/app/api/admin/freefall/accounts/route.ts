import { answer } from "@/lib/freefall/access";
import { listFreefallAccounts, requireFreefallAdmin } from "@/lib/freefall/admin";

export async function GET(request: Request) {
  return answer(async () => {
    await requireFreefallAdmin();
    return { accounts: await listFreefallAccounts(new URL(request.url).searchParams.get("search") ?? "") };
  });
}
