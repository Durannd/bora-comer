"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";
import { BusinessProvider } from "@/hooks/use-business";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const convex = url ? new ConvexReactClient(url) : null;

export function ConvexClientProvider({ children }: { children: ReactNode }) {
  if (!convex) {
    return (
      <div className="mx-auto max-w-lg p-10 text-sm">
        <h1 className="font-display mb-2 text-2xl">Convex não configurado</h1>
        <p>
          Rode <code>npx convex dev</code> para criar o deployment e gerar <code>NEXT_PUBLIC_CONVEX_URL</code> no <code>.env.local</code>.
        </p>
      </div>
    );
  }
  // Só cliente (sem middleware do Next): o token fica no localStorage e o `?code=` do link mágico é
  // trocado pela sessão aqui mesmo, em qualquer página.
  // O BusinessProvider fica acima das páginas para o shell não piscar ao trocar de rota.
  return (
    <ConvexAuthProvider client={convex}>
      <BusinessProvider>{children}</BusinessProvider>
    </ConvexAuthProvider>
  );
}
