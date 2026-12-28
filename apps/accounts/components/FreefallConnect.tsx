"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@xenode/ui";

export function FreefallConnect({ code, name, email }: { code: string; name: string; email: string }) {
  const [state, setState] = useState<"ask" | "busy" | "done">("ask");
  const [problem, setProblem] = useState("");

  async function connect() {
    setState("busy");
    setProblem("");
    try {
      const response = await fetch("/api/freefall/connect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      });
      if (response.ok) return setState("done");
      const answer = (await response.json().catch(() => ({}))) as { error?: string };
      setProblem(answer.error ?? "That did not work. Please try again.");
    } catch {
      setProblem("There is no connection. Please try again.");
    }
    setState("ask");
  }

  if (state === "done") {
    return (
      <div role="status">
        <Check className="mx-auto size-12 text-primary" aria-hidden="true" />
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">You&apos;re in</h1>
        <p className="mt-2 text-muted-foreground">Go back to Xenode Ease.</p>
      </div>
    );
  }
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">Connect this PC</h1>
      <p className="mt-2 text-muted-foreground">Does Xenode Ease show the same code?</p>
      <p className="mt-8 font-mono text-4xl tracking-widest" aria-label={`Code ${code.split("").join(" ")}`}>{code.slice(0, 4)}-{code.slice(4)}</p>
      <p className="mt-2 text-sm text-muted-foreground">{name}</p>
      <Button className="mt-8 h-12 w-full text-base" onClick={connect} disabled={state === "busy"}>
        {state === "busy" && <Loader2 className="animate-spin" />}
        Connect this PC
      </Button>
      {problem && <p role="alert" className="mt-4 text-sm text-destructive">{problem}</p>}
      <p className="mt-6 text-sm text-muted-foreground">{email}</p>
    </>
  );
}
