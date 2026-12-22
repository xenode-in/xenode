"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  HardDrive,
  Images,
  Laptop,
  LayoutDashboard,
  Link2,
  PieChart,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { getPublicProductOrigin } from "@xenode/config/client";
import { AppShell } from "@xenode/ui";

const LINKS = [
  { label: "Overview", href: "/", icon: LayoutDashboard },
  { label: "Profile", href: "/profile", icon: UserRound },
  { label: "Security", href: "/security", icon: ShieldCheck },
  { label: "Sign-in methods", href: "/linked-accounts", icon: Link2 },
  { label: "Devices", href: "/devices", icon: Laptop },
  { label: "Organizations", href: "/organizations", icon: Building2 },
  { label: "Storage", href: "/usage", icon: PieChart },
];

const PRODUCTS = [
  { label: "Drive", href: `${getPublicProductOrigin("drive")}/dashboard`, icon: HardDrive },
  { label: "Photos", href: `${getPublicProductOrigin("photos")}/library`, icon: Images },
];

export function AccountShell({
  user,
  children,
}: {
  user: { name: string; email: string; image?: string | null };
  children: ReactNode;
}) {
  const pathname = usePathname();
  return (
    <AppShell
      product="Accounts"
      homeHref="/"
      logo={
        <span className="relative size-12 shrink-0 overflow-hidden">
          <Image
            src="/xenode-accounts-logo.png"
            alt=""
            width={112}
            height={75}
            className="absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2"
          />
        </span>
      }
      user={user}
      nav={LINKS.map((link) => ({
        ...link,
        active: link.href === "/" ? pathname === "/" : pathname.startsWith(link.href),
      }))}
      navLabel="Account navigation"
      products={PRODUCTS}
      userMenu={[
        { label: "Profile", href: "/profile", icon: UserRound },
        { label: "Security", href: "/security", icon: ShieldCheck },
      ]}
      linkComponent={Link}
      // The one sign-out flow every product shares: it ends product sessions,
      // the account session and the keys held in this browser.
      onSignOut={() => window.location.assign("/logout")}
    >
      <div className="mx-auto w-full max-w-5xl space-y-8">{children}</div>
    </AppShell>
  );
}
