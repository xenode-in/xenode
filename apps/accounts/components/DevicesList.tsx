"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  HardDrive,
  Laptop,
  Loader2,
  Monitor,
  Smartphone,
  Tablet,
} from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
} from "@xenode/ui";
import type {
  AccountDevice,
  DeviceKind,
} from "@/lib/device-sessions";

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

function formatDate(value: string) {
  return dateFormatter.format(new Date(value));
}

function DeviceIcon({ kind }: { kind: DeviceKind }) {
  const className = "size-5";
  if (kind === "mobile") return <Smartphone className={className} />;
  if (kind === "tablet") return <Tablet className={className} />;
  if (kind === "desktop") return <Monitor className={className} />;
  return <Laptop className={className} />;
}

function productName(productId: string) {
  if (productId === "drive") return "Drive";
  if (productId === "photos") return "Photos";
  return productId.charAt(0).toUpperCase() + productId.slice(1);
}

function DeviceCard({
  device,
  busy,
  onRevoke,
  productBusy,
  onRevokeProduct,
}: {
  device: AccountDevice;
  busy: boolean;
  onRevoke: (deviceId: string) => Promise<void>;
  productBusy: string | null;
  onRevokeProduct: (sessionId: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(device.isCurrent);
  const activeProducts = [
    ...new Set(
      device.productAccess
        .filter((access) => !access.revokedAt)
        .map((access) => productName(access.productId)),
    ),
  ];

  return (
    <Card className="gap-0 overflow-hidden rounded-xl border-border/80 py-0 shadow-none">
      <div className="grid md:grid-cols-[220px_1fr]">
        <div className="flex gap-4 border-b border-border/70 bg-muted/30 p-5 md:flex-col md:border-r md:border-b-0 md:p-6">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm">
            <DeviceIcon kind={device.kind} />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold">{device.title}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {device.browser}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {activeProducts.map((product) => (
                <Badge
                  key={product}
                  variant="outline"
                  className="bg-background/75"
                >
                  {product}
                </Badge>
              ))}
              {!activeProducts.length ? (
                <Badge variant="outline">Account only</Badge>
              ) : null}
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex items-start justify-between gap-4 p-5 md:p-6">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold">{device.platform}</h3>
                {device.isCurrent ? (
                  <Badge className="gap-1 bg-primary/12 text-primary hover:bg-primary/12">
                    <Check /> This device
                  </Badge>
                ) : device.isActive ? (
                  <Badge
                    variant="secondary"
                    className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                  >
                    Active
                  </Badge>
                ) : (
                  <Badge variant="outline">Signed out</Badge>
                )}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Last used {formatDate(device.lastActiveAt)}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Signed in {formatDate(device.createdAt)}
              </p>
            </div>

            {!device.isCurrent && device.isActive ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Sign out ${device.title}`}
                  >
                    Sign out
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogMedia>
                      <AlertTriangle />
                    </AlertDialogMedia>
                    <AlertDialogTitle>
                      Sign out this device?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      It loses access to your account, Drive and Photos right
                      away. Nothing is deleted.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep signed in</AlertDialogCancel>
                    <AlertDialogAction
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void onRevoke(device.deviceId)}
                    >
                      {busy ? "Signing out…" : "Sign out device"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>

          <div className="border-t border-border/70">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left text-sm font-medium transition hover:bg-muted/45 md:px-6"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              <span>
                {device.productAccess.length
                  ? `Apps used on this device (${device.productAccess.length})`
                  : "No apps used"}
              </span>
              <ChevronDown
                className={`size-4 text-muted-foreground transition-transform ${
                  open ? "rotate-180" : ""
                }`}
              />
            </button>

            {open ? (
              <div className="border-t border-border/70 bg-muted/20 px-5 py-2 md:px-6">
                {device.productAccess.length ? (
                  device.productAccess.map((access) => (
                    <div
                      key={access.sessionId}
                      className="flex items-center gap-3 border-b border-border/60 py-3.5 last:border-b-0"
                    >
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border bg-background">
                        <HardDrive className="size-4 text-muted-foreground" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">
                            Xenode {productName(access.productId)}
                          </span>
                          <Badge
                            variant="outline"
                            className={
                              access.revokedAt
                                ? "text-muted-foreground"
                                : "border-emerald-500/30 text-emerald-700 dark:text-emerald-300"
                            }
                          >
                            {access.revokedAt ? "Signed out" : "Active"}
                          </Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          Opened {formatDate(access.authenticatedAt)}
                        </p>
                      </div>
                      {/* Ends only this product's access; the browser stays signed in to Accounts. */}
                      {!access.revokedAt ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={productBusy !== null}
                          aria-label={`Sign out of Xenode ${productName(access.productId)} on ${device.title}`}
                          onClick={() => void onRevokeProduct(access.sessionId)}
                        >
                          {productBusy === access.sessionId ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : null}
                          Sign out
                        </Button>
                      ) : null}
                    </div>
                  ))
                ) : (
                  <p className="py-4 text-sm text-muted-foreground">
                    This device hasn’t opened Drive or Photos.
                  </p>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function DevicesList({
  initialDevices,
}: {
  initialDevices: AccountDevice[];
}) {
  const [devices, setDevices] = useState(initialDevices);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [productBusy, setProductBusy] = useState<string | null>(null);
  const [everywhereBusy, setEverywhereBusy] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const activeDevices = useMemo(
    () => devices.filter((device) => device.isActive),
    [devices],
  );
  const recentDevices = useMemo(
    () => devices.filter((device) => !device.isActive),
    [devices],
  );

  async function revokeDevice(deviceId: string) {
    setBusy(deviceId);
    setError("");
    const response = await fetch("/api/account/devices", {
      method: "DELETE",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ deviceId }),
    });
    setBusy(null);
    if (!response.ok) {
      setError("We could not sign out that device. Please try again.");
      return;
    }
    setDevices((current) =>
      current.map((device) =>
        device.deviceId === deviceId
          ? {
              ...device,
              isActive: false,
              productAccess: device.productAccess.map((access) => ({
                ...access,
                revokedAt: access.revokedAt ?? new Date().toISOString(),
              })),
            }
          : device,
      ),
    );
  }

  async function revokeProduct(sessionId: string) {
    setProductBusy(sessionId);
    setError("");
    const response = await fetch("/api/product-sessions", {
      method: "DELETE",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    setProductBusy(null);
    if (!response.ok) {
      setError("We could not sign out of that product. Please try again.");
      return;
    }
    const revokedAt = new Date().toISOString();
    setDevices((current) =>
      current.map((device) => ({
        ...device,
        productAccess: device.productAccess.map((access) =>
          access.sessionId === sessionId ? { ...access, revokedAt } : access,
        ),
      })),
    );
  }

  async function signOutEverywhere() {
    setEverywhereBusy(true);
    setError("");
    const response = await fetch("/api/account/sign-out-everywhere", {
      method: "POST",
      credentials: "include",
    });
    if (!response.ok) {
      setEverywhereBusy(false);
      setError("We could not sign out every device. Please try again.");
      return;
    }
    const payload = (await response.json()) as { logoutUrl?: string };
    window.location.assign(payload.logoutUrl ?? "/logout");
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Devices"
        description={`You’re signed in on ${activeDevices.length} ${
          activeDevices.length === 1 ? "device" : "devices"
        }. Sign out any you don’t recognize.`}
      />

      {error ? (
        <div
          className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/8 px-4 py-3 text-sm text-destructive"
          role="alert"
        >
          <AlertTriangle className="size-4" />
          {error}
        </div>
      ) : null}

      <section className="space-y-4" aria-label="Signed-in devices">
        {activeDevices.length ? (
          activeDevices.map((device) => (
            <DeviceCard
              key={device.deviceId}
              device={device}
              busy={busy === device.deviceId}
              onRevoke={revokeDevice}
              productBusy={productBusy}
              onRevokeProduct={revokeProduct}
            />
          ))
        ) : (
          <EmptyState
            icon={Laptop}
            title="No devices to show"
            description="Browsers you sign in with will appear here."
          />
        )}
      </section>

      {recentDevices.length ? (
        <section aria-label="Recent signed-out devices">
          <button
            type="button"
            className="flex w-full items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4 text-left transition hover:bg-muted/45"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((value) => !value)}
          >
            <span>
              <span className="block text-sm font-semibold">
                Signed-out devices
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {recentDevices.length} from the last 28 days
              </span>
            </span>
            <ChevronDown
              className={`size-4 text-muted-foreground transition-transform ${
                showHistory ? "rotate-180" : ""
              }`}
            />
          </button>
          {showHistory ? (
            <div className="mt-4 space-y-4">
              {recentDevices.map((device) => (
                <DeviceCard
                  key={device.deviceId}
                  device={device}
                  busy={busy === device.deviceId}
                  onRevoke={revokeDevice}
                  productBusy={productBusy}
                  onRevokeProduct={revokeProduct}
                />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-4 rounded-xl border border-destructive/20 bg-card p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-medium text-destructive">Sign out everywhere</h2>
          <p className="mt-1.5 max-w-xl text-sm text-muted-foreground">
            Signs you out on every device, including this one. Your files are
            safe. Change your password too if someone else got in.
          </p>
        </div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" className="shrink-0">
              Sign out everywhere
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogMedia>
                <AlertTriangle />
              </AlertDialogMedia>
              <AlertDialogTitle>Sign out every device?</AlertDialogTitle>
              <AlertDialogDescription>
                You’ll need to sign in and enter your Vault password again.
                Nothing is deleted.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={everywhereBusy}
                onClick={() => void signOutEverywhere()}
              >
                {everywhereBusy ? "Signing out…" : "Sign out everywhere"}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </div>
  );
}
