"use client";

import { Lock } from "lucide-react";
import type { Capability } from "@/convex/lib/permissions";
import { whoCanText } from "@/lib/who-can";
import { cn } from "@/lib/utils";

/** L08 · No lugar da ação que o papel não pode fazer: uma linha dizendo quem pode. */
export function RoleNote({ cap, className }: { cap: Capability; className?: string }) {
  return (
    <p className={cn("text-muted-foreground flex items-center gap-1.5 text-xs", className)}>
      <Lock className="size-3.5 shrink-0" aria-hidden="true" />
      {whoCanText(cap)}
    </p>
  );
}
