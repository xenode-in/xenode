"use client";

import { useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Section,
} from "@xenode/ui";

export function DeleteAccount({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signInAgain, setSignInAgain] = useState(false);
  const matches = confirmation.trim().toLowerCase() === email.toLowerCase();

  async function remove(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSignInAgain(false);
    const response = await fetch("/api/account", {
      method: "DELETE",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirmEmail: confirmation }),
    }).catch(() => null);
    if (response?.ok) {
      // Clears the keys this browser still holds.
      window.location.replace("/logout");
      return;
    }
    const payload = (await response?.json().catch(() => null)) as {
      error?: string;
      code?: string;
    } | null;
    setBusy(false);
    if (payload?.code === "recent_auth_required") {
      setSignInAgain(true);
      setError("For your safety, sign out and back in first. Then you have 10 minutes to delete your account.");
      return;
    }
    setError(payload?.error ?? "We couldn’t delete your account. Please try again.");
  }

  return (
    <Section
      id="delete-account"
      tone="danger"
      icon={TriangleAlert}
      title="Delete account"
      description="Permanently delete your account and everything in it."
      action={
        <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
          Delete account
        </Button>
      }
    >
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOpen(next);
          setConfirmation("");
          setError("");
          setSignInAgain(false);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={remove}>
            <DialogHeader>
              <DialogTitle>Delete your account?</DialogTitle>
              <DialogDescription>
                This can’t be undone, and we can’t recover anything afterwards.
              </DialogDescription>
            </DialogHeader>
            <ul className="list-disc space-y-1.5 rounded-lg border border-border bg-muted/30 py-4 pl-8 pr-4 text-sm text-muted-foreground">
              <li>Your files in Drive and your photos and albums are erased.</li>
              <li>Links and files you shared stop working.</li>
              <li>You’re signed out on every device.</li>
              <li>Payment records are kept, as the law requires.</li>
            </ul>
            <div className="grid gap-2">
              <Label htmlFor="delete-confirmation" className="block leading-5">
                Type <span className="font-semibold">{email}</span> to confirm
              </Label>
              <Input
                id="delete-confirmation"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
              />
            </div>
            {error ? (
              <p className="text-sm text-destructive" role="alert">{error}</p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>
                Keep account
              </Button>
              {signInAgain ? (
                <Button type="button" onClick={() => window.location.assign("/logout")}>
                  Sign out
                </Button>
              ) : (
                <Button variant="destructive" disabled={busy || !matches}>
                  {busy ? <Loader2 className="animate-spin" /> : null}
                  {busy ? "Deleting…" : "Delete forever"}
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Section>
  );
}
