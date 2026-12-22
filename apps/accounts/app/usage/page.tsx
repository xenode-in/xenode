import { getServerProductOrigin } from "@xenode/config";
import { CreditCard, PieChart } from "lucide-react";
import { Badge, Button, PageHeader, Progress, Section } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { loadUsage } from "@/lib/hub-data";
import { bytesLabel, connectedDateLabel, usagePercent } from "@/lib/presentation";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

export default async function UsagePage() {
  const session = await requireUnlockedAccountsPageSession("/usage");
  const usage = await loadUsage(session.user.id);
  const percent = usagePercent(usage.storageBytes, usage.storageLimitBytes);
  const unlimited = usage.storageLimitBytes == null;
  const stats = [
    { label: "Files and photos", value: usage.objects.toLocaleString("en-IN") },
    { label: "Uploads so far", value: usage.uploads.toLocaleString("en-IN") },
    {
      label: "Last activity",
      value: usage.lastActiveAt ? connectedDateLabel(usage.lastActiveAt) : "None yet",
    },
  ];
  return (
    <AccountShell user={session.user}>
      <PageHeader
        title="Storage"
        description="Drive and Photos share the same space. Items in the bin count until they’re deleted."
      />
      <Section
        title="Space used"
        icon={PieChart}
        action={
          unlimited ? null : <span className="text-sm text-muted-foreground">{percent}% full</span>
        }
      >
        <p className="text-2xl font-semibold">{bytesLabel(usage.storageBytes)}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {unlimited ? "used, with no limit" : `used of ${bytesLabel(usage.storageLimitBytes)}`}
        </p>
        {unlimited ? null : (
          <Progress className="mt-4" value={percent} aria-label={`${percent}% of storage used`} />
        )}
        <dl className="mt-6 grid gap-4 border-t border-border pt-5 sm:grid-cols-3">
          {stats.map(({ label, value }) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-1 text-lg font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <Section
        title="Plan"
        icon={CreditCard}
        action={
          <Button variant="outline" size="sm" asChild>
            <a href={`${getServerProductOrigin("drive")}/dashboard/billing`}>Manage plan</a>
          </Button>
        }
      >
        <p className="flex items-center gap-2 font-medium capitalize">
          {usage.plan}
          {usage.status === "active" ? null : <Badge variant="secondary">{usage.status}</Badge>}
        </p>
        {usage.planExpiresAt ? (
          <p className="mt-1 text-sm text-muted-foreground">
            Until {connectedDateLabel(usage.planExpiresAt)}
          </p>
        ) : null}
      </Section>
    </AccountShell>
  );
}
