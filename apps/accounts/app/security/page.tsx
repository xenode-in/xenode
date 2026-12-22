import {
  AccountPasskeyBinding,
  VaultPasskey,
  connectDatabase,
  getDatabase,
  createAuthSecurityRepository,
  listExternalAccountsForUser,
} from "@xenode/database";
import { PageHeader } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { SecurityCenter } from "@/components/SecurityCenter";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

export default async function SecurityPage() {
  const session = await requireUnlockedAccountsPageSession("/security");
  await connectDatabase();
  const [accounts, passkeyRows, bindings, legacyRows] = await Promise.all([
    listExternalAccountsForUser(session.user.id),
    createAuthSecurityRepository(getDatabase()).listPasskeysForUser(session.user.id),
    AccountPasskeyBinding.find({ accountId: session.user.id }).lean(),
    VaultPasskey.find({
      accountId: session.user.id,
      status: "active",
    })
      .select("credentialId name createdAt lastUsedAt")
      .lean(),
  ]);
  const hasCredential = accounts.some(
    (account) => account.providerId === "credential" && account.password,
  );
  const boundIds = new Set(bindings.map((binding) => binding.passkeyId));
  const initialPasskeys = passkeyRows
    .filter((passkey) => boundIds.has(passkey.id))
    .map((passkey) => ({
      id: passkey.id,
      name: passkey.name ?? "Passkey",
      credentialId: passkey.credentialID,
      createdAt: (passkey.createdAt ?? new Date()).toISOString(),
    }));
  const initialLegacy = legacyRows.map((passkey) => ({
    id: passkey.credentialId,
    name: passkey.name ?? "Older passkey",
    createdAt: passkey.createdAt.toISOString(),
    lastUsedAt: passkey.lastUsedAt?.toISOString() ?? null,
  }));
  return (
    <AccountShell user={session.user}>
      <PageHeader
        title="Security"
        description="Control how you sign in and how your files are unlocked."
      />
      <SecurityCenter
        accountId={session.user.id}
        email={session.user.email}
        hasCredential={hasCredential}
        twoFactorEnabled={session.user.twoFactorEnabled === true}
        initialPasskeys={initialPasskeys}
        initialLegacy={initialLegacy}
      />
    </AccountShell>
  );
}
