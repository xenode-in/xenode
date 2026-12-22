"use client";

import { useState } from "react";
import { Github } from "lucide-react";
import { Button } from "@xenode/ui";
import { connectedDateLabel } from "@/lib/presentation";

type ProviderId = "google" | "github";
type LinkedAccount = {
  id: string;
  accountId: string;
  providerId: string;
  scopes: string[];
  createdAt: string;
};

const PROVIDERS: Array<{ id: ProviderId; name: string }> = [
  { id: "google", name: "Google" },
  { id: "github", name: "GitHub" },
];

export function LinkedAccounts({
  configured,
  hasCredential,
  initialAccounts,
}: {
  configured: Record<ProviderId, boolean>;
  hasCredential: boolean;
  initialAccounts: LinkedAccount[];
}) {
  const [accounts, setAccounts] = useState(initialAccounts);
  const [busy, setBusy] = useState<ProviderId | null>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);

  async function load() {
    const response = await fetch("/api/auth/list-accounts", {
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      setError(true);
      setStatus("Could not load sign-in methods.");
      return;
    }
    const payload = (await response.json()) as LinkedAccount[];
    setAccounts(payload.filter((account) => account.providerId !== "credential"));
  }

  async function connect(provider: ProviderId) {
    setBusy(provider);
    setError(false);
    const response = await fetch("/api/auth/link-social", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider,
        callbackURL: `${window.location.origin}/linked-accounts?linked=${provider}`,
        errorCallbackURL: `${window.location.origin}/linked-accounts?error=${provider}`,
        disableRedirect: true,
      }),
    });
    const payload = (await response.json().catch(() => null)) as {
      url?: string;
    } | null;
    if (!response.ok || !payload?.url) {
      setBusy(null);
      setError(true);
      setStatus(`Could not connect ${provider === "google" ? "Google" : "GitHub"}.`);
      return;
    }
    window.location.assign(payload.url);
  }

  async function disconnect(provider: ProviderId, accountId: string) {
    const remainingMethods =
      accounts.filter((account) => account.providerId !== provider).length +
      (hasCredential ? 1 : 0);
    if (remainingMethods === 0) {
      setError(true);
      setStatus("Add another sign-in method before disconnecting this one.");
      return;
    }
    setBusy(provider);
    setError(false);
    const response = await fetch("/api/auth/unlink-account", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ providerId: provider, accountId }),
    });
    setBusy(null);
    if (!response.ok) {
      setError(true);
      setStatus("That sign-in method could not be disconnected.");
      return;
    }
    setStatus(`${provider === "google" ? "Google" : "GitHub"} disconnected.`);
    await load();
  }

  return (
    <div className="space-y-4">
      {status ? (
        <p
          className={`rounded-xl border px-4 py-3 text-sm ${
            error
              ? "border-destructive/30 bg-destructive/5 text-destructive"
              : "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300"
          }`}
          role="status"
        >
          {status}
        </p>
      ) : null}
      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {PROVIDERS.map(({ id, name }) => {
          const linked = accounts.find((account) => account.providerId === id);
          return (
            <li key={id} className="flex flex-wrap items-center gap-4 px-5 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border bg-background">
                <ProviderLogo id={id} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{name}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {linked
                    ? `Connected ${connectedDateLabel(linked.createdAt)}`
                    : configured[id]
                      ? "Not connected"
                      : "Not available yet"}
                </p>
              </div>
              {linked ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy !== null}
                  aria-label={`Disconnect ${name}`}
                  onClick={() => void disconnect(id, linked.accountId)}
                >
                  Disconnect
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={busy !== null || !configured[id]}
                  aria-label={`Connect ${name}`}
                  onClick={() => void connect(id)}
                >
                  {busy === id ? "Opening…" : "Connect"}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProviderLogo({ id }: { id: ProviderId }) {
  return id === "google" ? (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.600-.2-2.300H12v4.400h6.500a5.500 5.500 0 0 1-2.400 3.600v3h3.900c2.200-2.100 3.500-5.100 3.500-8.700Z" />
      <path fill="#34A853" d="M12 24c3.200 0 6-1.100 8-2.900l-3.900-3c-1.100.7-2.500 1.200-4.100 1.200-3.100 0-5.800-2.100-6.700-5H1.300v3.100A12 12 0 0 0 12 24Z" />
      <path fill="#FBBC05" d="M5.300 14.300a7.200 7.200 0 0 1 0-4.600V6.600H1.300a12 12 0 0 0 0 10.800l4-3.100Z" />
      <path fill="#EA4335" d="M12 4.800c1.800 0 3.300.6 4.600 1.800l3.400-3.400A12 12 0 0 0 1.300 6.600l4 3.100c.9-2.900 3.600-4.900 6.700-4.900Z" />
    </svg>
  ) : (
    <Github className="size-5" />
  );
}
