"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useBusiness } from "@/hooks/use-business";
import { hiddenRedirect } from "@/lib/nav";

/**
 * Tela escondida por flag: leva para Posts sem mostrar nada dela. Devolve true quando a tela pode aparecer
 * (falso enquanto o negócio carrega). Usa useSearchParams: só em componente que monta depois do login.
 */
export function useRouteGate(): boolean {
  const business = useBusiness();
  const router = useRouter();
  const target = hiddenRedirect(business, usePathname(), useSearchParams().get("aba"));
  const leave = business ? target : null;
  useEffect(() => {
    if (leave) router.replace(leave);
  }, [leave, router]);
  return business !== undefined && !target;
}
