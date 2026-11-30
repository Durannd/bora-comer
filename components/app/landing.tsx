"use client";

import {
  ArrowRight,
  AtSign,
  BadgeCheck,
  Check,
  Download,
  Globe,
  Loader2,
  MessageCircle,
  Play,
  Send,
  Star,
  Store,
  UserRound,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useDemoSignIn } from "@/hooks/use-demo-sign-in";
import { cn } from "@/lib/utils";
import s from "./landing.module.css";

/**
 * Página inicial pública (QA W02, refeita na L1): o pilar, o produto se montando conforme a rolagem e dois
 * caminhos, a demo de um clique e o cadastro. Aparece em "/" para quem não entrou; quem já entrou vai direto
 * para a Hoje. O `?code=` do link mágico é tratado no AppShell, antes de chegar aqui.
 *
 * Movimento: CSS nativo (scroll-driven animations), sem biblioteca. O estado padrão do CSS é a versão
 * estática e completa; as animações só entram com suporte a `animation-timeline` e sem "reduzir movimento".
 * O texto animado é sempre texto de verdade no DOM (as letras soltas ficam `aria-hidden`, com a frase
 * inteira em `sr-only`).
 */
export function Landing() {
  const demo = useDemoSignIn();
  const heroRef = useRef<HTMLElement>(null);
  usePointerGlow(heroRef);

  const cta = (where: string) => (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
      <button
        type="button"
        className={cn(s.pill, s.pillPrimary)}
        disabled={demo.busy}
        aria-busy={demo.busy}
        onClick={() => void demo.enter()}
        data-where={where}
      >
        <span className={s.pillIcon} aria-hidden="true">
          {demo.busy ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4 fill-current" />}
        </span>
        Ver a demo
      </button>
      <Link href="/novo-negocio" className={cn(s.pill, s.pillGhost)}>
        <Store className="size-4" aria-hidden="true" /> Usar com o meu negócio
        <span className={s.pillArrow} aria-hidden="true">
          <ArrowRight className="size-4" />
        </span>
      </Link>
    </div>
  );

  return (
    <main className={cn("bg-background text-foreground", s.root)}>
      <div className={s.grain} aria-hidden="true" />

      <header className={s.header}>
        <div className={s.headerInner}>
          <Link href="/" className="flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ember/50">
            <span className="bg-mustard grid size-8 place-items-center rounded-full text-lg font-bold text-[#23170f]" aria-hidden="true">
              “
            </span>
            <span className="font-display text-xl tracking-tight">Boca a Boca</span>
          </Link>
          <Link
            href="/entrar"
            className="text-ember hover:bg-ember-soft focus-visible:ring-ember/50 inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium outline-none focus-visible:ring-2"
          >
            Já tenho conta
          </Link>
        </div>
      </header>

      {/* 1. Herói: o pilar em letras grandes que se desfazem em poeira conforme a página desce. */}
      <section ref={heroRef} className={s.hero} aria-labelledby="pilar">
        <div className={s.glow} aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pt-6 pb-16 md:grid-cols-[1.25fr_1fr] md:items-center md:gap-8 md:pt-10">
          <div>
            <p className={cn(s.eyebrow, s.rise)} style={{ "--delay": "0ms" } as CSSProperties}>
              Para todo comércio local
            </p>
            <h1 id="pilar" className={cn("font-display mt-5", s.heroTitle)}>
              <DustText text="Social media e influencer do seu negócio, numa plataforma só." mode="out" accent={["influencer"]} />
            </h1>
            <p className={cn("text-muted-foreground mt-6 max-w-xl text-base sm:text-lg", s.rise)} style={{ "--delay": "120ms" } as CSSProperties}>
              O Boca a Boca escuta o que falam de você, prepara os posts com as suas fotos de verdade e publica. Você só confere e aprova.
            </p>
            <div className={cn("mt-8", s.rise)} style={{ "--delay": "220ms" } as CSSProperties}>
              {cta("topo")}
              <p className="text-muted-foreground mt-3 text-xs">A demo abre a Bora Comer, uma hamburgueria fictícia de Curitiba. Não precisa de cadastro.</p>
            </div>
          </div>

          <HeroCollage />
        </div>
        <p className={s.scrollHint} aria-hidden="true">
          Role para ver
        </p>
      </section>

      {/* 2. Manifesto: as palavras acendem uma a uma, presas na tela enquanto a página desce. */}
      <section className={s.manifestoWrap} aria-label="O que o Boca a Boca faz por você">
        <div className={s.manifestoStage}>
          <p className={cn("font-display mx-auto max-w-4xl px-4", s.manifesto)}>
            <WordsText
              text="Você cuida do balcão. A gente cuida do que falam de você, do que postar e de quando postar. Você só confere e aprova."
              accent={["balcão.", "aprova."]}
            />
          </p>
        </div>
      </section>

      {/* 3. O produto se montando: quatro cenas presas na tela, cada uma se completa com a rolagem. */}
      <section className={s.stageWrap} aria-labelledby="como-titulo">
        <div className={s.stage}>
          <div className="mx-auto w-full max-w-6xl px-4">
            <div className="flex items-end justify-between gap-4">
              <h2 id="como-titulo" className="font-display text-xl tracking-tight sm:text-3xl">
                Como fica no dia a dia
              </h2>
              <ol className={s.rail} aria-hidden="true">
                {SCENES.map((scene, i) => (
                  <li key={scene.key} style={{ "--i": i } as CSSProperties}>
                    <span />
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div className={s.scenes}>
            {SCENES.map((scene, i) => (
              <article key={scene.key} className={s.scene} style={{ "--i": i } as CSSProperties} aria-labelledby={`cena-${scene.key}`}>
                <div className={s.sceneText}>
                  <p className={s.sceneKicker}>
                    {i + 1} de {SCENES.length} · {scene.kicker}
                  </p>
                  <h3 id={`cena-${scene.key}`} className="font-display mt-2 text-[1.75rem] leading-[1.05] tracking-tight sm:text-5xl">
                    {scene.title}
                  </h3>
                  <p className="text-muted-foreground mt-3 max-w-md text-sm sm:mt-4 sm:text-lg">{scene.body}</p>
                </div>
                <div className={s.device}>
                  <div className={s.deviceCore}>{scene.render()}</div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Faixa de fotos que desliza de lado com a rolagem (as fotos da casa viram post). */}
      <section className={s.stripWrap} aria-label="Fotos da casa que viram post">
        <div className={s.strip} aria-hidden="true">
          {STRIP.map((src, i) => (
            <div key={src} className={s.stripItem} style={{ "--k": i % 3 } as CSSProperties}>
              <Image src={`/demo-media/${src}`} alt="" fill sizes="(min-width: 768px) 280px, 46vw" className="object-cover" />
            </div>
          ))}
        </div>
        <p className="font-display mx-auto mt-16 max-w-3xl px-4 text-center text-2xl leading-snug tracking-tight sm:text-4xl">
          As fotos que você já tem viram post, Status e vídeo. <span className="text-ember">Com as fotos da casa.</span>
        </p>
        <p className="mx-auto mt-4 max-w-xl px-4 text-center text-sm text-muted-foreground">
          Na demo, as fotos são de banco de imagem e aparecem marcadas como exemplo.
        </p>
      </section>

      {/* 5. Tudo o que vem junto: cartões que sobem em cascata. */}
      <section className="mx-auto max-w-6xl px-4 py-24 sm:py-32" aria-labelledby="tudo-titulo">
        <p className={s.eyebrow}>Numa plataforma só</p>
        <h2 id="tudo-titulo" className="font-display mt-4 max-w-2xl text-3xl leading-tight tracking-tight sm:text-5xl">
          Tudo que uma agência faria, no seu bolso.
        </h2>
        <ul className={s.bento}>
          {FEATURES.map((f, i) => (
            <li key={f.title} className={cn(s.card, f.wide === 2 && s.cardWide, f.wide === 3 && s.cardFull)} style={{ "--k": i } as CSSProperties}>
              <div className={s.cardCore}>
                <span className={s.cardIcon} aria-hidden="true">
                  <f.icon className="size-5" />
                </span>
                <h3 className="font-display mt-5 text-xl tracking-tight sm:text-2xl">{f.title}</h3>
                <p className="text-muted-foreground mt-2 text-sm sm:text-base">{f.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* 6. Fecho: "Bora?" se monta a partir da poeira, com os dois caminhos. */}
      <section className={s.finale} aria-labelledby="fecho-titulo">
        <div className="mx-auto flex max-w-4xl flex-col items-center px-4 text-center">
          <Image
            src="/characters/thumbs/seu-bora-feliz.png"
            alt="Seu Bora, o personagem da Bora Comer, sorrindo"
            width={160}
            height={160}
            sizes="160px"
            className={s.finaleChar}
          />
          <h2 id="fecho-titulo" className={cn("font-display", s.finaleTitle)}>
            <DustText text="Bora?" mode="in" accent={["Bora?"]} />
          </h2>
          <p className="text-muted-foreground mt-4 max-w-xl text-base sm:text-lg">
            Abra a demo e veja a Bora Comer funcionando agora. Ou comece com o seu negócio, leva poucos minutos.
          </p>
          <div className="mt-8 flex flex-col items-center gap-4">
            {cta("fim")}
            <Link
              href="/entrar"
              className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
            >
              Já tenho conta
            </Link>
          </div>
        </div>
        <footer className="text-muted-foreground mx-auto mt-24 flex max-w-6xl items-center justify-between px-4 text-xs">
          <span className="font-display text-foreground text-base">Boca a Boca</span>
          <span>Social media e influencer do seu negócio</span>
        </footer>
      </section>

      {demo.error && (
        <p role="alert" className={s.toast}>
          {demo.error}
        </p>
      )}
    </main>
  );
}

/* ------------------------------------------------------------------------------------------------ */

/** Número pseudoaleatório estável por índice (mesmo valor no servidor e no navegador). */
function rand(i: number, salt: number) {
  let h = Math.imul(i + 1, 2654435761) ^ Math.imul(salt + 7, 1597334677);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h ^= h >>> 13;
  return ((h >>> 0) % 10000) / 10000;
}

/**
 * Texto em letras soltas. `out`: as letras se desfazem em poeira ao rolar (herói). `in`: chegam espalhadas e
 * se juntam ao entrar na tela (fecho). A frase inteira fica em `sr-only` para leitor de tela e busca.
 */
function DustText({ text, mode, accent = [] }: { text: string; mode: "out" | "in"; accent?: string[] }) {
  const words = text.split(" ");
  const total = text.replace(/ /g, "").length;
  let n = 0;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className={mode === "out" ? s.dustOut : s.dustIn}>
        {words.map((word, w) => (
          <span key={w} className={cn(s.word, accent.includes(word) && s.accent)}>
            {Array.from(word).map((ch) => {
              const i = n++;
              const order = i / Math.max(1, total - 1);
              const style = {
                "--dx": `${Math.round((rand(i, 1) - 0.35) * (mode === "out" ? 260 : 340))}px`,
                "--dy": `${Math.round(-40 - rand(i, 2) * (mode === "out" ? 220 : 160))}px`,
                "--r": `${Math.round((rand(i, 3) - 0.5) * 90)}deg`,
                "--d": (order * 0.7 + rand(i, 4) * 0.3).toFixed(3),
              } as CSSProperties;
              return (
                <span key={i} className={s.ch} style={style}>
                  {ch}
                </span>
              );
            })}
            {w < words.length - 1 ? " " : null}
          </span>
        ))}
      </span>
    </>
  );
}

/** Parágrafo cujas palavras acendem em sequência com a rolagem. */
function WordsText({ text, accent = [] }: { text: string; accent?: string[] }) {
  const words = text.split(" ");
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {words.map((word, i) => {
          const start = (i / words.length) * 78;
          return (
            <span
              key={i}
              className={cn(s.lit, accent.includes(word) && s.accent)}
              style={{ "--s": `${start.toFixed(2)}%`, "--e": `${(start + 9).toFixed(2)}%` } as CSSProperties}
            >
              {word}{" "}
            </span>
          );
        })}
      </span>
    </>
  );
}

/** Colagem do herói: foto, avaliação e o selo de publicado, flutuando em velocidades diferentes. */
function HeroCollage() {
  return (
    <div className={s.collage} aria-hidden="true">
      <div className={cn(s.collagePhoto, s.float1)}>
        <Image
          src="/demo-media/smash-burger.jpg"
          alt=""
          fill
          sizes="(min-width: 768px) 360px, 70vw"
          className="object-cover"
          fetchPriority="high"
          loading="eager"
        />
        <span className={s.photoTag}>
          <BadgeCheck className="size-3.5" /> Publicado no Instagram
        </span>
      </div>
      <div className={cn(s.collageSmall, s.float2)}>
        <Image src="/demo-media/milkshake.jpg" alt="" fill sizes="160px" className="object-cover" />
      </div>
      <div className={cn(s.collageReview, s.float3)}>
        <div className="flex items-center gap-0.5">
          {Array.from({ length: 5 }, (_, i) => (
            <Star key={i} className="fill-mustard text-mustard size-3.5" />
          ))}
        </div>
        <p className="mt-1.5 text-[13px] leading-snug">“Melhor smash do bairro.”</p>
        <p className="text-basil mt-1.5 flex items-center gap-1 text-[11px] font-medium">
          <Check className="size-3" /> Respondido
        </p>
      </div>
    </div>
  );
}

/** Camada de uma cena: aparece num ponto da rolagem da cena (`at`, em % do trecho dela). */
function Step({ at, className, children, pop }: { at: number; className?: string; children: ReactNode; pop?: boolean }) {
  return (
    <div className={cn(pop ? s.pop : s.step, className)} style={{ "--a": `${at}%` } as CSSProperties}>
      {children}
    </div>
  );
}

const SCENES: { key: string; kicker: string; title: string; body: string; render: () => ReactNode }[] = [
  {
    key: "avaliacoes",
    kicker: "Avaliações",
    title: "Toda avaliação chega com a resposta pronta.",
    body: "No seu tom, citando o que o cliente falou. Você lê, aprova e pronto.",
    render: () => (
      <div className="flex h-full flex-col gap-3 p-4">
        <div className="bg-background rounded-2xl p-4">
          <div className="flex items-center gap-2">
            <span className="bg-ember-soft text-ember grid size-8 place-items-center rounded-full text-sm font-semibold">J</span>
            <div className="min-w-0">
              <p className="text-sm font-medium">Júlia M.</p>
              <div className="flex items-center gap-0.5">
                {Array.from({ length: 5 }, (_, i) => (
                  <Star key={i} className="fill-mustard text-mustard size-3" aria-hidden="true" />
                ))}
                <span className="text-muted-foreground ml-1 text-[11px]">no Google</span>
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm">“Melhor smash do bairro, mas a fila no sábado foi longa.”</p>
        </div>
        <Step at={30} className="bg-ember-soft/70 ml-6 rounded-2xl p-4">
          <p className="text-ember flex items-center gap-1 text-[11px] font-semibold tracking-wide uppercase">
            <MessageCircle className="size-3.5" aria-hidden="true" /> Resposta pronta
          </p>
          <p className={cn("mt-2 text-sm", s.write)}>
            Obrigado, Júlia! Sábado agora tem senha pelo WhatsApp, a espera ficou bem menor. Volte sempre!
          </p>
        </Step>
        <Step at={62} pop className="mt-auto self-end">
          <span className="bg-basil inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white">
            <Check className="size-3.5" aria-hidden="true" /> Aprovado e respondido
          </span>
        </Step>
      </div>
    ),
  },
  {
    key: "instagram",
    kicker: "Instagram",
    title: "Sua foto vira post. E o post vai pro ar sozinho.",
    body: "Legenda, horário bom e publicação automática no Instagram, depois do seu ok.",
    render: () => (
      <div className="flex h-full flex-col p-3">
        <div className="flex items-center gap-2 px-1 pb-2">
          <span className="bg-mustard size-6 rounded-full" />
          <span className="text-xs font-semibold">boracomer</span>
          <span className="text-muted-foreground ml-auto text-[11px]">Sexta, 17h</span>
        </div>
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl">
          <div className={cn("absolute inset-0", s.zoom)}>
            <Image src="/demo-media/burger-duplo.jpg" alt="Hambúrguer duplo da Bora Comer" fill sizes="(min-width: 768px) 340px, 80vw" className="object-cover" />
          </div>
          <Step at={66} pop className="absolute top-3 left-3">
            <span className="text-foreground inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold shadow-sm">
              <BadgeCheck className="text-basil size-4" aria-hidden="true" /> Publicado no Instagram
            </span>
          </Step>
        </div>
        <Step at={34} className="px-1 pt-3">
          <p className="text-sm leading-snug">
            <span className="font-semibold">boracomer</span> Sexta é dia de smash duplo. Passa aqui depois do trabalho?
          </p>
          <p className="text-muted-foreground mt-1 text-[11px]">#curitiba #smashburger</p>
        </Step>
      </div>
    ),
  },
  {
    key: "conversa",
    kicker: "Telegram e WhatsApp",
    title: "Manda uma mensagem. O post sai do outro lado.",
    body: "Peça pelo Telegram ou pelo WhatsApp, do jeito que você fala. Ele prepara, mostra e publica.",
    render: () => (
      <div className="flex h-full flex-col gap-2.5 p-4">
        <p className="text-muted-foreground flex items-center justify-center gap-1.5 pb-1 text-[11px] font-medium">
          <Send className="size-3.5" aria-hidden="true" /> Conversa com o Boca a Boca
        </p>
        <Step at={6} className="bg-basil/90 max-w-[85%] self-end rounded-2xl rounded-br-md px-3.5 py-2.5 text-sm text-white">
          Posta o milkshake com a promo de hoje
        </Step>
        <Step at={30} className="bg-background max-w-[88%] self-start rounded-2xl rounded-bl-md p-2.5 text-sm">
          <p className="px-1 pb-2">Feito! Ficou assim:</p>
          <div className="flex gap-2.5">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-xl">
              <Image src="/demo-media/milkshake.jpg" alt="Milkshake da Bora Comer" fill sizes="64px" className="object-cover" />
            </div>
            <p className="text-[13px] leading-snug">Hoje o milkshake sai pela metade com qualquer burger. Só hoje!</p>
          </div>
        </Step>
        <Step at={54} className="bg-basil/90 max-w-[60%] self-end rounded-2xl rounded-br-md px-3.5 py-2.5 text-sm text-white">
          Pode publicar
        </Step>
        <Step at={72} pop className="mt-auto self-center">
          <span className="bg-foreground text-background inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold">
            <BadgeCheck className="size-4" aria-hidden="true" /> No ar no Instagram
          </span>
        </Step>
      </div>
    ),
  },
  {
    key: "personagem",
    kicker: "Personagem",
    title: "Sua marca ganha um rosto. E ele fala por você.",
    body: "O Seu Bora é o influencer da Bora Comer. O seu negócio ganha um personagem próprio, com vídeo pronto para baixar.",
    render: () => (
      <div className="relative flex h-full flex-col overflow-hidden">
        <div className="from-ember-soft absolute inset-0 bg-gradient-to-b to-[#f6d2b8]" />
        <Step at={30} pop className="relative z-10 mx-4 mt-4 self-start">
          <span className="bg-card inline-block rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm font-medium shadow-sm">Hoje tem smash duplo. Bora?</span>
        </Step>
        <div className={cn("relative min-h-0 flex-1", s.rise2)}>
          <Image
            src="/characters/thumbs/seu-bora.png"
            alt="Seu Bora, o personagem da Bora Comer"
            fill
            sizes="(min-width: 768px) 340px, 80vw"
            className="object-contain object-bottom"
          />
        </div>
        <Step at={60} className="bg-card/95 relative z-10 grid grid-cols-2 gap-2 p-3">
          <span className="bg-background inline-flex items-center justify-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold">
            <Download className="size-3.5" aria-hidden="true" /> Para o Status
          </span>
          <span className="bg-background inline-flex items-center justify-center gap-1.5 rounded-full px-2 py-2 text-xs font-semibold">
            <Download className="size-3.5" aria-hidden="true" /> Para o TikTok
          </span>
        </Step>
      </div>
    ),
  },
];

const STRIP = [
  "smash-crosta.jpg",
  "batata-rustica.jpg",
  "amigos-comendo.jpg",
  "burger-costela.jpg",
  "cozinha-bastidor.jpg",
  "combo-burger-batata.jpg",
  "salao.jpg",
  "delivery-sacola.jpg",
];

const FEATURES: { icon: typeof Star; title: string; body: string; wide?: 2 | 3 }[] = [
  {
    icon: AtSign,
    title: "Publica sozinho no Instagram",
    body: "Você aprova o post e ele entra no ar no horário bom, sem abrir o aplicativo.",
    wide: 2,
  },
  { icon: Send, title: "Comande pelo Telegram ou WhatsApp", body: "Mande a foto ou um pedido simples. A resposta volta pronta para aprovar." },
  { icon: UserRound, title: "Um personagem para a marca", body: "Um rosto que aparece nos vídeos e fala do seu jeito." },
  { icon: Download, title: "Baixe para Status e TikTok", body: "Vídeo e imagem no formato certo, prontos para postar onde quiser." },
  { icon: Star, title: "Avaliações com resposta pronta", body: "Google e redes num lugar só, cada uma já com a resposta escrita." },
  {
    icon: Globe,
    title: "Uma página para o ChatGPT e o Google",
    body: "Quando alguém pergunta onde comer bem no bairro, os assistentes encontram o seu negócio, com horário, cardápio e o que dizem de você.",
    wide: 3,
  },
];

/** Brilho suave que segue o ponteiro no herói (só com mouse e sem "reduzir movimento"). */
function usePointerGlow(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", `${e.clientX - r.left}px`);
        el.style.setProperty("--my", `${e.clientY - r.top}px`);
      });
    };
    el.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", onMove);
    };
  }, [ref]);
}
