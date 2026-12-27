"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Button, Section } from "@xenode/ui";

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
      <Section title="Connected">
        <p role="status" className="flex items-center gap-2 text-sm">
          <Check className="size-4 text-primary" /> {name} belongs to your account now. You can close this page and go back to Xenode Ease.
        </p>
      </Section>
    );
  }
  return (
    <Section title={`Connect ${name}?`} description={`Xenode Ease on this PC will use the credits of ${email}.`}>
      <p className="font-mono text-2xl tracking-widest" aria-label={`Code ${code.split("").join(" ")}`}>{code.slice(0, 4)}-{code.slice(4)}</p>
      <p className="mt-3 text-sm text-muted-foreground">Connect only if Xenode Ease shows this same code on your own screen right now.</p>
      <Button className="mt-5" onClick={connect} disabled={state === "busy"}>
        {state === "busy" && <Loader2 className="animate-spin" />}
        Connect this PC
      </Button>
      {problem && <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p>}
    </Section>
  );
}
