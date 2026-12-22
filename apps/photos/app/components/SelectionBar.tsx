"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@xenode/ui";

/** Actions for the selected photos, in reach however far down you scrolled. */
export function SelectionBar({
  count,
  onClear,
  children,
}: {
  count: number;
  onClear(): void;
  children: ReactNode;
}) {
  if (!count) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex justify-center px-4 lg:left-[260px]">
      <div
        role="toolbar"
        aria-label="Selected photos"
        className="pointer-events-auto flex max-w-full items-center gap-1 rounded-xl border border-border bg-card p-1.5 shadow-xl"
      >
        <Button variant="ghost" size="icon" aria-label="Clear selection" onClick={onClear}>
          <X />
        </Button>
        <span className="whitespace-nowrap pr-2 text-sm font-medium" role="status">
          {count} selected
        </span>
        {children}
      </div>
    </div>
  );
}
