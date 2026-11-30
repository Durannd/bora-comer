"use client"; // Error boundaries precisam ser Client Components.

import Link from "next/link";
import { useEffect } from "react";

/** A6 · Erro inesperado em português, com tentar de novo e caminho de volta (antes era a tela padrão do Next). */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="bg-background flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="max-w-sm text-center">
        <p className="text-ember text-sm font-semibold tracking-wide">ALGO DEU ERRADO</p>
        <h1 className="font-display mt-2 text-3xl leading-tight">Não conseguimos abrir esta tela</h1>
        <p className="text-muted-foreground mt-3 text-sm">
          Pode ter sido uma falha rápida de conexão. Tente de novo; se continuar, volte para o início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => retry()}
            className="bg-ember hover:bg-ember/90 focus-visible:ring-ring/50 inline-flex min-h-11 items-center justify-center rounded-full px-6 font-semibold text-white focus-visible:ring-3 focus-visible:outline-none"
          >
            Tentar de novo
          </button>
          <Link
            href="/"
            className="focus-visible:ring-ring/50 inline-flex min-h-11 items-center justify-center rounded-full border px-6 font-semibold focus-visible:ring-3 focus-visible:outline-none"
          >
            Voltar para o início
          </Link>
        </div>
      </div>
    </main>
  );
}
