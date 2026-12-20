"use client"; // Error boundaries precisam ser Client Components.

import Link from "next/link";
import { useEffect, useState } from "react";
import { FalarComAEquipe } from "@/components/app/aviso-de-erro";

/** Na sessão, para contar também quem recarrega ou sai e cai no mesmo erro. */
const CHAVE = "ravi:tela-quebrada";
const JANELA_MS = 5 * 60_000;

function contarQuebra(): number {
  try {
    const [vezes, em] = (window.sessionStorage.getItem(CHAVE) ?? "0:0").split(":").map(Number);
    const agora = Date.now();
    const n = agora - em < JANELA_MS ? vezes + 1 : 1;
    window.sessionStorage.setItem(CHAVE, `${n}:${agora}`);
    return n;
  } catch {
    return 1;
  }
}

/** Tela que quebrou. Na segunda vez, tentar de novo não basta: oferece a equipe. */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const [vezes, setVezes] = useState(1);
  useEffect(() => {
    console.error(error);
    const timer = setTimeout(() => setVezes(contarQuebra()), 0);
    return () => clearTimeout(timer);
  }, [error]);

  return (
    <main className="bg-background flex min-h-[60vh] items-center justify-center px-4 py-10">
      <div className="grid w-full max-w-sm gap-4 text-center text-base" role="alert">
        <h1 className="font-display text-3xl leading-tight">Esta tela não abriu</h1>
        <p>
          {vezes > 1
            ? "Já aconteceu mais de uma vez, e não é nada que você fez. Seus posts e suas fotos continuam guardados. A equipe do Ravi ajuda você por e-mail."
            : "Seus posts e suas fotos continuam guardados. Toque em Tentar de novo."}
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="bg-ember hover:bg-ember/90 focus-visible:ring-ring/50 inline-flex min-h-14 items-center justify-center rounded-2xl px-6 text-lg font-semibold text-white focus-visible:ring-3 focus-visible:outline-none"
        >
          Tentar de novo
        </button>
        <Link
          href="/"
          className="focus-visible:ring-ring/50 inline-flex min-h-12 items-center justify-center rounded-2xl border px-6 font-semibold focus-visible:ring-3 focus-visible:outline-none"
        >
          Voltar para o início
        </Link>
        {vezes > 1 && <FalarComAEquipe assunto="uma tela que não abre" />}
      </div>
    </main>
  );
}
