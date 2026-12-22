import { listExternalAccountsForUser } from "@xenode/database";
import { PageHeader } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { LinkedAccounts } from "@/components/LinkedAccounts";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

export default async function LinkedAccountsPage() {
  const session =
    await requireUnlockedAccountsPageSession("/linked-accounts");
  const googleConfigured = Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
  const githubConfigured = Boolean(
    process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim(),
  );
  const allAccounts = await listExternalAccountsForUser(session.user.id);
  const hasCredential = allAccounts.some(
    (account) => account.providerId === "credential",
  );
  const accounts = allAccounts
    .filter((account) => account.providerId && account.providerId !== "credential")
    .map((account) => ({
      id: String(account._id),
      accountId: account.accountId ?? "",
      providerId: account.providerId ?? "unknown",
      scopes: account.scope?.split(",").filter(Boolean) ?? [],
      createdAt: account.createdAt?.toISOString() ?? new Date().toISOString(),
    }));
  return (
    <AccountShell user={session.user}>
      <PageHeader
        title="Sign-in methods"
        description="Sign in faster with an account you already have. Google and GitHub can’t see or open your files."
      />
      <LinkedAccounts
        configured={{ google: googleConfigured, github: githubConfigured }}
        hasCredential={hasCredential}
        initialAccounts={accounts}
      />
    </AccountShell>
  );
}
