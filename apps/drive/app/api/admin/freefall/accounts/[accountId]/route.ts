import { answer } from "@/lib/freefall/access";
import { accountChange, changeFreefallAccount, readFreefallCustomer, requireFreefallAdmin } from "@/lib/freefall/admin";
import { parseJson } from "@/lib/billing/http";

type Context = { params: Promise<{ accountId: string }> };

export async function GET(_request: Request, { params }: Context) {
  return answer(async () => {
    await requireFreefallAdmin();
    return readFreefallCustomer((await params).accountId);
  });
}

/** Credits, trial, limits, PCs and the plan of one customer. */
export async function PATCH(request: Request, { params }: Context) {
  return answer(async () => {
    const admin = await requireFreefallAdmin();
    const { accountId } = await params;
    await changeFreefallAccount(accountId, await parseJson(request, accountChange), admin);
    return readFreefallCustomer(accountId);
  });
}
