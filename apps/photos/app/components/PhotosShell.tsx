"use client";

import type { ReactNode } from "react";
import { Album, HardDrive, Images, Search, Trash2, UserRound } from "lucide-react";
import { getPublicProductOrigin } from "@xenode/config/client";
import { AppShell, type AppShellUser } from "@xenode/ui";
import { startPhotosLogout } from "@/lib/logout-client";

export type PhotosView = "timeline" | "albums" | "trash";

const VIEWS = [
  { view: "timeline", label: "Photos", icon: Images },
  { view: "albums", label: "Albums", icon: Album },
  { view: "trash", label: "Trash", icon: Trash2 },
] as const;

const ACCOUNTS_ORIGIN = getPublicProductOrigin("accounts");
const PRODUCTS = [
  { label: "Drive", href: `${getPublicProductOrigin("drive")}/dashboard`, icon: HardDrive },
  { label: "Accounts", href: ACCOUNTS_ORIGIN, icon: UserRound },
];

export function PhotosShell({
  user,
  view,
  onView,
  search,
  onSearch,
  children,
}: {
  user: AppShellUser;
  view: PhotosView;
  onView(view: PhotosView): void;
  search: string;
  onSearch(value: string): void;
  children: ReactNode;
}) {
  return (
    <AppShell
      product="Photos"
      homeHref="/library"
      logo={
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/xenode-photos-logo.svg" alt="" className="size-12 shrink-0 p-1" />
      }
      user={user}
      nav={VIEWS.map((entry) => ({
        label: entry.label,
        icon: entry.icon,
        active: view === entry.view,
        onSelect: () => onView(entry.view),
      }))}
      navLabel="Photos navigation"
      products={PRODUCTS}
      userMenu={[{ label: "Account settings", href: ACCOUNTS_ORIGIN, icon: UserRound }]}
      topbar={
        view === "trash" ? undefined : (
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder={view === "albums" ? "Search albums" : "Search by date, “photo” or “video”"}
              aria-label={view === "albums" ? "Search albums" : "Search photos"}
              className="h-10 w-full rounded-lg border border-border bg-secondary/50 pl-10 pr-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/30"
            />
          </div>
        )
      }
      onSignOut={startPhotosLogout}
    >
      {children}
    </AppShell>
  );
}
