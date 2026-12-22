"use client";

import { VAULT_CLIENT_HEADERS } from "@/lib/vault-protocol";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  derivePasswordWrappingKey,
  deriveRecoveryKeyFromMnemonic,
  importProductKey,
  openEnvelope,
  openEnvelopeWithKey,
  openKeyWithKemKey,
  importKemPrivateKey,
  encodeKemPublicKey,
  type Argon2idParams,
  type CryptoEnvelope,
} from "@xenode/crypto-core";
import { cacheAccountRootKey, loadCachedAccountRootKey } from "@/lib/ark-cache";
import { FIRST_PARTY_CLIENTS } from "@xenode/identity-core";
import {
  encodeHandoffDestination,
  parseHandoffDestination,
  sealProductSpaceKey,
  sealProductKeyBundle,
  type HandoffBinding,
  type HandoffDestination,
} from "@xenode/key-handoff";
import { Fingerprint, LockKeyhole, ShieldCheck } from "lucide-react";
import { deriveArgon2id } from "@/lib/argon2";
import { enrollBrowserDevice, loadBrowserDeviceArk } from "@/lib/device-vault";
import { unlockArkWithPasskey } from "@/lib/passkey-vault";

type VaultEnvelope = CryptoEnvelope & { kdfParams: Argon2idParams };
type VaultResponse = {
  accountId: string;
  vault: {
    vaultRevision: number;
    passwordMode?: "separate";
    passwordEnvelope?: VaultEnvelope | null;
    recoveryEnvelope: CryptoEnvelope;
    deviceEnvelopes: CryptoEnvelope[];
    sharingPublicKey: string;
    wrappedSharingPrivateKey: CryptoEnvelope;
  } | null;
};
type ProductKeyResponse = {
  key: {
    spaceId: string;
    productId: string;
    memberAccountId: string;
    keyVersion: number;
    algorithm: "AES-256-GCM" | "X25519-MLKEM1024-A256GCM";
    ciphertext: string;
    iv?: string;
    aadVersion: 1;
    status: "active" | "retired" | "revoked";
    createdAt: string;
  };
};

const destinationStorageKey = (transactionId: string) =>
  `xenode:handoff-destination:${transactionId}`;

/**
 * The destination key and one-time secret arrive only in the URL fragment.
 * Move them to this tab's session storage and drop them from the address, so
 * they survive a sign-in detour but stay out of history and later `next` URLs.
 */
function captureDestination(transactionId: string): HandoffDestination {
  const key = destinationStorageKey(transactionId);
  const fromUrl = parseHandoffDestination(window.location.hash);
  if (fromUrl) {
    window.sessionStorage.setItem(key, encodeHandoffDestination(fromUrl));
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
    return fromUrl;
  }
  const stored = parseHandoffDestination(window.sessionStorage.getItem(key) ?? "");
  if (!stored) throw new Error("This unlock link is incomplete. Start again from Drive or Photos.");
  return stored;
}

function parseBrokerRequest(): {
  binding: HandoffBinding;
  mode: "popup" | "iframe" | "redirect";
  returnPath: string;
} {
  const params = new URLSearchParams(window.location.search);
  const names = [
    "transactionId",
    "accountId",
    "clientId",
    "productId",
    "spaceId",
    "destinationOrigin",
    "state",
    "nonce",
  ] as const;
  const binding = Object.fromEntries(
    names.map((name) => [name, params.get(name) ?? ""]),
  ) as unknown as HandoffBinding;
  const client = FIRST_PARTY_CLIENTS.find(
    (candidate) => candidate.clientId === binding.clientId,
  );
  let destinationOrigin = "";
  try {
    destinationOrigin = new URL(binding.destinationOrigin).origin;
  } catch {
    throw new Error("This unlock link isn’t valid. Start again from Drive or Photos.");
  }
  if (
    !client ||
    client.productId !== binding.productId ||
    destinationOrigin !== binding.destinationOrigin ||
    !/^[A-Za-z0-9_-]{16,128}$/u.test(binding.transactionId) ||
    !binding.accountId ||
    !binding.spaceId ||
    binding.state.length < 16 ||
    binding.nonce.length < 16
  ) {
    throw new Error("This unlock link isn’t valid. Start again from Drive or Photos.");
  }
  // Redirect transport: a same-origin return path. Reject anything that could
  // resolve off the destination origin (protocol-relative, absolute URLs).
  const requestedMode = params.get("mode");
  const mode =
    requestedMode === "redirect"
      ? "redirect"
      : requestedMode === "iframe"
        ? "iframe"
        : "popup";
  const requestedReturn = params.get("returnPath") ?? "/";
  const returnPath = /^\/(?!\/)/u.test(requestedReturn) ? requestedReturn : "/";
  return {
    binding,
    mode,
    returnPath,
  };
}

/** Build the same-origin URL to return to after a redirect handoff (or null if unsafe). */
function buildReturnUrl(
  binding: HandoffBinding,
  returnPath: string,
): string | null {
  try {
    const target = new URL(returnPath || "/", binding.destinationOrigin);
    if (target.origin !== binding.destinationOrigin) return null;
    target.hash = `xenode-handoff=${encodeURIComponent(
      binding.transactionId,
    )}&xenode-state=${encodeURIComponent(binding.state)}`;
    return target.toString();
  } catch {
    return null;
  }
}

async function responseJson<T>(response: Response): Promise<T> {
  const payload = (await response.json().catch(() => ({}))) as T & {
    error?: string;
  };
  if (!response.ok) throw new Error(payload.error ?? "Couldn’t unlock. Please try again.");
  return payload;
}

export default function KeyHandoffBrokerPage() {
  const [password, setPassword] = useState("");
  const [recoveryPhrase, setRecoveryPhrase] = useState("");
  const [hasPassword, setHasPassword] = useState(true);
  const [useRecovery, setUseRecovery] = useState(false);
  const [remember, setRemember] = useState(false);
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [delivered, setDelivered] = useState(false);
  const [busy, setBusy] = useState(false);

  function fail(error: unknown, fallback: string) {
    setFailed(true);
    setStatus(error instanceof Error && error.message ? error.message : fallback);
  }
  // Gate window.location-derived content until after mount so the server render
  // and the first client (hydration) render match. Only then compute the label.
  const mounted = useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const productName = useMemo(() => {
    if (!mounted) return "";
    try {
      return parseBrokerRequest().binding.productId === "drive" ? "Drive" : "Photos";
    } catch {
      return null;
    }
  }, [mounted]);

  // If the ARK is cached on this device, seal the product key automatically —
  // no password prompt (seamless unlock). Otherwise fall back to the form.
  const [cacheState, setCacheState] = useState<
    "checking" | "available" | "missing"
  >("checking");
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!mounted || autoStarted.current) return;
    autoStarted.current = true;
    void (async () => {
      try {
        const { binding } = parseBrokerRequest();
        captureDestination(binding.transactionId);
        const forceInteraction =
          new URLSearchParams(window.location.search).get(
            "forceInteraction",
          ) === "1";
        if (forceInteraction) {
          setCacheState("missing");
          const { mode } = parseBrokerRequest();
          if (mode === "iframe") {
            window.parent.postMessage(
              {
                type: "xenode:key-handoff-interaction-required",
                transactionId: binding.transactionId,
                state: binding.state,
              },
              binding.destinationOrigin,
            );
          }
          return;
        }
        let cached = await loadCachedAccountRootKey(binding.accountId);
        if (!cached) {
          const response = await fetch("/api/vault", {
            headers: VAULT_CLIENT_HEADERS,
            credentials: "include",
            cache: "no-store",
          });
          if (response.ok) {
            const data = (await response.json()) as VaultResponse;
            setHasPassword(Boolean(data.vault?.passwordEnvelope));
            if (data.vault) {
              cached = await loadBrowserDeviceArk(
                binding.accountId,
                data.vault.deviceEnvelopes,
              );
            }
          }
        }
        if (cached) {
          setCacheState("available");
          void approve(true, cached);
        } else {
          setCacheState("missing");
          const { binding, mode } = parseBrokerRequest();
          if (mode === "iframe") {
            window.parent.postMessage(
              {
                type: "xenode:key-handoff-interaction-required",
                transactionId: binding.transactionId,
                state: binding.state,
              },
              binding.destinationOrigin,
            );
          }
        }
      } catch {
        setCacheState("missing");
        /* invalid request — the form/label already reflects it */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  async function approve(useCachedArk: boolean, suppliedArk?: CryptoKey) {
    setBusy(true);
    setFailed(false);
    setStatus("");
    let passwordKey: Uint8Array | undefined;
    let accountRootKey: Uint8Array | undefined;
    let productSpaceKey: Uint8Array | undefined;
    let sharingPrivateKey: Uint8Array | undefined;
    try {
      const { binding, mode, returnPath } = parseBrokerRequest();
      const destination = captureDestination(binding.transactionId);
      const [vault, productKeyPayload] = await Promise.all([
        fetch("/api/vault", {
          headers: VAULT_CLIENT_HEADERS,
          credentials: "include",
          cache: "no-store",
        }).then((response) => responseJson<VaultResponse>(response)),
        fetch(
          `/api/space-product-keys?spaceId=${encodeURIComponent(binding.spaceId)}&productId=${encodeURIComponent(binding.productId)}`,
          { credentials: "include", cache: "no-store" },
        ).then((response) => responseJson<ProductKeyResponse>(response)),
      ]);
      if (!vault.vault || vault.accountId !== binding.accountId) {
        throw new Error("You’re signed in to a different account. Sign in with the one you use in the app.");
      }
      if (vault.vault.passwordMode !== "separate") {
        const next = `${window.location.pathname}${window.location.search}`;
        if (mode !== "iframe")
          window.location.assign(
            `/auth/continue?next=${encodeURIComponent(next)}`,
          );
        throw new Error(
          "Open Xenode Accounts and choose a Vault password first.",
        );
      }

      // Obtain the ARK as a non-extractable CryptoKey: from the device cache
      // (no password needed) or by deriving it from the vault password once.
      let arkKey: CryptoKey | null =
        suppliedArk ??
        (useCachedArk
          ? await loadCachedAccountRootKey(binding.accountId)
          : null);
      if (!arkKey) {
        if (recoveryPhrase.trim()) {
          const recoveryKey = await deriveRecoveryKeyFromMnemonic(recoveryPhrase).catch(() => {
            throw new Error("That recovery phrase isn’t right. Check the words and their order.");
          });
          try {
            accountRootKey = await openEnvelope(
              vault.vault.recoveryEnvelope,
              recoveryKey,
              {
                accountId: binding.accountId,
                keyId: "ark",
                keyVersion: 1,
                type: "recovery",
              },
            ).catch(() => {
              throw new Error("That recovery phrase isn’t right. Check the words and their order.");
            });
          } finally {
            recoveryKey.fill(0);
          }
        } else {
          const passwordEnvelope = vault.vault.passwordEnvelope;
          if (!passwordEnvelope) {
            throw new Error(
              "Use your passkey or recovery phrase instead.",
            );
          }
          passwordKey = await derivePasswordWrappingKey(
            password,
            passwordEnvelope.kdfParams,
            deriveArgon2id,
          );
          accountRootKey = await openEnvelope(passwordEnvelope, passwordKey, {
            accountId: binding.accountId,
            keyId: "ark",
            keyVersion: 1,
            type: "password",
          }).catch(() => {
            throw new Error("That Vault password isn’t right. Please try again.");
          });
        }
        arkKey = await importProductKey(accountRootKey);
        await cacheAccountRootKey(binding.accountId, accountRootKey).catch(
          () => undefined,
        );
        // Explicit opt-in only; if it fails, this unlock still goes ahead.
        if (remember) {
          await enrollBrowserDevice(
            binding.accountId,
            accountRootKey,
            vault.vault.vaultRevision,
          ).catch(() => undefined);
        }
      }

      const stored = productKeyPayload.key;
      if (
        stored.memberAccountId !== binding.accountId ||
        stored.spaceId !== binding.spaceId ||
        stored.productId !== binding.productId
      ) {
        throw new Error("Product key binding mismatch.");
      }
      if (
        binding.productId === "drive" ||
        stored.algorithm === "X25519-MLKEM1024-A256GCM"
      ) {
        sharingPrivateKey = await openEnvelopeWithKey(
          vault.vault.wrappedSharingPrivateKey,
          arkKey,
          {
            accountId: binding.accountId,
            keyId: "sharing-private-key",
            keyVersion: 1,
            type: "sharing-private-key",
          },
        );
      }
      if (stored.algorithm === "AES-256-GCM") {
        if (!stored.iv)
          throw new Error("Product key envelope is missing its IV.");
        const productEnvelope: CryptoEnvelope = {
          accountId: stored.memberAccountId,
          spaceId: stored.spaceId,
          productId: stored.productId,
          keyId: `${stored.spaceId}:${stored.productId}`,
          keyVersion: stored.keyVersion,
          formatVersion: 2,
          algorithm: stored.algorithm,
          ciphertext: stored.ciphertext,
          iv: stored.iv,
          aadVersion: stored.aadVersion,
          status: stored.status,
          createdAt: new Date(stored.createdAt).toISOString(),
          type: "product-space-key",
        };
        productSpaceKey = await openEnvelopeWithKey(productEnvelope, arkKey, {
          accountId: binding.accountId,
          spaceId: binding.spaceId,
          productId: binding.productId,
          keyId: `${binding.spaceId}:${binding.productId}`,
          keyVersion: stored.keyVersion,
          type: "product-space-key",
        });
      } else {
        if (!sharingPrivateKey)
          throw new Error("Sharing private key is unavailable.");
        productSpaceKey = await openKeyWithKemKey(
          stored.ciphertext,
          await importKemPrivateKey(sharingPrivateKey),
          { purpose: "space-key", fields: [String(stored.keyVersion)] },
        );
      }
      let sealed;
      if (binding.productId === "drive") {
        if (!sharingPrivateKey) throw new Error("Sharing private key is unavailable.");
        // Others encrypt to the published key: refuse one that is not ours.
        const { publicKey } = await importKemPrivateKey(sharingPrivateKey);
        if (encodeKemPublicKey(publicKey) !== vault.vault.sharingPublicKey) {
          throw new Error("Your published sharing key does not match your Vault.");
        }
        sealed = await sealProductKeyBundle(
          { productSpaceKey, sharingPrivateKey },
          destination,
          binding,
          new Date(Date.now() + 90_000),
        );
      } else {
        sealed = await sealProductSpaceKey(
          productSpaceKey,
          destination,
          binding,
          new Date(Date.now() + 90_000),
        );
      }
      await responseJson<{ transactionId: string }>(
        await fetch("/api/key-handoffs", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...binding,
            ephemeralPublicKeyFingerprint: sealed.destinationKeyFingerprint,
            ciphertext: JSON.stringify(sealed),
          }),
        }),
      );

      window.sessionStorage.removeItem(destinationStorageKey(binding.transactionId));
      setPassword("");
      setRecoveryPhrase("");
      if (mode === "redirect") {
        const returnUrl = buildReturnUrl(binding, returnPath);
        if (!returnUrl) throw new Error("Invalid return path.");
        setDelivered(true);
        window.location.assign(returnUrl);
        return;
      }
      const recipient = mode === "iframe" ? window.parent : window.opener;
      recipient?.postMessage(
        {
          type: "xenode:key-handoff-ready",
          transactionId: binding.transactionId,
          state: binding.state,
        },
        binding.destinationOrigin,
      );
      setDelivered(true);
      // The app is waiting in the tab that opened this one. Browsers may refuse
      // to close a tab with history, so the screen also says where to go.
      if (mode === "popup") window.close();
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Couldn’t unlock. Please try again.";
      setFailed(true);
      setStatus(message);
      if (useCachedArk) setCacheState("missing");
      try {
        const { binding, mode } = parseBrokerRequest();
        if (mode === "iframe") {
          window.parent.postMessage(
            {
              type: "xenode:key-handoff-error",
              transactionId: binding.transactionId,
              state: binding.state,
              message,
            },
            binding.destinationOrigin,
          );
        }
      } catch {
        /* invalid requests are never messaged to an untrusted origin */
      }
    } finally {
      productSpaceKey?.fill(0);
      sharingPrivateKey?.fill(0);
      accountRootKey?.fill(0);
      passwordKey?.fill(0);
      setBusy(false);
    }
  }

  function unlockWithPasskey() {
    setBusy(true);
    setFailed(false);
    setStatus("");
    void (async () => {
      const key = await unlockArkWithPasskey(parseBrokerRequest().binding.accountId);
      if (!key) throw new Error("No passkey found on this device.");
      await approve(false, key);
    })().catch((error: unknown) => {
      setBusy(false);
      fail(error, "Couldn’t use your passkey. Please try again.");
    });
  }

  function switchMethod() {
    setUseRecovery((current) => !current);
    setPassword("");
    setRecoveryPhrase("");
    setFailed(false);
    setStatus("");
  }

  const askRecovery = useRecovery || !hasPassword;
  const unlocking = cacheState !== "missing";

  return (
    <main className="handoff-page">
      <div className="handoff-glow handoff-glow-one" aria-hidden="true" />
      <div className="handoff-glow handoff-glow-two" aria-hidden="true" />
      <div className="handoff-brand">
        <span className="brand-wordmark">Xenode</span>
        <span className="handoff-brand-divider" />
        <span>Accounts</span>
      </div>
      <div className="handoff-shield" aria-hidden="true">
        {delivered ? <ShieldCheck /> : <LockKeyhole />}
      </div>
      {productName === null ? (
        <>
          <h1>This link isn&rsquo;t valid</h1>
          <p className="lede">Go back to Drive or Photos and try again from there.</p>
        </>
      ) : delivered ? (
        <>
          <h1>{productName} is unlocked</h1>
          <p className="lede">You can close this tab and go back to {productName}.</p>
        </>
      ) : unlocking ? (
        <>
          <h1>Unlocking {productName}</h1>
          <p className="lede" role="status">
            This only takes a moment…
          </p>
        </>
      ) : (
        <>
          <h1>Unlock {productName}</h1>
          <p className="lede">
            {askRecovery
              ? "Enter the 12 words you saved when you set up your account."
              : `Enter your Vault password to open ${productName}.`}
          </p>
          <section className="handoff-vault-section">
            <form
              className="form handoff-form"
              onSubmit={(event) => {
                event.preventDefault();
                void approve(false);
              }}
            >
              {askRecovery ? (
                <div className="field">
                  <label htmlFor="handoff-recovery">Recovery phrase</label>
                  <textarea
                    className="input"
                    id="handoff-recovery"
                    rows={3}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    autoFocus
                    value={recoveryPhrase}
                    onChange={(event) => setRecoveryPhrase(event.target.value)}
                  />
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="handoff-password">Vault password</label>
                  <input
                    className="input"
                    id="handoff-password"
                    type="password"
                    autoComplete="current-password"
                    autoFocus
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              )}
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                />
                <span>
                  Remember this browser for 30 days, so Drive and Photos open
                  without asking. Leave this off on a shared device.
                </span>
              </label>
              {status ? (
                <p
                  className={`status${failed ? " status-error" : ""}`}
                  role={failed ? "alert" : "status"}
                >
                  {status}
                </p>
              ) : null}
              <button
                className="button button-block"
                type="submit"
                disabled={busy || !(askRecovery ? recoveryPhrase.trim() : password)}
              >
                {busy ? "Unlocking…" : `Unlock ${productName}`}
              </button>
              <button
                className="button button-secondary button-block"
                type="button"
                disabled={busy}
                onClick={unlockWithPasskey}
              >
                <Fingerprint size={16} /> Use a passkey
              </button>
              {hasPassword ? (
                <button
                  className="mx-auto w-fit text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  type="button"
                  disabled={busy}
                  onClick={switchMethod}
                >
                  {useRecovery ? "Use my Vault password" : "Forgot your Vault password?"}
                </button>
              ) : null}
            </form>
          </section>
        </>
      )}
      <p className="handoff-footer">
        Your password never leaves this device. Xenode can&rsquo;t see it.
      </p>
    </main>
  );
}
