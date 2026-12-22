"use client";

import { VAULT_CLIENT_HEADERS } from "@/lib/vault-protocol";


import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  Laptop,
  Loader2,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import type { CryptoEnvelope } from "@xenode/crypto-core";
import { loadBrowserDeviceArk } from "@/lib/device-vault";
import {
  unlockVaultWithPassword,
  confirmVaultUnlock,
} from "@/lib/password-vault";
import { VaultPasswordForm } from "@/components/VaultPasswordForm";

type VaultResponse = {
  accountId: string;
  vault: {
    deviceEnvelopes: CryptoEnvelope[];
    passwordMode?: "separate";
  } | null;
};

export function VaultUnlockGate({
  accountId,
  accountLabel,
  next,
}: {
  accountId: string;
  accountLabel: string;
  next: string;
}) {
  const [phase, setPhase] = useState<"checking" | "password" | "unlocking" | "migration" | "recovery">(
    "checking",
  );
  const [password, setPassword] = useState("");
  const [trustDevice, setTrustDevice] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const started = useRef(false);

  const continueToProduct = useCallback(() => {
    window.location.replace(next);
  }, [next]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    try { sessionStorage.removeItem("xenode-vault-pw"); } catch { /* retired sign-in secret cache */ }
    void (async () => {
      try {
        const response = await fetch("/api/vault", {
          headers: VAULT_CLIENT_HEADERS,
          credentials: "include",
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Couldn’t load your account. Please try again.");
        const data = (await response.json()) as VaultResponse;
        if (!data.vault || data.accountId !== accountId) {
          throw new Error("Your account isn’t fully set up yet.");
        }
        if (data.vault.passwordMode !== "separate") {
          setPhase("migration");
          return;
        }
        const ark = await loadBrowserDeviceArk(
          accountId,
          data.vault.deviceEnvelopes,
        );
        if (!ark) {
          setPhase("password");
          return;
        }
        await confirmVaultUnlock("trusted-device");
        continueToProduct();
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Couldn’t unlock your files. Please try again.",
        );
        setPhase("password");
      }
    })();
  }, [accountId, continueToProduct]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    if (password.length < 12) {
      setError("Enter your Vault password (at least 12 characters).");
      return;
    }
    setPhase("unlocking");
    setError("");
    try {
      await unlockVaultWithPassword(password, { trustDevice });
      await confirmVaultUnlock("password");
      continueToProduct();
    } catch {
      setError("That Vault password isn’t right. Please try again.");
      setPhase("password");
    }
  }

  const checking = phase === "checking";
  const busy = phase === "unlocking";

  return (
    <main className="auth-wrap">
      <section className="auth-card vault-unlock-card">
        <div className="vault-unlock-icon" aria-hidden="true">
          {checking ? (
            <Loader2 className="onb-spin" size={27} />
          ) : (
            <LockKeyhole size={27} />
          )}
        </div>
        <h1>{checking ? "One moment…" : "Unlock your files"}</h1>
        <p className="lede">
          {checking
            ? "Checking whether this browser is remembered."
            : `You’re signed in as ${accountLabel}. Enter your Vault password to open your files and photos.`}
        </p>

        {checking ? (
          <div className="vault-unlock-checking" role="status">
            <span className="vault-unlock-pulse" />
            Checking this browser…
          </div>
        ) : phase === "migration" || phase === "recovery" ? (
          <VaultPasswordForm migrating={phase === "migration"} initialRecovery={phase === "recovery"} onComplete={continueToProduct} />
        ) : (
          <form className="form" onSubmit={(event) => void unlock(event)}>
            <div className="field">
              <label htmlFor="vault-unlock-password">Vault password</label>
              <div className="input-affix">
                <input
                  id="vault-unlock-password"
                  className="input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  minLength={12}
                  maxLength={128}
                  autoFocus
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  className="input-affix-button"
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((shown) => !shown)}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={trustDevice}
                onChange={(event) => setTrustDevice(event.target.checked)}
              />
              <span>
                <strong className="vault-unlock-trust-title">
                  Remember this browser for 30 days
                </strong>
                <small>
                  Drive and Photos open without asking again. Leave this off on
                  a shared device.
                </small>
              </span>
            </label>

            <button className="button button-block" type="submit" disabled={busy}>
              {busy ? (
                <>
                  <Loader2 className="onb-spin" size={17} />
                  Unlocking…
                </>
              ) : (
                <>
                  <ShieldCheck size={17} />
                  Unlock and continue
                </>
              )}
            </button>
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => { setError(""); setPhase("recovery"); }}>
              Forgot your Vault password?
            </button>
          </form>
        )}

        {error ? (
          <p className="status status-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="vault-unlock-footnote">
          <Laptop size={15} />
          <span>Your Vault password never leaves this device. We can’t see it.</span>
        </div>
        {!checking ? (
          <Link className="back-link" href="/logout">
            Not your account? Sign out
          </Link>
        ) : null}
      </section>
    </main>
  );
}
