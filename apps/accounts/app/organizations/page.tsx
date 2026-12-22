import { getServerProductOrigin } from "@xenode/config";
import { Building2, ExternalLink } from "lucide-react";
import { Badge, Button, EmptyState, PageHeader } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { loadOrganizations } from "@/lib/hub-data";
import { connectedDateLabel } from "@/lib/presentation";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

export default async function OrganizationsPage() {
  const session = await requireUnlockedAccountsPageSession("/organizations");
  const organizations = await loadOrganizations(session.user.id);
  const driveOrigin = getServerProductOrigin("drive");
  return (
    <AccountShell user={session.user}>
      <PageHeader
        title="Organizations"
        description="Teams you share files with. Your personal files stay separate and private."
      />
      {organizations.length ? (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {organizations.map((organization) => (
            <li key={organization.id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Building2 className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span className="truncate">{organization.name}</span>
                  <Badge variant="secondary" className="capitalize">{organization.role}</Badge>
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {organization.joinedAt
                    ? `Joined ${connectedDateLabel(organization.joinedAt)}`
                    : "Member"}
                </p>
              </div>
              <Button variant="outline" size="sm" asChild>
                <a href={`${driveOrigin}/dashboard/org?org=${encodeURIComponent(organization.id)}`}>
                  Open in Drive <ExternalLink />
                </a>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={Building2}
          title="You’re not in an organization yet"
          description="Create one in Drive to share files with your team, or accept an invitation."
          action={
            <Button variant="outline" asChild>
              <a href={`${driveOrigin}/dashboard/organizations`}>Go to organizations in Drive</a>
            </Button>
          }
        />
      )}
    </AccountShell>
  );
}
