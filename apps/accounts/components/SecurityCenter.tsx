"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "react-qr-code";
import {
  Check,
  Copy,
  Fingerprint,
  KeyRound,
  Loader2,
  LockKeyhole,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Section,
} from "@xenode/ui";
import { connectedDateLabel } from "@/lib/presentation";
import { authClient } from "@/lib/auth-client";
import { enrollAccountPasskey } from "@/lib/account-passkeys";
import { DeleteAccount } from "@/components/security/DeleteAccount";
import { PasswordChangeDialog } from "@/components/security/PasswordChangeDialog";
import { PromptDialog, type PromptOptions } from "@/components/security/PromptDialog";

type PasskeyItem = {
  id: string;
  name: string;
  credentialId: string;
  createdAt: string;
};
type LegacyPasskey = {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
};

export function SecurityCenter({
  accountId,
  email,
  hasCredential,
  twoFactorEnabled,
  initialPasskeys,
  initialLegacy,
}: {
  accountId: string;
  email: string;
  hasCredential: boolean;
  twoFactorEnabled: boolean;
  initialPasskeys: PasskeyItem[];
  initialLegacy: LegacyPasskey[];
}) {
  const router = useRouter();
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>(initialPasskeys);
  const [legacy, setLegacy] = useState<LegacyPasskey[]>(initialLegacy);
  const [passkeyOpen, setPasskeyOpen] = useState(false);
  const [passkeyName, setPasskeyName] = useState("My passkey");
  const [passkeyPassword, setPasskeyPassword] = useState("");
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [twoFactorOpen, setTwoFactorOpen] = useState(false);
  const [twoFactorPassword, setTwoFactorPassword] = useState("");
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [twoFactorBusy, setTwoFactorBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState(false);
  const [prompt, setPrompt] = useState<PromptOptions | null>(null);

  const totpSecret = useMemo(() => {
    try {
      return totpUri ? new URL(totpUri).searchParams.get("secret") ?? "" : "";
    } catch {
      return "";
    }
  }, [totpUri]);

  async function loadPasskeys() {
    const response = await fetch("/api/account/passkeys", {
      credentials: "include",
      cache: "no-store",
    });
    if (response.ok) {
      const payload = (await response.json()) as {
        passkeys: PasskeyItem[];
        legacy: LegacyPasskey[];
      };
      setPasskeys(payload.passkeys);
      setLegacy(payload.legacy);
    }
  }

  async function addPasskey(event: React.FormEvent) {
    event.preventDefault();
    setPasskeyBusy(true);
    setError(false);
    setStatus("");
    try {
      await enrollAccountPasskey({
        password: passkeyPassword,
        name: passkeyName,
      });
      setPasskeyOpen(false);
      setPasskeyPassword("");
      setStatus("Passkey added. You can now sign in and unlock your files with it.");
      await loadPasskeys();
    } catch (addError) {
      setError(true);
      setStatus(
        addError instanceof Error ? addError.message : "Could not add passkey.",
      );
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function removePasskey(id: string) {
    setPasskeyBusy(true);
    setStatus("");
    const response = await fetch(
      `/api/account/passkeys?id=${encodeURIComponent(id)}`,
      { method: "DELETE", credentials: "include" },
    );
    setPasskeyBusy(false);
    if (!response.ok) {
      setError(true);
      setStatus("Could not remove that passkey.");
      return;
    }
    done("Passkey removed.");
    await loadPasskeys();
  }

  function done(message: string) {
    setError(false);
    setStatus(message);
  }

  function renamePasskey(passkey: PasskeyItem) {
    setPrompt({
      title: "Rename passkey",
      description: "Pick a name that reminds you which device it’s on.",
      label: "Name",
      confirmLabel: "Save",
      initialValue: passkey.name,
      maxLength: 64,
      onSubmit: async (value) => {
        const name = value.trim();
        if (name === passkey.name) return null;
        const result = await authClient.passkey.updatePasskey({ id: passkey.id, name });
        if (result.error) return result.error.message ?? "Could not rename that passkey.";
        done("Passkey renamed.");
        await loadPasskeys();
        return null;
      },
    });
  }

  async function removeLegacyPasskey(id: string) {
    const response = await fetch(
      `/api/vault/passkeys?credentialId=${encodeURIComponent(id)}`,
      { method: "DELETE", credentials: "include" },
    );
    if (!response.ok) {
      setError(true);
      setStatus("Could not remove that passkey.");
      return;
    }
    done("Passkey removed.");
    await loadPasskeys();
  }

  async function beginTwoFactor(event: React.FormEvent) {
    event.preventDefault();
    setTwoFactorBusy(true);
    setError(false);
    setStatus("");
    const result = await authClient.twoFactor.enable({
      password: twoFactorPassword,
      issuer: "Xenode Accounts",
    });
    setTwoFactorBusy(false);
    if (result.error || !result.data || result.data.method !== "totp") {
      setError(true);
      setStatus(result.error?.message ?? "Could not start the setup.");
      return;
    }
    setTotpUri(result.data.totpURI);
    setBackupCodes(result.data.backupCodes);
  }

  async function verifyEnrollment(event: React.FormEvent) {
    event.preventDefault();
    setTwoFactorBusy(true);
    const result = await authClient.twoFactor.verifyTotp({
      code: totpCode.trim(),
    });
    setTwoFactorBusy(false);
    if (result.error) {
      setError(true);
      setStatus(result.error.message ?? "That code is not valid.");
      return;
    }
    setStatus("Two-step sign-in is on.");
    setTwoFactorOpen(false);
    setTwoFactorPassword("");
    setTotpUri("");
    setTotpCode("");
    router.refresh();
  }

  function disableTwoFactor() {
    setPrompt({
      title: "Turn off two-step sign-in?",
      description: "Anyone with your password could then sign in. Enter your sign-in password to continue.",
      label: "Sign-in password",
      confirmLabel: "Turn off",
      password: true,
      destructive: true,
      onSubmit: async (password) => {
        const result = await authClient.twoFactor.disable({ password });
        if (result.error) return result.error.message ?? "Could not turn it off.";
        await fetch("/api/account/two-factor/trusted", {
          method: "DELETE",
          credentials: "include",
        }).catch(() => undefined);
        done("Two-step sign-in is off.");
        router.refresh();
        return null;
      },
    });
  }

  function regenerateBackupCodes() {
    setPrompt({
      title: "Get new backup codes",
      description: "Your old codes will stop working. Enter your sign-in password to continue.",
      label: "Sign-in password",
      confirmLabel: "Get new codes",
      password: true,
      onSubmit: async (password) => {
        const result = await authClient.twoFactor.generateBackupCodes({ password });
        if (result.error || !result.data) {
          return result.error?.message ?? "Could not replace your backup codes.";
        }
        setBackupCodes(result.data.backupCodes);
        setTotpUri("");
        setTwoFactorOpen(true);
        return null;
      },
    });
  }

  return (
    <div className="space-y-6">
      {prompt ? <PromptDialog options={prompt} onClose={() => setPrompt(null)} /> : null}
      {status ? (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            error
              ? "border-destructive/30 bg-destructive/5 text-destructive"
              : "border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300"
          }`}
          role="status"
        >
          {status}
        </div>
      ) : null}

      <Section
        title="Passwords"
        icon={LockKeyhole}
        description="You have two. One signs you in. The other, your Vault password, unlocks your files and never leaves your device."
      >
        <div className="divide-y divide-border border-t border-border">
          <SettingRow title="Sign-in password" description="Used with your email to sign in.">
            <PasswordChangeDialog
              accountId={accountId}
              email={email}
              hasCredential={hasCredential}
              onStatus={(message, isError) => {
                setStatus(message);
                setError(isError);
              }}
            />
          </SettingRow>
          <SettingRow
            title="Vault password"
            description="Unlocks your encrypted files. We can’t see it or reset it for you."
          >
            <Button variant="outline" asChild>
              <a href="/security/vault">Change password</a>
            </Button>
          </SettingRow>
        </div>
      </Section>

      <Section
        title="Two-step sign-in"
        icon={ShieldCheck}
        description="After your password, also enter a code from an app on your phone. A stolen password alone won’t be enough."
        action={
          <div className="flex items-center gap-3">
            <Badge variant={twoFactorEnabled ? "default" : "secondary"}>
              {twoFactorEnabled ? "On" : "Off"}
            </Badge>
            {twoFactorEnabled ? (
              <Button variant="outline" onClick={disableTwoFactor}>Turn off</Button>
            ) : (
              <Button onClick={() => setTwoFactorOpen(true)}>Turn on</Button>
            )}
          </div>
        }
      >
        {twoFactorEnabled ? (
          <div className="border-t border-border">
            <SettingRow
              title="Backup codes"
              description="Let you sign in if you lose your phone."
            >
              <Button variant="outline" onClick={regenerateBackupCodes}>
                <RefreshCw /> Get new codes
              </Button>
            </SettingRow>
          </div>
        ) : null}
      </Section>

      <Section
        title="Passkeys"
        icon={Fingerprint}
        description="Sign in and unlock your files with your fingerprint, face or device PIN. No password to type."
        action={
          <Button variant="outline" onClick={() => setPasskeyOpen(true)}>
            <Plus /> Add passkey
          </Button>
        }
      >
        {passkeys.length || legacy.length ? (
          <div className="divide-y divide-border border-t border-border">
            {passkeys.map((passkey) => (
              <SettingRow
                key={passkey.id}
                title={passkey.name}
                description={`Added ${connectedDateLabel(passkey.createdAt)}`}
              >
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={passkeyBusy}
                    aria-label={`Rename ${passkey.name}`}
                    onClick={() => renamePasskey(passkey)}
                  >
                    Rename
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={passkeyBusy}
                    aria-label={`Remove ${passkey.name}`}
                    onClick={() => void removePasskey(passkey.id)}
                  >
                    <Trash2 /> Remove
                  </Button>
                </div>
              </SettingRow>
            ))}
            {legacy.map((item) => (
              <SettingRow
                key={item.id}
                title={item.name}
                description="Older passkey: unlocks files but can’t sign you in"
              >
                <Button size="sm" variant="ghost" onClick={() => void removeLegacyPasskey(item.id)}>
                  <Trash2 /> Remove
                </Button>
              </SettingRow>
            ))}
          </div>
        ) : null}
      </Section>

      <DeleteAccount email={email} />

      <Dialog open={passkeyOpen} onOpenChange={setPasskeyOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add a passkey</DialogTitle>
            <DialogDescription>
              Enter your Vault password once, so the passkey can unlock your
              files too. It stays on this device.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={addPasskey}>
            <div className="grid gap-2">
              <Label htmlFor="passkey-name">Passkey name</Label>
              <Input
                id="passkey-name"
                value={passkeyName}
                maxLength={64}
                onChange={(event) => setPasskeyName(event.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="passkey-password">Vault password</Label>
              <Input
                id="passkey-password"
                type="password"
                autoComplete="current-password"
                minLength={12}
                value={passkeyPassword}
                onChange={(event) => setPasskeyPassword(event.target.value)}
              />
            </div>
            <Button
              className="w-full"
              disabled={passkeyBusy || passkeyPassword.length < 12}
            >
              {passkeyBusy ? <Loader2 className="animate-spin" /> : <Fingerprint />}
              {passkeyBusy ? "Adding passkey…" : "Continue with this device"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={twoFactorOpen}
        onOpenChange={(open) => {
          setTwoFactorOpen(open);
          if (!open) {
            setTotpUri("");
            setTotpCode("");
            setTwoFactorPassword("");
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {totpUri
                ? "Connect your authenticator app"
                : backupCodes.length
                  ? "New backup codes"
                  : "Turn on two-step sign-in"}
            </DialogTitle>
            <DialogDescription>
              {totpUri
                ? "Scan this with an app such as Google Authenticator, save the backup codes, then enter the 6-digit code it shows."
                : backupCodes.length
                  ? "Save these somewhere safe now. Each one works once."
                  : "First, confirm it’s you."}
            </DialogDescription>
          </DialogHeader>
          {backupCodes.length && !totpUri ? (
            <BackupCodes codes={backupCodes} />
          ) : totpUri ? (
            <form className="space-y-4" onSubmit={verifyEnrollment}>
              <div className="mx-auto w-fit rounded-2xl bg-white p-4">
                <QRCode value={totpUri} size={184} />
              </div>
              <div className="rounded-xl bg-muted p-3 text-center font-mono text-xs break-all">
                {totpSecret}
              </div>
              <BackupCodes codes={backupCodes} compact />
              <Input
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value)}
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Authenticator code"
                placeholder="000000"
                className="text-center text-lg tracking-[0.22em]"
                minLength={6}
                required
              />
              <Button className="w-full" disabled={twoFactorBusy}>
                {twoFactorBusy ? <Loader2 className="animate-spin" /> : <Check />}
                Turn on
              </Button>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={beginTwoFactor}>
              <div className="grid gap-2">
                <Label htmlFor="two-factor-password">Sign-in password</Label>
                <Input
                  id="two-factor-password"
                  type="password"
                  autoComplete="current-password"
                  minLength={12}
                  value={twoFactorPassword}
                  onChange={(event) => setTwoFactorPassword(event.target.value)}
                />
              </div>
              <Button
                className="w-full"
                disabled={twoFactorBusy || twoFactorPassword.length < 12}
              >
                {twoFactorBusy ? <Loader2 className="animate-spin" /> : <KeyRound />}
                Continue
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-4 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      {children}
    </div>
  );
}

function BackupCodes({
  codes,
  compact = false,
}: {
  codes: string[];
  compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className={compact ? "rounded-xl border p-3" : "space-y-4"}>
      <div className="grid grid-cols-2 gap-2 font-mono text-xs">
        {codes.map((code) => (
          <span key={code} className="rounded-md bg-muted px-2 py-1.5 text-center">
            {code}
          </span>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3 w-full"
        onClick={() => {
          void navigator.clipboard.writeText(codes.join("\n"));
          setCopied(true);
        }}
      >
        {copied ? <Check /> : <Copy />}
        {copied ? "Copied" : "Copy backup codes"}
      </Button>
    </div>
  );
}
