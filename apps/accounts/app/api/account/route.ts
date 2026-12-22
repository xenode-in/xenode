import { getServerProductOrigin } from "@xenode/config";
import {
  AuditEvent,
  DriveUploadCommitError,
  deleteAccount,
} from "@xenode/database";
import { authorizeAccountsApiRequest } from "@/lib/api-session";
import { requireSameOrigin, revokeProductSessions } from "@/lib/logout-coordinator";
import { ACCOUNTS_RATE_LIMITS } from "@/lib/sensitive-actions";
import { getAccountsSession } from "@/lib/session";

/**
 * DELETE /api/account — permanently delete the signed-in account. Needs a
 * recent sign-in (with its second factor) and the account's email typed back.
 */
export async function DELETE(request: Request) {
  const denied = await authorizeAccountsApiRequest(request, {
    recentAuth: true,
    rateLimit: ACCOUNTS_RATE_LIMITS.accountDeletion,
  });
  if (denied) return denied;
  try {
    requireSameOrigin(request, new URL(getServerProductOrigin("accounts")).origin);
  } catch (response) {
    return response as Response;
  }
  const session = await getAccountsSession(request);
  if (!session) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { confirmEmail?: unknown } | null;
  const confirmation = typeof body?.confirmEmail === "string" ? body.confirmEmail.trim() : "";
  if (confirmation.toLowerCase() !== session.user.email.toLowerCase()) {
    return Response.json(
      { error: "Type your account email exactly to confirm.", code: "confirmation_mismatch" },
      { status: 400 },
    );
  }

  const accountId = session.user.id;
  try {
    await deleteAccount({
      accountId,
      // Open product tabs learn at once that their sessions are gone.
      onAccepted: () =>
        revokeProductSessions({ accountId, action: "deletion_started" }).catch(() => undefined),
    });
  } catch (error) {
    if (error instanceof DriveUploadCommitError && error.status === 409) {
      const message =
        error.code === "organization_membership"
          ? "Leave or delete your organizations before deleting your account."
          : error.code === "active_subscription"
            ? "Cancel your paid plan before deleting your account."
            : "This account cannot be deleted right now. Please contact support.";
      return Response.json({ error: message, code: error.code }, { status: 409 });
    }
    throw error;
  }
  await AuditEvent.create({ accountId, action: "account.deleted", metadata: {} }).catch(() => undefined);
  return Response.json({ ok: true }, { status: 202 });
}
