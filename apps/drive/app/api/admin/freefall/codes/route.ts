import { answer } from "@/lib/freefall/access";
import { createPromoCode, listPromoCodes, newCode, requireFreefallAdmin } from "@/lib/freefall/admin";
import { parseJson } from "@/lib/billing/http";

export async function GET() {
  return answer(async () => {
    await requireFreefallAdmin();
    return { codes: await listPromoCodes() };
  });
}

export async function POST(request: Request) {
  return answer(async () => {
    const admin = await requireFreefallAdmin();
    return { code: await createPromoCode(await parseJson(request, newCode), admin) };
  });
}
