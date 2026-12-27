import { answer } from "@/lib/freefall/access";
import { accountChange, changeFreefallAccount, requireFreefallAdmin } from "@/lib/freefall/admin";
import { parseJson } from "@/lib/billing/http";

type Context = { params: Promise<{ accountId: string }> };

/** Gives credits, or takes the limit away for the owner and for testing. */
export async function PATCH(request: Request, { params }: Context) {
  return answer(async () => {
    const admin = await requireFreefallAdmin();
    await changeFreefallAccount((await params).accountId, await parseJson(request, accountChange), admin);
    return { ok: true };
  });
}
