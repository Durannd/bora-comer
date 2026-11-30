"use client";

import { CalendarCheck, Check, Heart, Loader2, MessageCircle, Play, Star, Store } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";

/**
 * Página inicial pública (QA W02): o que é o produto, três telas de exemplo e dois caminhos, a demo de
 * um clique e o cadastro. Aparece em "/" para quem não entrou; quem já entrou vai direto para a Hoje.
 */
export function Landing() {
  const demo = useDemoSignIn();

  return (
    <main className="bg-background min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2">
          <span
            className="bg-mustard text-sidebar-primary-foreground grid size-9 place-items-center rounded-full text-lg font-bold"
            aria-hidden="true"
          >
            “
          </span>
          <span className="font-display text-2xl tracking-tight">Boca a Boca</span>
        </div>
        <Link
          href="/entrar"
          className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center rounded-md px-2 text-sm font-medium outline-none focus-visible:ring-2"
        >
          Já tenho conta
        </Link>
      </header>

      <section className="mx-auto max-w-5xl px-4 pt-6 pb-10 sm:pt-12">
        <p className="text-ember mb-3 text-sm font-medium">Para restaurante, loja, salão, pet shop, oficina e todo comércio local</p>
        <h1 className="font-display max-w-3xl text-4xl leading-tight tracking-tight sm:text-5xl">
          Social media e influencer do seu negócio, numa plataforma só.
        </h1>
        <p className="text-muted-foreground mt-4 max-w-2xl text-base sm:text-lg">
          O Boca a Boca escuta o que falam de você na internet, mostra o que ajustar e prepara os posts com as suas fotos de verdade. Você
          só confere e aprova.
        </p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Button
            size="lg"
            className="bg-ember hover:bg-ember/90 h-12 px-6 text-base text-white"
            disabled={demo.busy}
            aria-busy={demo.busy}
            onClick={() => void demo.enter()}
          >
            {demo.busy ? <Loader2 className="animate-spin" /> : <Play />} Ver a demo
          </Button>
          <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
            <Link href="/novo-negocio">
              <Store /> Usar com o meu negócio
            </Link>
          </Button>
        </div>
        {demo.error && (
          <p role="alert" className="text-destructive mt-3 text-sm">
            {demo.error}
          </p>
        )}
        <p className="text-muted-foreground mt-3 text-xs">
          A demo abre a Bora Comer, uma hamburgueria fictícia de Curitiba. Não precisa de cadastro.
        </p>
      </section>

      <section aria-labelledby="telas-titulo" className="mx-auto max-w-5xl px-4 pb-16">
        <h2 id="telas-titulo" className="font-display mb-5 text-2xl tracking-tight">
          Como fica no dia a dia
        </h2>
        <div className="grid gap-5 md:grid-cols-3">
          <Shot title="Avaliações respondidas" caption="Cada avaliação nova chega com uma resposta pronta, no seu tom.">
            <div className="mb-2 flex items-center gap-1" aria-label="5 estrelas">
              {Array.from({ length: 5 }, (_, i) => (
                <Star key={i} className="fill-mustard text-mustard size-4" aria-hidden="true" />
              ))}
              <span className="text-muted-foreground ml-1 text-xs">Google</span>
            </div>
            <p className="text-sm">“Melhor smash do bairro, mas a fila no sábado foi longa.”</p>
            <div className="bg-muted mt-3 rounded-lg p-3 text-sm">
              <p className="text-muted-foreground mb-1 flex items-center gap-1 text-xs">
                <MessageCircle className="size-3.5" aria-hidden="true" /> Resposta sugerida
              </p>
              Obrigado, Júlia! Sábado agora tem senha pelo WhatsApp para a espera ficar menor. Volte sempre!
            </div>
            <MockButton>Aprovar resposta</MockButton>
          </Shot>

          <Shot title="Post pronto com a sua foto" caption="Os posts usam as fotos da casa, com legenda e horário sugerido.">
            <div className="relative aspect-[4/5] overflow-hidden rounded-lg">
              <Image
                src="/demo-media/smash-burger.jpg"
                alt="Foto de um hambúrguer da demo"
                fill
                sizes="(min-width: 768px) 300px, 90vw"
                className="object-cover"
              />
            </div>
            <p className="mt-3 text-sm">Sexta é dia de smash duplo. Passa aqui depois do trabalho?</p>
            <p className="text-muted-foreground mt-1 flex items-center gap-1 text-xs">
              <Heart className="size-3.5" aria-hidden="true" /> Sugerido para sexta, 17h
            </p>
            <MockButton>Aprovar e publicar</MockButton>
          </Shot>

          <Shot title="Plano da semana" caption="Poucas ações, da mais importante para a menos, com o motivo de cada uma.">
            <ul className="space-y-3 text-sm">
              {[
                ["Responder 4 avaliações da semana", "Clientes notam quem responde"],
                ["Post do combo de sexta", "É o dia com mais pedidos"],
                ["Avisar da senha na fila de sábado", "Reclamação que mais aparece"],
              ].map(([task, why], i) => (
                <li key={task} className="flex gap-2">
                  <span
                    className={
                      i === 0
                        ? "bg-basil grid size-5 shrink-0 place-items-center rounded-full text-white"
                        : "grid size-5 shrink-0 place-items-center rounded-full border"
                    }
                    aria-hidden="true"
                  >
                    {i === 0 && <Check className="size-3" />}
                  </span>
                  <span>
                    <span className="block font-medium">{task}</span>
                    <span className="text-muted-foreground text-xs">{why}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground mt-4 flex items-center gap-1 text-xs">
              <CalendarCheck className="size-3.5" aria-hidden="true" /> 1 de 3 feitas
            </p>
          </Shot>
        </div>
      </section>
    </main>
  );
}

function Shot({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <figure className="flex flex-col">
      <div className="bg-card flex-1 rounded-2xl border p-4 shadow-sm">
        <p className="mb-3 text-xs font-semibold tracking-wide uppercase">{title}</p>
        {children}
      </div>
      <figcaption className="text-muted-foreground mt-2 text-sm">{caption}</figcaption>
    </figure>
  );
}

/** Botão de mentira da tela de exemplo: só ilustra, não é clicável. */
function MockButton({ children }: { children: ReactNode }) {
  return (
    <span className="bg-ember mt-3 inline-flex rounded-md px-3 py-1.5 text-xs font-medium text-white" aria-hidden="true">
      {children}
    </span>
  );
}
