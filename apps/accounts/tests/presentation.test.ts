import { describe, expect, it } from "vitest";
import {
  auditActionLabel,
  bytesLabel,
  connectedDateLabel,
  resumeAuthorizationPath,
  usagePercent,
  vaultFreePage,
} from "../lib/presentation";

describe("Accounts presentation helpers", () => {
  it("renders known and future audit actions without exposing metadata", () => {
    expect(auditActionLabel("vault.created")).toBe("Created encrypted Vault");
    expect(auditActionLabel("organization.member_added")).toBe(
      "Organization member added",
    );
  });

  it("formats byte-only usage and clamps progress", () => {
    expect(bytesLabel(1536)).toBe("1.5 KB");
    expect(bytesLabel(null)).toBe("Unlimited");
    expect(usagePercent(75, 100)).toBe(75);
    expect(usagePercent(150, 100)).toBe(100);
    expect(usagePercent(10, null)).toBe(0);
  });

  it("formats linked-account dates deterministically for hydration", () => {
    expect(connectedDateLabel("2026-07-28T23:30:00-07:00")).toBe(
      "29 Jul 2026",
    );
  });

  it("resumes only allowlisted OIDC authorization parameters", () => {
    const query = new URLSearchParams({
      client_id: "xenode-drive-web",
      redirect_uri: "https://drive.xenode.in/auth/callback",
      response_type: "code",
      state: "safe-state",
      unexpected: "javascript:alert(1)",
    });
    const result = resumeAuthorizationPath(query);
    expect(result).toContain("client_id=xenode-drive-web");
    expect(result).toContain("state=safe-state");
    expect(result).not.toContain("unexpected");
    expect(result.startsWith("/api/auth/oauth2/authorize?")).toBe(true);
  });

  it("otherwise returns to a same-origin Accounts page only", () => {
    expect(resumeAuthorizationPath(new URLSearchParams({ next: "/security/vault" }))).toBe("/security/vault");
    expect(resumeAuthorizationPath(new URLSearchParams({ next: "//evil.test/x" }))).toBe("/");
    expect(resumeAuthorizationPath(new URLSearchParams({ next: "https://evil.test/" }))).toBe("/");
    expect(resumeAuthorizationPath(new URLSearchParams())).toBe("/");
  });

  it("asks for a Vault everywhere except where Freefall is connected", () => {
    const connect = "/freefall?code=ABCD2345";
    expect(vaultFreePage(connect)).toBe(connect);
    expect(vaultFreePage(`/auth/continue?next=${encodeURIComponent(connect)}`)).toBe(connect);
    expect(vaultFreePage(`/onboarding?next=${encodeURIComponent(`/auth/continue?next=${encodeURIComponent(connect)}`)}`)).toBe(connect);
    for (const other of ["/", "/security", "/freefall/../security", "/freefallx", "//evil.test/freefall", "/auth/continue", "/organizations?next=/freefall"]) {
      expect(vaultFreePage(other)).toBeNull();
    }
  });
});
