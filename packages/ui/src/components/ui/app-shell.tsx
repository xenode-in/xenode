"use client";

import * as React from "react";
import {
  ChevronRight,
  LayoutGrid,
  LogOut,
  Menu,
  Monitor,
  Moon,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";

import { cn } from "../../lib/cn";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "./alert-dialog";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

export interface AppShellNavItem {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  /** A page of this app. Give either this or `onSelect`. */
  href?: string;
  /** Switches a view without navigating. */
  onSelect?: () => void;
}

export interface AppShellProduct {
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface AppShellUser {
  name: string;
  email: string;
  image?: string | null;
}

type LinkComponent = React.ElementType<{
  href: string;
  className?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}>;

export interface AppShellProps {
  /** Shown beside the logo, e.g. "Accounts". */
  product: string;
  homeHref: string;
  logo: React.ReactNode;
  user: AppShellUser;
  nav: AppShellNavItem[];
  navLabel: string;
  /** Other Xenode apps, for the switcher. */
  products: AppShellProduct[];
  /** Links in the user menu, above "Sign out". */
  userMenu?: Array<{ label: string; href: string; icon: LucideIcon }>;
  /** Fills the topbar, usually a search box. */
  topbar?: React.ReactNode;
  /** Shown above the user at the bottom of the sidebar. */
  sidebarFooter?: React.ReactNode;
  /** The app's router link; plain anchors otherwise. */
  linkComponent?: LinkComponent;
  onSignOut: () => void | Promise<void>;
  children: React.ReactNode;
}

function initialsOf(user: AppShellUser): string {
  const words = (user.name || user.email).trim().split(/\s+/u);
  return words
    .map((word) => word.charAt(0))
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** The layout every Xenode product shares: sidebar, topbar and account menu. */
export function AppShell({
  product,
  homeHref,
  logo,
  user,
  nav,
  navLabel,
  products,
  userMenu = [],
  topbar,
  sidebarFooter,
  linkComponent: Link = "a",
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [signOutOpen, setSignOutOpen] = React.useState(false);
  const displayName = user.name || user.email;

  const brand = (
    <Link
      href={homeHref}
      className="flex items-center gap-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {logo}
      <span className="font-brand text-3xl italic text-sidebar-foreground">{product}</span>
    </Link>
  );
  const navigation = (
    <SidebarNav
      items={nav}
      label={navLabel}
      Link={Link}
      onNavigate={() => setMobileOpen(false)}
    />
  );
  const avatar = (className: string, fallback: string) => (
    <Avatar className={className}>
      {user.image ? <AvatarImage src={user.image} alt="" /> : null}
      <AvatarFallback className={cn("text-xs", fallback)}>{initialsOf(user)}</AvatarFallback>
    </Avatar>
  );

  return (
    <div className="flex min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} onConfirm={onSignOut} />

      <aside className="sticky left-0 top-0 hidden h-dvh w-[260px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <div className="border-b border-sidebar-border px-6 py-5">{brand}</div>
        <div className="flex-1 overflow-y-auto py-4">{navigation}</div>
        {sidebarFooter ? <div className="px-3 pb-4">{sidebarFooter}</div> : null}
        <div className="flex items-center gap-3 border-t border-sidebar-border p-4">
          {avatar("size-8", "bg-sidebar-primary/20 text-sidebar-primary")}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-sidebar-foreground">{displayName}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 border-b border-border bg-background/80 backdrop-blur-xl">
          <div className="flex h-17 w-full items-center gap-2 px-4 sm:gap-4 lg:px-8">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Open menu"
                  className="text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
                >
                  <Menu className="size-5" />
                </Button>
              </SheetTrigger>
              <SheetContent
                side="left"
                className="w-[280px] gap-0 border-sidebar-border bg-sidebar p-0"
              >
                <SheetTitle className="sr-only">{product} menu</SheetTitle>
                <SheetDescription className="sr-only">{navLabel}</SheetDescription>
                <div className="border-b border-sidebar-border px-6 py-5">{brand}</div>
                <div className="flex-1 overflow-y-auto py-4">{navigation}</div>
                {sidebarFooter ? <div className="px-3 pb-4">{sidebarFooter}</div> : null}
              </SheetContent>
            </Sheet>

            <div className="min-w-0 max-w-xl flex-1">
              {topbar ?? (
                <span className="font-brand text-2xl italic lg:hidden">{product}</span>
              )}
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-1">
              <ThemeMenu />
              <ProductMenu products={products} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    aria-label="Account menu"
                    className="flex items-center gap-2 px-2 hover:bg-accent"
                  >
                    {avatar("size-7", "bg-primary/20 text-primary")}
                    <span className="hidden max-w-32 truncate text-sm text-foreground/80 sm:inline">
                      {displayName}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <div className="px-3 py-2">
                    <p className="truncate text-sm font-medium">{displayName}</p>
                    <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  </div>
                  <DropdownMenuSeparator />
                  {userMenu.map(({ label, href, icon: Icon }) => (
                    <DropdownMenuItem key={href} asChild className="cursor-pointer">
                      <Link href={href}>
                        <Icon /> {label}
                      </Link>
                    </DropdownMenuItem>
                  ))}
                  {userMenu.length ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem
                    variant="destructive"
                    className="cursor-pointer"
                    onSelect={() => setSignOutOpen(true)}
                  >
                    <LogOut /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 p-4 outline-none lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}

function SidebarNav({
  items,
  label,
  Link,
  onNavigate,
}: {
  items: AppShellNavItem[];
  label: string;
  Link: LinkComponent;
  onNavigate: () => void;
}) {
  return (
    <nav className="flex flex-col gap-1 px-3" aria-label={label}>
      {items.map(({ label: text, icon: Icon, active, href, onSelect }) => {
        const className = cn(
          "group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground",
        );
        const content = (
          <>
            <Icon className="size-4" />
            {text}
            {active ? <ChevronRight className="ml-auto size-3 text-primary/60" /> : null}
          </>
        );
        return href ? (
          <Link
            key={text}
            href={href}
            className={className}
            onClick={onNavigate}
            {...(active ? { "aria-current": "page" as const } : {})}
          >
            {content}
          </Link>
        ) : (
          <button
            key={text}
            type="button"
            className={className}
            aria-current={active ? "page" : undefined}
            onClick={() => {
              onSelect?.();
              onNavigate();
            }}
          >
            {content}
          </button>
        );
      })}
    </nav>
  );
}

function ProductMenu({ products }: { products: AppShellProduct[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Xenode apps"
          className="text-muted-foreground hover:text-foreground"
        >
          <LayoutGrid className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Xenode apps
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {products.map(({ label, href, icon: Icon }) => (
          <DropdownMenuItem key={href} asChild className="cursor-pointer">
            <a href={href}>
              <Icon /> {label}
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const THEMES = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

export function ThemeMenu() {
  const { setTheme } = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Change appearance"
          className="relative size-9 rounded-md border border-border/50 bg-background/50"
        >
          <Sun className="size-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute size-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Appearance
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {THEMES.map(({ value, label, icon: Icon }) => (
          <DropdownMenuItem
            key={value}
            className="cursor-pointer"
            onSelect={() => setTheme(value)}
          >
            <Icon /> {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SignOutDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void | Promise<void>;
}) {
  const [busy, setBusy] = React.useState(false);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <div className="mb-1 flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive/10">
              <LogOut className="size-5 text-destructive" />
            </div>
            <AlertDialogTitle className="text-lg">Sign out of Xenode?</AlertDialogTitle>
          </div>
          <AlertDialogDescription className="text-sm text-muted-foreground">
            You’ll need to sign back in to access your files and photos.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <p className="rounded-lg border border-border bg-muted/30 p-4 text-xs leading-5 text-muted-foreground">
          This signs you out of Drive, Photos, and Xenode Accounts in this
          browser. Other devices stay signed in.
        </p>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void Promise.resolve(onConfirm()).catch(() => setBusy(false));
            }}
          >
            {busy ? "Signing out…" : "Sign out"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
