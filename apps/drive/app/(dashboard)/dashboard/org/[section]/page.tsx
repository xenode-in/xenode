import { notFound, redirect } from "next/navigation";
import { requirePageSession } from "@/lib/auth/session";
import { isOrganizationFeatureEnabled } from "@/lib/auth/organization";
import { assertOrgMember } from "@/lib/orgs/access";
import { OrgFilesClient } from "@/components/organizations/OrgFilesClient";
import { OrgActivityFeed } from "@/components/organizations/OrgActivityFeed";
import { OrgTeamsClient } from "@/components/organizations/OrgTeamsClient";
import { OrgRequestsClient } from "@/components/organizations/OrgRequestsClient";
import { OrgSettingsClient } from "@/components/organizations/OrgSettingsClient";
import { OrgGeneralSettings } from "@/components/organizations/OrgGeneralSettings";
import { OrgUsersClient } from "@/components/organizations/OrgUsersClient";
import { OrgBillingClient } from "@/components/organizations/OrgBillingClient";
import { OrgAnalyticsClient } from "@/components/organizations/OrgAnalyticsClient";
import { OrgSecurityClient } from "@/components/organizations/OrgSecurityClient";
import { OrgPeopleClient } from "@/components/organizations/OrgPeopleClient";
import { OrgObjectList } from "@/components/organizations/OrgObjectList";
import { OrgBinClient } from "@/components/organizations/OrgBinClient";
import { OrgSharesClient } from "@/components/organizations/OrgSharesClient";
import { OrgPageHeader } from "@/components/organizations/org-ui";

interface PageProps {
  params: Promise<{ section: string }>;
}

export default async function OrgSectionPage({ params }: PageProps) {
  const session = await requirePageSession();
  const { section } = await params;

  const activeOrgId =
    (session.session as { activeOrganizationId?: string | null })
      .activeOrganizationId ?? null;

  if (!activeOrgId || !isOrganizationFeatureEnabled()) {
    redirect("/dashboard");
  }

  let membership;
  try {
    membership = await assertOrgMember({
      userId: session.user.id,
      orgId: activeOrgId,
    });
  } catch {
    redirect("/dashboard");
  }

  // Guests hold no space key,
  // so the file browser isn't usable for them — send them Home.
  if (section === "files") {
    if (membership.role === "guest") {
      redirect("/dashboard");
    }
    return (
      <OrgFilesClient
        orgId={activeOrgId}
        orgName={membership.organization.name}
        role={membership.role}
      />
    );
  }

  // Activity feed (all non-guest members) and Audit Logs (admin nav entry) share
  // the same feed component; the API enforces the non-guest gate.
  if (section === "activity" || section === "audit") {
    return <OrgActivityFeed orgId={activeOrgId} />;
  }

  if (section === "team-spaces") {
    if (membership.role === "guest") {
      redirect("/dashboard");
    }
    return (
      <OrgTeamsClient
        orgId={activeOrgId}
        orgName={membership.organization.name}
        role={membership.role}
      />
    );
  }

  if (section === "requests") {
    return <OrgRequestsClient orgId={activeOrgId} role={membership.role} />;
  }

  const isAdmin =
    membership.role === "owner" || membership.role === "admin";

  // Admin-only sections — block non-admins who deep-link the URL.
  const ADMIN_SECTIONS = new Set(["users", "billing", "analytics", "security"]);
  if (ADMIN_SECTIONS.has(section) && !isAdmin) {
    redirect("/dashboard");
  }

  if (section === "users") {
    return <OrgUsersClient orgId={activeOrgId} role={membership.role} />;
  }
  if (section === "billing") {
    return <OrgBillingClient orgId={activeOrgId} />;
  }
  if (section === "analytics") {
    return <OrgAnalyticsClient orgId={activeOrgId} />;
  }
  if (section === "security") {
    return <OrgSecurityClient orgId={activeOrgId} canManage={isAdmin} />;
  }

  if (section === "people") {
    return <OrgPeopleClient orgId={activeOrgId} />;
  }

  if (section === "shared-with-me") {
    return <OrgSharesClient orgId={activeOrgId} scope="with-me" />;
  }
  if (section === "shared") {
    if (membership.role === "guest") {
      redirect("/dashboard");
    }
    return <OrgSharesClient orgId={activeOrgId} scope="shared" />;
  }

  // Collaboration file views need a space key — guests can't use them.
  if (section === "bin") {
    if (membership.role === "guest") {
      redirect("/dashboard");
    }
    return <OrgBinClient orgId={activeOrgId} />;
  }
  if (section === "recent" || section === "favorites") {
    if (membership.role === "guest") {
      redirect("/dashboard");
    }
    return <OrgObjectList orgId={activeOrgId} scope={section} />;
  }

  if (section === "settings") {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <OrgPageHeader
          title="Settings"
          description="Organization info, verified domains, and workspace controls."
        />
        {isAdmin && <OrgGeneralSettings orgId={activeOrgId} />}
        <OrgSettingsClient orgId={activeOrgId} canAdmin={isAdmin} />
      </div>
    );
  }

  notFound();
}
