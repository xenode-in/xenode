import { redirect } from "next/navigation";
import { readFreefallSettings } from "@xenode/database";
import { FreefallManager } from "@/components/admin/FreefallManager";
import { getAdminSession } from "@/lib/admin/session";
import { listFreefallAccounts, listPromoCodes, readFreefallNumbers } from "@/lib/freefall/admin";
import { FREEFALL_PACKS, FREEFALL_PLANS } from "@/lib/freefall/catalog";

export const metadata = { title: "Xenode Ease | Xenode Admin" };

/** Without these the plan does not work. Only their names are shown, never what is in them. */
const NEEDED = ["FIREWORKS_API_KEY", "SARVAM_API_KEY", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"];

export default async function FreefallPage() {
  const session = await getAdminSession();
  if (!session || session.role !== "super_admin") redirect("/admin/dashboard");
  const [codes, accounts, numbers, rules] = await Promise.all([
    listPromoCodes(), listFreefallAccounts(), readFreefallNumbers(), readFreefallSettings(),
  ]);
  return (
    <div className="p-6">
      <h1 className="mb-1 text-lg font-semibold text-white">Xenode Ease</h1>
      <p className="mb-6 text-sm text-zinc-400">Customers, trials, usage and limits of the desktop app. One credit stands for 10 paise of speech recognition and AI.</p>
      <FreefallManager
        initialCodes={codes}
        initialAccounts={accounts}
        numbers={numbers}
        rules={rules}
        missing={NEEDED.filter((name) => !process.env[name]?.trim())}
        plans={FREEFALL_PLANS.map(({ slug, name, pricePaise, credits, env }) => ({ slug, name, pricePaise, credits, ready: Boolean(process.env[env]), env }))}
        packs={FREEFALL_PACKS.map(({ slug, name, pricePaise, credits }) => ({ slug, name, pricePaise, credits }))}
      />
    </div>
  );
}
