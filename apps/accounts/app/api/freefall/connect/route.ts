import { FreefallError, approveFreefallLink } from "@xenode/database";
import { authorizeAccountsApiRequest } from "@/lib/api-session";
import { ACCOUNTS_RATE_LIMITS } from "@/lib/sensitive-actions";
import { getAccountsSession } from "@/lib/session";

/** The signed-in user connects the PC that shows this code to their account. */
export async function POST(request: Request) {
  const denied = await authorizeAccountsApiRequest(request, { rateLimit: ACCOUNTS_RATE_LIMITS.freefall });
  if (denied) return denied;
  const session = await getAccountsSession(request);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || body.code.length > 40) {
    return Response.json({ error: "The code is missing." }, { status: 400 });
  }
  try {
    const { name } = await approveFreefallLink({
      code: body.code,
      accountId: session.user.id,
      trial: session.user.emailVerified === true,
    });
    return Response.json({ name });
  } catch (error) {
    if (!(error instanceof FreefallError)) throw error;
    return Response.json({ error: error.message, code: error.code }, { status: error.status });
  }
}
