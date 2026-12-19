import Link from "next/link";
import type { ReactNode } from "react";

/** Moldura das páginas públicas de privacidade, termos e exclusão de dados. */
export function LegalPage({ title, updatedAt, children }: { title: string; updatedAt: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:py-16">
      <Link href="/" className="font-display text-ember inline-flex min-h-11 items-center text-lg">
        Ravi
      </Link>
      <h1 className="font-display mt-4 text-3xl tracking-tight sm:text-4xl">{title}</h1>
      <p className="text-muted-foreground mt-2 text-sm">Atualizado em {updatedAt}</p>
      <div className="mt-8 space-y-8 text-base leading-relaxed">{children}</div>
      <nav aria-label="Páginas legais" className="mt-12 flex flex-wrap gap-x-6 border-t pt-4 text-sm">
        <LegalLink href="/privacidade">Privacidade</LegalLink>
        <LegalLink href="/termos">Termos de uso</LegalLink>
        <LegalLink href="/excluir-dados">Excluir meus dados</LegalLink>
      </nav>
    </main>
  );
}

function LegalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex min-h-11 items-center underline underline-offset-4">
      {children}
    </Link>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-display text-xl tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

export function LegalList({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}
