import { Mic } from "lucide-react";
import { findFreefallLink } from "@xenode/database";
import { EmptyState, PageHeader } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { FreefallConnect } from "@/components/FreefallConnect";
import { requireAccountsPageSession } from "@/lib/session";

export const metadata = { title: "Connect Xenode Ease" };

/** Freefall needs no Vault: being signed in is enough here. */
export default async function FreefallPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const given = (await searchParams).code;
  const code = (typeof given === "string" ? given : "").toUpperCase().replace(/[^A-Z0-9]/gu, "").slice(0, 8);
  const session = await requireAccountsPageSession(code ? `/freefall?code=${code}` : "/freefall");
  const link = code ? await findFreefallLink(code) : null;
  return (
    <AccountShell user={session.user}>
      <PageHeader title="Connect Xenode Ease" description="Your credits, plan and promo codes belong to your account, on every PC that you connect." />
      {link ? (
        <FreefallConnect code={code} name={link.name} email={session.user.email} />
      ) : (
        <EmptyState
          icon={Mic}
          title={code ? "This code has expired" : "Start in Xenode Ease"}
          description="Open Settings → Account in Xenode Ease and choose “Sign in”, or say “connect my account”. A new page opens with a fresh code."
        />
      )}
    </AccountShell>
  );
}
