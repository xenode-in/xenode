import { redirect } from "next/navigation";
import { FreefallManager } from "@/components/admin/FreefallManager";
import { getAdminSession } from "@/lib/admin/session";
import { listFreefallAccounts, listPromoCodes } from "@/lib/freefall/admin";
import { FREEFALL_PACKS, FREEFALL_PLANS } from "@/lib/freefall/catalog";

export const metadata = { title: "Freefall | Xenode Admin" };

export default async function FreefallPage() {
  const session = await getAdminSession();
  if (!session || session.role !== "super_admin") redirect("/admin/dashboard");
  const [codes, accounts] = await Promise.all([listPromoCodes(), listFreefallAccounts()]);
  return (
    <div className="p-6">
      <h1 className="mb-1 text-lg font-semibold text-white">Freefall</h1>
      <p className="mb-6 text-sm text-zinc-400">Credits, promo codes and customers of the voice assistant. One credit is worth 10 paise of speech recognition and AI.</p>
      <FreefallManager
        initialCodes={codes}
        initialAccounts={accounts}
        plans={FREEFALL_PLANS.map(({ slug, name, pricePaise, credits, env }) => ({ slug, name, pricePaise, credits, ready: Boolean(process.env[env]), env }))}
        packs={FREEFALL_PACKS.map(({ slug, name, pricePaise, credits }) => ({ slug, name, pricePaise, credits }))}
      />
    </div>
  );
}
