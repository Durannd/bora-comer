import {
  ArrowUpRight,
  AtSign,
  BadgeCheck,
  Check,
  Download,
  Globe,
  MessageCircle,
  Send,
  ShoppingBag,
  Star,
  UserRound,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { HeroGlow, LandingCta } from "@/components/app/landing-cta";
import { FAQ, LINKS, PLANS, RESEARCH } from "@/lib/site";
import { cn } from "@/lib/utils";
import s from "./landing.module.css";

/**
 * Página inicial pública (QA W02, refeita na L1): o pilar, o produto se montando conforme a rolagem e dois
 * caminhos, a demo de um clique e o cadastro. Componente de servidor: todo o texto sai pronto no HTML, sem
 * depender de JavaScript. Só os botões e o brilho do herói são do navegador (landing-cta.tsx).
 *
 * Movimento: CSS nativo (scroll-driven animations), sem biblioteca. O estado padrão do CSS é a versão
 * estática e completa; as animações só entram com suporte a `animation-timeline` e sem "reduzir movimento".
 */
export function Landing() {
  return (
    <main className={cn("bg-background text-foreground", s.root)}>
      <div className={s.grain} aria-hidden="true" />

      <header className={s.header}>
        <div className={s.headerInner}>
          <Link href="/" className="flex items-center gap-2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ember/50">
            <span className={s.mark} aria-hidden="true" />
            <span className="font-display text-xl tracking-tight">Ravi</span>
          </Link>
          <nav aria-label="Seções da página" className="flex items-center">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className={cn(s.navLink, "hidden md:inline-flex")}>
                {n.label}
              </a>
            ))}
            <Link href="/entrar" prefetch={false} className={cn(s.navLink, s.navStrong)}>
              Já tenho conta
            </Link>
          </nav>
        </div>
      </header>

      {/* 1. Herói: o pilar em letras grandes que se desfazem em poeira conforme a página desce. */}
      <section className={s.hero} aria-labelledby="pilar">
        <HeroGlow />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 pt-6 pb-16 md:grid-cols-[1.25fr_1fr] md:items-center md:gap-8 md:pt-10">
          <div>
            <p className={cn(s.eyebrow, s.rise)} style={{ "--delay": "0ms" } as CSSProperties}>
              Para todo comércio local
            </p>
            <h1 id="pilar" className={cn("font-display mt-5", s.heroTitle)}>
              Social media e influencer do seu negócio, numa plataforma só.
            </h1>
            <p className={cn("text-muted-foreground mt-6 max-w-xl text-base sm:text-lg", s.rise)} style={{ "--delay": "120ms" } as CSSProperties}>
              O Ravi cria os posts com as suas fotos, deixa pronta a resposta de cada avaliação, publica no Instagram e ajuda o cliente a fechar pedido na vitrine. Você pede por mensagem e dá o ok.
            </p>
            <div className={cn("mt-8", s.rise)} style={{ "--delay": "220ms" } as CSSProperties}>
              <LandingCta where="topo" describedBy="demo-nota" />
              <p id="demo-nota" className="text-muted-foreground mt-3 text-xs">
                A demo abre a Bora Comer, uma hamburgueria fictícia de Curitiba. Não precisa de cadastro.{" "}
                <Link href="/loja/bora-comer" prefetch={false} className="text-ember font-medium underline underline-offset-4">
                  Veja também a vitrine do comprador
                </Link>
                .
              </p>
            </div>
          </div>

          <HeroCollage />
        </div>
        <p className={s.scrollHint} aria-hidden="true">
          Role para ver
        </p>
      </section>

      {/* O que é, para quem e o que muda: em texto direto, para gente e para IA. */}
      <section className={s.plain} aria-labelledby="oque-titulo">
        <h2 id="oque-titulo" className={cn("font-display", s.plainTitle)}>
          O que é o Ravi
        </h2>
        <div className={s.plainBody}>
          <p className="text-lg leading-relaxed sm:text-2xl sm:leading-relaxed">
            O Ravi é um social media com IA para o pequeno negócio. Ele lê as avaliações, responde clientes, cria os posts, publica no
            Instagram e mostra qual ação virou pedido.
          </p>
          <div className={s.facts}>
            {FACTS.map((f) => (
              <div key={f.term}>
                <h3>{f.term}</h3>
                <p>{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. Manifesto: as palavras acendem uma a uma, presas na tela enquanto a página desce. */}
      <section className={s.manifestoWrap} aria-label="O que o Ravi faz por você">
        <div className={s.manifestoStage}>
          <p className={cn("font-display mx-auto max-w-4xl px-4", s.manifesto)}>
              Você cuida do balcão. A gente cuida do que falam de você, do que postar e de quando postar. Você só confere e aprova.
          </p>
        </div>
      </section>

      {/* 3. O produto se montando: quatro cenas presas na tela, cada uma se completa com a rolagem. */}
      <section id="como-funciona" className={s.stageWrap} aria-labelledby="como-titulo">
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
                    {`${i + 1} de ${SCENES.length} · ${scene.kicker}`}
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
        <div className={s.strip}>
          {STRIP.map(({ src, alt }, i) => (
            <div key={src} className={s.stripItem} style={{ "--k": i % 3 } as CSSProperties}>
              <Image src={`/demo-media/${src}`} alt={alt} fill sizes="(min-width: 768px) 280px, 46vw" className="object-cover" />
            </div>
          ))}
        </div>
        <p className="font-display mx-auto mt-16 max-w-3xl px-4 text-center text-2xl leading-snug tracking-tight sm:text-4xl">
          As fotos que você já tem viram post, Status e vídeo.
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

      {/* Por que importa: números de fora, cada um com a fonte ao lado. */}
      <section className={s.dark} aria-labelledby="porque-titulo">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:py-32">
          <h2 id="porque-titulo" className={cn("font-display", s.darkTitle)}>
            O cliente olha o Instagram antes de sair de casa.
          </h2>
          <ul className={s.numbers}>
            {NUMBERS.map((n) => (
              <li key={n.value}>
                <p className={cn("font-display", s.number)}>{n.value}</p>
                <p className={s.numberText}>{n.text}</p>
                <a href={n.href} target="_blank" rel="noreferrer" className={s.source}>
                  {`Fonte: ${n.source}`}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Prova: só o que dá para abrir e conferir. Sem depoimento, porque ainda não há cliente pagante. */}
      <section id="prova" className={s.plain} aria-labelledby="prova-titulo">
        <div>
          <h2 id="prova-titulo" className={cn("font-display", s.plainTitle)}>
            Já funciona. Pode conferir.
          </h2>
          <p className="text-muted-foreground mt-4 max-w-sm text-base">
            O Ravi está em fase piloto e ainda não tem clientes pagantes. Por isso, aqui só entra o que você consegue abrir e ver.
          </p>
        </div>
        <ul className={s.proofs}>
          {PROOFS.map((p) => (
            <li key={p.title}>
              <a href={p.href} target="_blank" rel="noreferrer" className={s.proof}>
                <h3 className="font-display text-xl tracking-tight sm:text-2xl">{p.title}</h3>
                <p className="text-muted-foreground mt-1 text-sm sm:text-base">{p.text}</p>
                <span className={s.proofLink}>
                  {p.link} <ArrowUpRight className="size-4" aria-hidden="true" />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      {/* Pesquisa: conversas de descoberta com donos. Não é depoimento nem cliente do Ravi. */}
      <section id="pesquisa" className={s.plain} aria-labelledby="pesquisa-titulo">
        <div>
          <h2 id="pesquisa-titulo" className={cn("font-display", s.plainTitle)}>
            {RESEARCH.title}
          </h2>
          <p className="text-muted-foreground mt-4 max-w-sm text-base">{RESEARCH.intro}</p>
          <p className="text-muted-foreground mt-3 max-w-sm text-sm">{RESEARCH.note}</p>
        </div>
        <div className={s.faq}>
          {RESEARCH.findings.map((r) => (
            <article key={r.who}>
              <h3 className="text-base font-semibold sm:text-lg">{r.who}</h3>
              <p className="text-muted-foreground mt-2 text-base leading-relaxed">{r.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Preços previstos (docs/modelo-de-negocio.md). */}
      <section id="precos" className="relative z-[2] mx-auto max-w-6xl scroll-mt-24 px-4 py-24 sm:py-32" aria-labelledby="precos-titulo">
        <h2 id="precos-titulo" className="font-display max-w-2xl text-3xl leading-tight tracking-tight sm:text-5xl">
          Grátis no piloto. Depois, a partir de R$ 89 por mês.
        </h2>
        <p className="text-muted-foreground mt-4 max-w-xl text-base sm:text-lg">
          Hoje você usa sem pagar e sem cartão. Estes são os planos previstos para depois do piloto.
        </p>
        <ul className={s.plans}>
          {PLANS.map((p) => (
            <li key={p.name} className={cn(s.plan, p.featured && s.planFeatured)}>
              <h3 className="font-display text-2xl tracking-tight">{p.name}</h3>
              <p className={s.planAudience}>{p.audience}</p>
              <p className={cn("font-display", s.planPrice)}>{`R$ ${p.price}`}</p>
              <p className={s.planUnit}>{p.unit}</p>
              <ul className={s.planItems}>
                {p.items.map((item) => (
                  <li key={item}>
                    <Check className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {item}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      <section id="perguntas" className={s.plain} aria-labelledby="perguntas-titulo">
        <h2 id="perguntas-titulo" className={cn("font-display", s.plainTitle)}>
          Perguntas comuns
        </h2>
        <div className={s.faq}>
          {FAQ.map((f) => (
            <article key={f.q}>
              <h3 className="text-base font-semibold sm:text-lg">{f.q}</h3>
              <p className="text-muted-foreground mt-2 text-base leading-relaxed">{f.a}</p>
            </article>
          ))}
        </div>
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
            Bora?
          </h2>
          <p className="text-muted-foreground mt-4 max-w-xl text-base sm:text-lg">
            Abra a demo e veja a Bora Comer funcionando agora. Ou comece com o seu negócio, leva poucos minutos.
          </p>
          <div className="mt-8 flex flex-col items-center gap-4">
            <LandingCta where="fim" />
            <Link
              href="/entrar"
              prefetch={false}
              className="text-ember focus-visible:ring-ember/50 inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
            >
              Já tenho conta
            </Link>
          </div>
        </div>
        <footer className="text-muted-foreground mx-auto mt-24 flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 text-sm">
          <span className="font-display text-foreground text-base">Ravi</span>
          <span>Feito por Ricael, Yuki e Hanna no Hack Brasil 2026</span>
          <nav aria-label="Links do projeto" className="flex flex-wrap gap-5">
            <Link href="/privacidade" className={s.footLink}>
              Privacidade
            </Link>
            <Link href="/termos" className={s.footLink}>
              Termos
            </Link>
            <a href={LINKS.instagram} target="_blank" rel="noreferrer" className={s.footLink}>
              Instagram
            </a>
            <a href={LINKS.video} target="_blank" rel="noreferrer" className={s.footLink}>
              Vídeo
            </a>
            <a href={LINKS.repo} target="_blank" rel="noreferrer" className={s.footLink}>
              Código
            </a>
          </nav>
        </footer>
      </section>

    </main>
  );
}

/* ------------------------------------------------------------------------------------------------ */

/** Colagem do herói: foto, avaliação e o selo de publicado, flutuando em velocidades diferentes. */
function HeroCollage() {
  return (
    <div className={s.collage}>
      <div className={cn(s.collagePhoto, s.float1)}>
        <Image
          src="/demo-media/smash-burger.jpg"
          alt="Post de hambúrguer criado na demo"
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
        <Image src="/demo-media/milkshake.jpg" alt="Milkshake da demo" fill sizes="160px" className="object-cover" />
      </div>
      <div className={cn(s.collageReview, s.float3)}>
        <div className="flex items-center gap-0.5">
          {Array.from({ length: 5 }, (_, i) => (
            <Star key={i} className="fill-mustard text-mustard size-3.5" />
          ))}
        </div>
        <p className="text-muted-foreground mt-1 text-[11px]">Exemplo da demo</p>
        <p className="mt-1 text-[13px] leading-snug">“Melhor smash do bairro.”</p>
        <p className="text-basil mt-1.5 flex items-center gap-1 text-[11px] font-medium">
          <Check className="size-3" /> Resposta pronta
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
    body: "No seu tom, citando o que o cliente falou. Você aprova, e um botão copia a resposta e abre o Google ou o iFood no mesmo toque. É só colar.",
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
                <span className="text-muted-foreground ml-1 text-[11px]">exemplo da demo</span>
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
            Obrigado, Júlia! Que bom que você gostou do smash. O recado sobre a fila de sábado já foi para a equipe. Volte sempre!
          </p>
        </Step>
        <Step at={62} pop className="mt-auto self-end">
          <span className="bg-basil inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white">
            <Check className="size-3.5" aria-hidden="true" /> Aprovada, pronta para colar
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
          <Send className="size-3.5" aria-hidden="true" /> Conversa com o Ravi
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
  { src: "smash-crosta.jpg", alt: "Hambúrguer smash com a crosta dourada" },
  { src: "batata-rustica.jpg", alt: "Porção de batata rústica" },
  { src: "amigos-comendo.jpg", alt: "Amigos comendo juntos na mesa" },
  { src: "burger-costela.jpg", alt: "Hambúrguer de costela" },
  { src: "cozinha-bastidor.jpg", alt: "Bastidor da cozinha" },
  { src: "combo-burger-batata.jpg", alt: "Combo de hambúrguer com batata" },
  { src: "salao.jpg", alt: "Salão do restaurante" },
  { src: "delivery-sacola.jpg", alt: "Sacola de entrega" },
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
  { icon: ShoppingBag, title: "Vitrine que vira pedido", body: "O cliente pergunta, escolhe e paga por um link. Você vê qual post ou conversa gerou a venda." },
  { icon: Star, title: "Avaliações com resposta pronta", body: "Google e redes num lugar só. Um toque copia a resposta e abre o Google ou o iFood. Você cola." },
  {
    icon: Globe,
    title: "Uma página para o ChatGPT e o Google",
    body: "Uma página pronta para ser encontrada pelo Google e por assistentes de IA, com horário, cardápio e o que dizem de você.",
    wide: 3,
  },
];

const NAV = [
  { href: "#como-funciona", label: "Como funciona" },
  { href: "#precos", label: "Preços" },
  { href: "#perguntas", label: "Perguntas" },
];

const FACTS = [
  { term: "Para quem", text: "Restaurante, salão, barbearia, pet shop, loja. Todo comércio de bairro sem equipe de marketing." },
  { term: "O que você faz", text: "Manda a foto ou o pedido pelo Telegram ou WhatsApp. Lê a prévia e dá o ok." },
  { term: "O que você ganha", text: "Posts toda semana, avaliações respondidas e pedidos rastreados até a campanha, sem contratar uma agência." },
];

const NUMBERS = [
  {
    value: "70%",
    text: "das pessoas já foram a um restaurante depois de ver o lugar no Instagram.",
    source: "Brazil Panels, na CNN Brasil",
    href: "https://www.cnnbrasil.com.br/viagemegastronomia/gastronomia/instagram-e-decisivo-para-clientes-escolherem-restaurantes-diz-pesquisa/",
  },
  {
    value: "24%",
    text: "das avaliações têm resposta, mesmo nas grandes redes de restaurantes.",
    source: "Harmo, no Mercado&Consumo",
    href: "https://mercadoeconsumo.com.br/05/07/2024/noticias/restaurantes-respondem-apenas-24-das-avaliacoes-feitas-pelos-clientes/",
  },
  {
    value: "82%",
    text: "dos pequenos negócios usam o WhatsApp como canal principal. É por mensagem que você fala com o Ravi.",
    source: "Sebrae, Pulso dos Pequenos Negócios",
    href: "https://agenciasebrae.com.br/dados/whatsapp-se-consolida-nas-vendas-on-line-enquanto-facebook-e-lojas-proprias-perdem-folego/",
  },
];

const PROOFS = [
  {
    title: "Um post publicado pelo Ravi",
    text: "Saiu do produto para a conta de teste @boracomer.demo, no Instagram de verdade.",
    link: "Abrir o post",
    href: LINKS.instagramPost,
  },
  {
    title: "Do pedido ao post em 3 minutos",
    text: "O vídeo mostra a conversa no Telegram: pedido às 12h09, post no ar às 12h12.",
    link: "Ver o vídeo",
    href: LINKS.video,
  },
  {
    title: "O código é aberto",
    text: "Tudo o que aparece no site está no repositório, com testes automáticos.",
    link: "Ver o código",
    href: LINKS.repo,
  },
];
