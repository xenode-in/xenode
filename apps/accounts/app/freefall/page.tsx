import { findFreefallLink } from "@xenode/database";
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
    <main className="grid min-h-dvh place-items-center bg-background px-6 text-foreground">
      <div className="w-full max-w-sm text-center">
      {link ? (
        <FreefallConnect code={code} name={link.name} email={session.user.email} />
      ) : (
        <>
          <h1 className="text-3xl font-semibold tracking-tight">{code ? "This code has expired" : "Open Xenode Ease"}</h1>
          <p className="mt-2 text-muted-foreground">Choose “Sign in” in Xenode Ease.</p>
        </>
      )}
      </div>
    </main>
  );
}
