import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Página não encontrada · Ravi" };

/** W12 · 404 em português, com caminho de volta (antes era a página padrão do Next, em inglês). */
export default function NotFound() {
  return (
    <main className="bg-background flex min-h-screen items-center justify-center px-4 py-10">
      <div className="max-w-sm text-center">
        <h1 className="font-display text-3xl leading-tight">Essa página não existe</h1>
        <p className="text-muted-foreground mt-3 text-base">O endereço pode ter mudado ou ter sido digitado com erro. Nada seu se perdeu.</p>
        <Link
          href="/"
          className="bg-ember hover:bg-ember/90 focus-visible:ring-ring/50 mt-6 inline-flex min-h-14 items-center justify-center rounded-2xl px-6 text-lg font-semibold text-white focus-visible:ring-3 focus-visible:outline-none"
        >
          Voltar para o início
        </Link>
      </div>
    </main>
  );
}
