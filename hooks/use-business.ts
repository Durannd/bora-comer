"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { useSyncExternalStore } from "react";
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

export type Membership = { business: Doc<"businesses">; role: "dono" | "equipe" | "convidado" };

/** Negócios a que o usuário logado tem acesso (undefined enquanto carrega ou sem login). */
export function useMyBusinesses(): Membership[] | undefined {
  const { isAuthenticated } = useConvexAuth();
  return useQuery(api.tenancy.myBusinesses, isAuthenticated ? {} : "skip");
}

/** Negócio ativo + papel do usuário nele (null quando não há nenhum). */
export function useMembership(): Membership | null | undefined {
  const list = useMyBusinesses();
  const selected = useSyncExternalStore(subscribe, readSelected, () => null);
  if (list === undefined) return undefined;
  if (!list.length) return null;
  return list.find((m) => m.business._id === selected) ?? list[0];
}

/** Negócio ativo. */
export function useBusiness(): Doc<"businesses"> | null | undefined {
  const m = useMembership();
  return m === undefined ? undefined : (m?.business ?? null);
}
