"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Fingerprint } from "lucide-react";
import { resumeAuthorizationPath, vaultFreePage } from "@/lib/presentation";
import { signInAndUnlockWithPasskey } from "@/lib/account-passkeys";

type Mode = "signin" | "signup";
type SocialProvider = "google" | "github";

const TAGLINES = [
  "One account for Drive and Photos.",
  "Only you can open your files. Not even we can.",
  "See every device you’re signed in on, and sign out any of them.",
];

function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {off ? (
        <>
          <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19M6.61 6.61A18.5 18.5 0 0 0 2 12s3 8 10 8a9.12 9.12 0 0 0 5.39-1.61" />
          <path d="M14.12 14.12A3 3 0 1 1 9.88 9.88" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </>
      ) : (
        <>
          <path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8Z" />
          <circle cx="12" cy="12" r="3" />
        </>
      )}
    </svg>
  );
}

function Spinner() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      aria-hidden="true"
      style={{ animation: "acct-spin 0.8s linear infinite" }}
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}

export default function LoginPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [tagline, setTagline] = useState(0);
  const [providers, setProviders] = useState({ google: false, github: false });
  /** Somebody comes from Xenode Ease: one button for Google, and everything else only when they ask for it. */
  const [ease, setEase] = useState(false);
  const [byEmail, setByEmail] = useState(false);

  useEffect(() => {
    const timer = setInterval(
      () => setTagline((index) => (index + 1) % TAGLINES.length),
      7000,
    );
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    void fetch("/api/auth/providers", { cache: "no-store" })
      .then((response) => response.json())
      .then((value: { google?: boolean; github?: boolean }) =>
        setProviders({
          google: value.google === true,
          github: value.github === true,
        }),
      )
      .catch(() => undefined);
    const search = new URLSearchParams(window.location.search);
    if (vaultFreePage(resumeAuthorizationPath(search))) queueMicrotask(() => setEase(true));
    const oauthError = search.get("error");
    if (oauthError) {
      queueMicrotask(() =>
        setMessage(
          oauthError === "email_not_found"
            ? "That provider did not return an email. Add a verified email to the provider and try again."
            : oauthError === "account_not_linked"
              ? "This email already has a Xenode account. Verify it or sign in using the original method, then link this provider."
              : "The external sign-in could not be completed. Please try again.",
        ),
      );
    }
  }, []);

  function switchMode(next: Mode) {
    setMode(next);
    setMessage("");
  }

  async function continueWith(provider: SocialProvider) {
    setBusy(true);
    setMessage("");
    try {
      const resumePath = resumeAuthorizationPath(
        new URLSearchParams(window.location.search),
      );
      const continuation = `${window.location.origin}/auth/continue?next=${encodeURIComponent(resumePath)}`;
      const response = await fetch("/api/auth/sign-in/social", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider,
          callbackURL: continuation,
          newUserCallbackURL: continuation,
          errorCallbackURL: `${window.location.origin}/login?provider=${provider}`,
          disableRedirect: true,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: string;
        message?: string;
      } | null;
      if (!response.ok || !payload?.url) {
        throw new Error(payload?.message || "Provider unavailable");
      }
      window.location.assign(payload.url);
    } catch {
      setBusy(false);
      setMessage(`Could not open ${provider === "google" ? "Google" : "GitHub"} sign-in.`);
    }
  }

  async function continueWithPasskey() {
    setBusy(true);
    setMessage("");
    try {
      const resumePath = resumeAuthorizationPath(
        new URLSearchParams(window.location.search),
      );
      await signInAndUnlockWithPasskey();
      window.location.assign(`/auth/continue?next=${encodeURIComponent(resumePath)}`);
    } catch (error) {
      setBusy(false);
      setMessage(
        error instanceof Error ? error.message : "Passkey sign-in failed.",
      );
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage("");

    const resumePath = resumeAuthorizationPath(
      new URLSearchParams(window.location.search),
    );
    const goVerify = async (targetEmail: string) => {
      await fetch("/api/auth/email-otp/send-verification-otp", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail, type: "email-verification" }),
      }).catch(() => undefined);
      window.location.assign(
        `/verify-email?email=${encodeURIComponent(targetEmail)}&next=${encodeURIComponent(resumePath)}`,
      );
    };

    try {
      if (mode === "signin") {
        const isEmail = identifier.includes("@");
        const endpoint = isEmail
          ? "/api/auth/sign-in/email"
          : "/api/auth/sign-in/username";
        const body = isEmail
          ? { email: identifier.trim().toLowerCase(), password, rememberMe }
          : { username: identifier.trim().toLowerCase(), password, rememberMe };
        const response = await fetch(endpoint, {
          method: "POST",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!response.ok) {
          const failure = (await response.json().catch(() => ({}))) as {
            code?: string;
            message?: string;
          };
          // Correct credentials but unverified email → send them to verify.
          if (
            isEmail &&
            /verif/i.test(`${failure.code ?? ""} ${failure.message ?? ""}`)
          ) {
            await goVerify(identifier.trim().toLowerCase());
            return;
          }
          // Otherwise a generic response — never reveal whether the identity exists.
          setMessage("Those credentials didn't match. Please try again.");
          return;
        }
        const success = (await response.json().catch(() => ({}))) as {
          twoFactorRedirect?: boolean;
        };
        if (success.twoFactorRedirect) {
          window.location.assign(
            `/two-factor?next=${encodeURIComponent(resumePath)}`,
          );
          return;
        }
        setPassword("");
        window.location.assign(`/auth/continue?next=${encodeURIComponent(resumePath)}`);
        return;
      }

      if (password !== confirm) {
        setMessage("Passwords do not match.");
        return;
      }
      const emailNormalized = email.trim().toLowerCase();
      const response = await fetch("/api/auth/sign-up/email", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: emailNormalized,
          username: username.trim().toLowerCase(),
          password,
        }),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          message?: string;
        };
        const text = failure.message ?? "";
        setMessage(
          /exist|taken|duplicate|unique/i.test(text)
            ? "That email or username is already in use."
            : text || "Couldn't create your account. Please try again.",
        );
        return;
      }
      // New account: verify email (OTP) → vault setup → resume.
      await goVerify(emailNormalized);
    } catch {
      setMessage("Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const isSignin = mode === "signin";
  const short = ease && providers.google && !byEmail;

  return (
    <main className="auth-shell">
      <style>{"@keyframes acct-spin{to{transform:rotate(360deg)}}"}</style>

      <aside className="auth-brand-panel">
        <span className="brand-glow" aria-hidden="true" />
        <Link href="/" className="auth-brand-wordmark">
          Xenode
        </Link>
        <div className="auth-brand-copy">
          <p className="auth-brand-kicker">Xenode Account</p>
          <p className="auth-brand-tagline" key={tagline}>
            {ease ? "Your PC, by voice." : TAGLINES[tagline]}
          </p>
        </div>
      </aside>

      <section className="auth-form-panel">
        <div className="auth-form-inner">
          <Link href="/" className="brand">
            <span className="brand-mark">X</span>
            <span className="brand-wordmark">Xenode</span>
          </Link>

          <h1 className="auth-heading">
            {ease ? "Sign in to Xenode Ease" : isSignin ? "Welcome back" : "Create your account"}
          </h1>
          {!ease && (
            <p className="auth-sub">
              {isSignin
                ? "Sign in with your email or username."
                : "One account for Drive and Photos."}
            </p>
          )}

          {ease && providers.google && (
            <button
              className="button button-block"
              style={{ marginTop: 24, minHeight: 50 }}
              type="button"
              disabled={busy}
              onClick={() => void continueWith("google")}
            >
              {busy && <Spinner />}
              Continue with Google
            </button>
          )}
          {short && (
            <>
              {message && (
                <p className="status status-error" role="alert" style={{ marginTop: 16 }}>
                  {message}
                </p>
              )}
              <p className="auth-switch">
                <button type="button" className="button-link" onClick={() => setByEmail(true)}>
                  Use email instead
                </button>
              </p>
            </>
          )}
          {ease && !short && <div style={{ height: 24 }} />}

          {!ease && (providers.google || providers.github) && (
            <>
              <div className="button-row" style={{ marginBottom: 20 }}>
                {providers.google && (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void continueWith("google")}
                  >
                    Continue with Google
                  </button>
                )}
                {providers.github && (
                  <button
                    className="button button-secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void continueWith("github")}
                  >
                    Continue with GitHub
                  </button>
                )}
              </div>
              <p className="fine-print" style={{ textAlign: "center" }}>
                OAuth signs you in. Your encryption keys remain protected by
                this device, a passkey, or your recovery phrase.
              </p>
            </>
          )}

          {!short && <form className="form" onSubmit={submit}>
            {!isSignin && (
              <div className="field">
                <label htmlFor="name">Full name</label>
                <input
                  className="input"
                  id="name"
                  autoComplete="name"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Ada Lovelace"
                />
              </div>
            )}

            {isSignin ? (
              <div className="field">
                <label htmlFor="identifier">Email or username</label>
                <input
                  className="input"
                  id="identifier"
                  autoCapitalize="none"
                  autoComplete={isSignin ? "username webauthn" : "username"}
                  required
                  value={identifier}
                  onChange={(event) => setIdentifier(event.target.value)}
                  placeholder="you@example.com"
                />
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="email">Email</label>
                  <input
                    className="input"
                    id="email"
                    type="email"
                    autoCapitalize="none"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@example.com"
                  />
                </div>
                <div className="field">
                  <label htmlFor="username">Username</label>
                  <input
                    className="input"
                    id="username"
                    autoCapitalize="none"
                    autoComplete="username"
                    required
                    minLength={3}
                    maxLength={30}
                    pattern="[a-zA-Z0-9_]+"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="ada_lovelace"
                  />
                </div>
              </>
            )}

            <div className="field">
              <label htmlFor="password">Password</label>
              <div className="input-affix">
                <input
                  className="input"
                  id="password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={isSignin ? 8 : 12}
                  autoComplete={isSignin ? "current-password" : "new-password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  className="input-affix-button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  tabIndex={-1}
                >
                  <EyeIcon off={showPassword} />
                </button>
              </div>
              {!isSignin && (
                <p className="fine-print">
                  At least 12 characters.
                  {!ease && " You will choose a separate password for your encrypted Vault."}
                </p>
              )}
            </div>

            {!isSignin && (
              <div className="field">
                <label htmlFor="confirm">Confirm password</label>
                <input
                  className="input"
                  id="confirm"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={12}
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  placeholder="••••••••"
                />
              </div>
            )}

            {isSignin && (
              <label className="checkbox-row" htmlFor="rememberMe">
                <input
                  id="rememberMe"
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(event) => setRememberMe(event.target.checked)}
                />
                <span>Keep me signed in on this device</span>
              </label>
            )}

            {message && (
              <p className="status status-error" role="alert">
                {message}
              </p>
            )}

            <button className="button button-block" type="submit" disabled={busy}>
              {busy && <Spinner />}
              {busy
                ? isSignin
                  ? "Signing in…"
                  : "Creating account…"
                : isSignin
                  ? "Sign in"
                  : "Create account"}
            </button>
            {isSignin && !ease ? (
              <>
                <div className="auth-divider"><span>or</span></div>
                <button
                  className="button button-secondary button-block"
                  type="button"
                  disabled={busy}
                  onClick={() => void continueWithPasskey()}
                >
                  <Fingerprint size={18} />
                  Sign in with a passkey
                </button>
              </>
            ) : null}
          </form>}

          {!short && <p className="auth-switch">
            {isSignin ? "New to Xenode?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="button-link"
              onClick={() => switchMode(isSignin ? "signup" : "signin")}
            >
              {isSignin ? "Create an account" : "Sign in"}
            </button>
          </p>}

          {isSignin && !ease && (
            <p className="fine-print" style={{ marginTop: 18, textAlign: "center" }}>
              For your privacy, wrong email, username, and password attempts all
              get the same response.
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
