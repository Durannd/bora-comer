"use client";

import { hasFeature, type Feature } from "@/convex/lib/features";
import { can as ROLE_CAN } from "@/convex/lib/permissions";
import { useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { createContext, createElement, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";

// Negócio selecionado neste navegador. É só preferência de tela: o servidor confere a membership
// em toda chamada, então um id velho/alheio aqui só cai no primeiro negócio da lista.
const KEY = "boca:businessId";
const listeners = new Set<() => void>();

function readSelected(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function selectBusiness(id: Id<"businesses"> | null) {
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Sem storage (aba privada): a seleção vale só até recarregar.
  }
  for (const l of listeners) l();
}

export type Membership = FunctionReturnType<typeof api.tenancy.myBusinesses>[number];

/** O escolhido neste navegador; sem escolha, o primeiro com plano ativo. */
const pick = (list: Membership[], selected: string | null) =>
  list.find((m) => m.business._id === selected) ?? list.find((m) => m.acesso.liberado) ?? list[0];

/** Negócio sem plano ativo: nenhuma consulta dele pode montar (o servidor recusa). Vira sozinho na hora do vencimento. */
export function useSemPlano(m: Membership | null | undefined): boolean {
  const fim = m?.acesso.exige ? m.acesso.ate : null;
  const [venceu, setVenceu] = useState<number | null>(null);
  useEffect(() => {
    if (fim === null) return;
    const espera = Math.min(Math.max(fim - Date.now(), 0), 2 ** 31 - 1);
    const timer = setTimeout(() => Date.now() >= fim && setVenceu(fim), espera);
    return () => clearTimeout(timer);
  }, [fim]);
  return Boolean(m && (!m.acesso.liberado || (fim !== null && venceu === fim)));
}

// A assinatura mora no layout raiz (BusinessProvider): cada página monta o próprio AppShell, e sem
// isso a lista voltava a `undefined` a cada troca de rota (cartão "Cliente", nome no topo e o botão
// do copiloto piscavam). Continua sendo uma assinatura viva: ao sair da conta cai para "skip".
const NO_PROVIDER = Symbol("sem BusinessProvider");
const BusinessesContext = createContext<Membership[] | undefined | typeof NO_PROVIDER>(NO_PROVIDER);

function useBusinessesQuery(): Membership[] | undefined {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.tenancy.myBusinesses, isAuthenticated ? {} : "skip");
}

/** Mantém as consultas do "chrome" do app vivas entre as rotas (fica no layout raiz). */
export function BusinessProvider({ children }: { children: ReactNode }) {
  const list = useBusinessesQuery();
  const selected = useSyncExternalStore(subscribe, readSelected, () => null);
  const chosen = list?.length ? pick(list, selected) : undefined;
  const active = useSemPlano(chosen) ? undefined : chosen;
  // Contagem de alertas (badge da Escuta) e execuções recentes (botão "Atualizar análise"): mantidas
  // assinadas aqui para o shell remontado já nascer com o valor em cache.
  useQuery(api.alerts.open, active ? { businessId: active.business._id } : "skip");
  useQuery(api.runs.recent, active ? { businessId: active.business._id, limit: 20 } : "skip");
  return createElement(BusinessesContext.Provider, { value: list }, children);
}

/** Negócios a que o usuário logado tem acesso (undefined enquanto carrega ou sem login). */
export function useMyBusinesses(): Membership[] | undefined {
  const fromProvider = useContext(BusinessesContext);
  const { isAuthenticated } = useConvexAuth();
  const own = useQuery(api.tenancy.myBusinesses, fromProvider === NO_PROVIDER && isAuthenticated ? {} : "skip");
  return fromProvider === NO_PROVIDER ? own : fromProvider;
}

/** Negócio ativo + papel do usuário nele (null quando não há nenhum). */
export function useMembership(): Membership | null | undefined {
  const list = useMyBusinesses();
  const selected = useSyncExternalStore(subscribe, readSelected, () => null);
  if (list === undefined) return undefined;
  if (!list.length) return null;
  return pick(list, selected);
}

/** Negócio ativo. */
export function useBusiness(): Doc<"businesses"> | null | undefined {
  const m = useMembership();
  return m === undefined ? undefined : (m?.business ?? null);
}

/** O papel do usuário no negócio ativo permite esta capacidade? (O backend sempre confere de novo.) */
export function useCan(cap: import("@/convex/lib/permissions").Capability): boolean {
  const m = useMembership();
  return Boolean(m && ROLE_CAN(m.role, cap));
}

/** A flag está ligada no negócio ativo? (Falso enquanto carrega: nada escondido pisca.) */
export function useFeature(feature: Feature): boolean {
  return hasFeature(useBusiness(), feature);
}
