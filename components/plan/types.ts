import type { FunctionReturnType } from "convex/server";
import { Clapperboard, Star, Wrench, type LucideIcon } from "lucide-react";
import type { api } from "@/convex/_generated/api";
import { defaultDelegate, type DelegateAgent } from "@/convex/lib/plan";

export type PlanAction = FunctionReturnType<typeof api.actions.list>[number];

export const KIND_ICON: Record<PlanAction["kind"], LucideIcon> = {
  operacional: Wrench,
  conteudo: Clapperboard,
  reputacao: Star,
};

export const KIND_TONE: Record<PlanAction["kind"], string> = {
  operacional: "bg-stone-100 text-stone-700",
  conteudo: "bg-ember-soft text-ember",
  reputacao: "bg-violet-50 text-violet-800",
};

/** Agente que pode "fazer por mim" (linhas antigas sem delegateTo usam o padrão do tipo). */
export function delegateOf(a: PlanAction): DelegateAgent | null {
  return a.delegateTo === undefined ? defaultDelegate(a.kind) : a.delegateTo;
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}
