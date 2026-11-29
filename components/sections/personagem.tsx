"use client";

import { Mic, Sparkles, UserRound, Video } from "lucide-react";
import Link from "next/link";
import { AppShell } from "@/components/app/app-shell";
import { Button } from "@/components/ui/button";

/** Lugar reservado (Estúdio → Personagem): o influencer digital do negócio chega aqui. */
export function PersonagemPage() {
  return (
    <AppShell title="Personagem" subtitle="A cara e a voz do seu negócio nas redes, aparecendo todo dia sem você precisar gravar.">
      {(business) => (
        <section
          aria-labelledby="personagem-titulo"
          className="bg-card relative max-w-3xl overflow-hidden rounded-3xl border p-6 sm:p-10"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-[color:var(--area)] opacity-15 blur-3xl"
          />
          <span className="bg-mustard/25 text-foreground inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold tracking-wide uppercase">
            <Sparkles className="size-3.5" aria-hidden="true" /> Em breve
          </span>
          <h2 id="personagem-titulo" className="font-display mt-4 text-3xl tracking-tight sm:text-4xl">
            Em breve: seu influencer digital
          </h2>
          <p className="text-muted-foreground mt-3 max-w-xl">
            Um personagem com o jeito de falar do {business.name}, que apresenta as novidades, responde a dúvida da semana e
            conversa com quem segue vocês — sempre com fotos e vídeos reais da casa e só depois do seu OK.
          </p>
          <ul className="mt-6 grid gap-3 sm:grid-cols-3">
            {[
              { icon: UserRound, title: "Cara própria", text: "Visual e personalidade combinando com a marca" },
              { icon: Mic, title: "Voz da casa", text: "Fala no tom que você já usa com os clientes" },
              { icon: Video, title: "Aparece nos Reels", text: "Apresenta os posts que a Nina monta" },
            ].map(({ icon: Icon, title, text }) => (
              <li key={title} className="bg-background/60 rounded-2xl border p-4">
                <Icon className="size-5 text-[color:var(--area)]" aria-hidden="true" />
                <p className="mt-2 font-medium">{title}</p>
                <p className="text-muted-foreground text-sm">{text}</p>
              </li>
            ))}
          </ul>
          <Button asChild variant="outline" className="mt-6 max-md:min-h-11">
            <Link href="/estudio">Enquanto isso, ver a fila de posts</Link>
          </Button>
        </section>
      )}
    </AppShell>
  );
}
