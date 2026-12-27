import { z } from "zod";
import { answer } from "@/lib/freefall/access";
import { deletePromoCode, requireFreefallAdmin, setPromoCodeActive } from "@/lib/freefall/admin";
import { parseJson } from "@/lib/billing/http";

const body = z.object({ isActive: z.boolean() }).strict();
type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  return answer(async () => {
    await requireFreefallAdmin();
    return { code: await setPromoCodeActive((await params).id, (await parseJson(request, body)).isActive) };
  });
}

export async function DELETE(_request: Request, { params }: Context) {
  return answer(async () => {
    await requireFreefallAdmin();
    await deletePromoCode((await params).id);
    return { ok: true };
  });
}
