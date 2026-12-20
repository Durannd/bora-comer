"use client";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient } from "convex/react";
import type { ReactNode } from "react";
import { FirstPostReturn } from "@/components/first-post/first-post-return";
import { SemInternet } from "@/components/app/sem-internet";
import { BusinessProvider } from "@/hooks/use-business";
import { LinkLoginProvider } from "@/hooks/use-link-login";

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
  // Só cliente (sem middleware do Next): o token fica no localStorage. O `?code=&email=` do link mágico
  // é trocado pelo LinkLoginProvider (com o e-mail: funciona em qualquer navegador), não pelo Convex Auth.
  // O BusinessProvider fica acima das páginas para o shell não piscar ao trocar de rota.
  return (
    <ConvexAuthProvider client={convex} shouldHandleCode={false}>
      <SemInternet />
      <FirstPostReturn />
      <LinkLoginProvider>
        <BusinessProvider>{children}</BusinessProvider>
      </LinkLoginProvider>
    </ConvexAuthProvider>
  );
}
