import { getServerProductOrigin } from "@xenode/config";
import Link from "next/link";
import {
  Building2,
  ChevronRight,
  HardDrive,
  Images,
  Laptop,
  Link2,
  PieChart,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { Button, PageHeader, Progress, Section } from "@xenode/ui";
import { AccountShell } from "@/components/AccountShell";
import { loadOrganizations, loadProfile, loadUsage } from "@/lib/hub-data";
import { bytesLabel, usagePercent } from "@/lib/presentation";
import { requireUnlockedAccountsPageSession } from "@/lib/session";

const SETTINGS = [
  { title: "Profile", href: "/profile", description: "Your name, username and picture", icon: UserRound },
  { title: "Security", href: "/security", description: "Passwords, passkeys and two-step sign-in", icon: ShieldCheck },
  { title: "Sign-in methods", href: "/linked-accounts", description: "Sign in with Google or GitHub", icon: Link2 },
  { title: "Devices", href: "/devices", description: "See where you’re signed in", icon: Laptop },
  { title: "Organizations", href: "/organizations", description: "Teams you belong to", icon: Building2 },
  { title: "Storage", href: "/usage", description: "Your plan and space used", icon: PieChart },
] as const;

export default async function AccountsHome() {
  const session = await requireUnlockedAccountsPageSession("/");
  const [profile, organizations, usage] = await Promise.all([
    loadProfile(session.user.id),
    loadOrganizations(session.user.id),
    loadUsage(session.user.id),
  ]);
  const percent = usagePercent(usage.storageBytes, usage.storageLimitBytes);
  const firstName = (profile.name || session.user.name || "").trim().split(/\s+/u)[0];
  const twoFactor = session.user.twoFactorEnabled === true;
  const apps = [
    { name: "Drive", description: "Files and documents", icon: HardDrive, href: `${getServerProductOrigin("drive")}/dashboard` },
    { name: "Photos", description: "Photos and videos", icon: Images, href: `${getServerProductOrigin("photos")}/library` },
  ];

  return (
    <AccountShell user={session.user}>
      <PageHeader
        title={firstName ? `Welcome back, ${firstName}` : "Welcome back"}
        description="One account for everything in Xenode. Only you can open your files and photos."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        {apps.map(({ name, description, icon: Icon, href }) => (
          <a
            key={name}
            href={href}
            className="group flex items-center gap-4 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/40"
          >
            <span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Open {name}</span>
              <span className="block text-sm text-muted-foreground">{description}</span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </a>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Section
          title="Storage"
          icon={PieChart}
          action={
            <Button variant="ghost" size="sm" asChild>
              <Link href="/usage">Details</Link>
            </Button>
          }
        >
          <p className="text-2xl font-semibold">{bytesLabel(usage.storageBytes)}</p>
          <p className="mb-3 mt-0.5 text-sm text-muted-foreground">
            {usage.storageLimitBytes == null
              ? "used, with no limit"
              : `used of ${bytesLabel(usage.storageLimitBytes)}`}
          </p>
          {usage.storageLimitBytes == null ? null : (
            <Progress value={percent} aria-label={`${percent}% of storage used`} />
          )}
        </Section>
        <Section
          title="Security"
          icon={ShieldCheck}
          action={
            <Button variant={twoFactor ? "ghost" : "default"} size="sm" asChild>
              <Link href="/security">{twoFactor ? "Review" : "Turn on"}</Link>
            </Button>
          }
        >
          <p className="font-medium">
            Two-step sign-in is {twoFactor ? "on" : "off"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {twoFactor
              ? "A code from your phone is needed when you sign in with a password."
              : "Add a code from your phone, so a stolen password isn’t enough to sign in."}
          </p>
        </Section>
      </div>

      <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {SETTINGS.map(({ title, href, description, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-accent/40"
          >
            <Icon className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {href === "/organizations" && organizations.length
                  ? organizations.map((organization) => organization.name).join(", ")
                  : description}
              </span>
            </span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </Link>
        ))}
      </div>
    </AccountShell>
  );
}
