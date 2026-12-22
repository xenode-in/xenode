"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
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
} from "@xenode/ui";

export interface PromptOptions {
  title: string;
  description: string;
  label: string;
  confirmLabel: string;
  password?: boolean;
  destructive?: boolean;
  initialValue?: string;
  minLength?: number;
  maxLength?: number;
  /** Resolves to an error to show, or null when done. */
  onSubmit: (value: string) => Promise<string | null>;
}

/** Asks for one value in a dialog. Mount it only while it is open. */
export function PromptDialog({ options, onClose }: { options: PromptOptions; onClose: () => void }) {
  const [value, setValue] = useState(options.initialValue ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const failure = await options.onSubmit(value).catch(() => "Something went wrong. Please try again.");
    setBusy(false);
    if (failure) setError(failure);
    else onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{options.title}</DialogTitle>
            <DialogDescription>{options.description}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="prompt-value">{options.label}</Label>
            <Input
              id="prompt-value"
              type={options.password ? "password" : "text"}
              autoComplete={options.password ? "current-password" : "off"}
              maxLength={options.maxLength}
              value={value}
              autoFocus
              onChange={(event) => setValue(event.target.value)}
            />
          </div>
          {error ? (
            <p className="text-sm text-destructive" role="alert">{error}</p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant={options.destructive ? "destructive" : "default"}
              disabled={busy || value.trim().length < (options.minLength ?? 1)}
            >
              {busy ? <Loader2 className="animate-spin" /> : null}
              {options.confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
