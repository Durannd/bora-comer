// Página pública do negócio (sem login): o que o Google e as IAs leem — e o que o cliente vê ao clicar.
// SSR com uma única query pública (businesses.publicPage), JSON-LD e /n/<slug>/llms.txt com o mesmo conteúdo.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties } from "react";
import { jsonLd, pageTheme } from "@/convex/lib/publicPage";
import { getPublicPage, siteOrigin } from "@/lib/public-page-server";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

const SOURCE: Record<string, string> = { ifood: "iFood", instagram: "Instagram", reclameaqui: "Reclame Aqui", web: "Web", youtube: "YouTube" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await getPublicPage(slug);
  if (!page) return { title: "Página não encontrada", robots: { index: false } };
  const place = [page.neighborhood, page.city].filter(Boolean).join(", ");
  const url = `${await siteOrigin()}/n/${page.slug}`;
  const description = page.about ?? `${page.name}: ${page.niche} em ${place}. ${page.highlights.slice(0, 3).join(", ")}`.trim();
  return {
    title: `${page.name} · ${page.niche} em ${page.neighborhood || page.city}`,
    description: description.slice(0, 160),
    alternates: { canonical: url, types: { "text/plain": `${url}/llms.txt` } },
    openGraph: { title: page.name, description: description.slice(0, 160), url, type: "website", locale: "pt_BR" },
    // Demo: dados fictícios não vão para o Google.
    robots: page.isDemo ? { index: false, follow: false } : { index: true, follow: true },
  };
}

export default async function PublicBusinessPage({ params }: Props) {
  const { slug } = await params;
  const page = await getPublicPage(slug);
  if (!page) notFound();
  const url = `${await siteOrigin()}/n/${page.slug}`;
  const theme = pageTheme(page.niche);
  const place = [page.neighborhood, page.city].filter(Boolean).join(", ");
  const ld = JSON.stringify(jsonLd(page, url)).replace(/</g, "\\u003c");
  const style = { "--p": theme.primary, "--a": theme.accent, "--s": theme.soft, "--i": theme.ink } as CSSProperties;

  return (
    <div style={style} className="min-h-dvh bg-[var(--s)] text-[var(--i)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ld }} />
      {page.isDemo && (
        <p className="bg-[var(--i)] px-4 py-2 text-center text-xs text-white/85">
          Negócio de exemplo do Boca a Boca: dados fictícios, para mostrar como a página fica.
        </p>
      )}

      <header className="relative overflow-hidden bg-[var(--p)] pt-10 pb-12 text-white sm:pt-16 sm:pb-16">
        <div aria-hidden="true" className="absolute -top-24 -right-20 size-72 rounded-full bg-[var(--a)] opacity-30 blur-3xl" />
        <div className="relative mx-auto max-w-2xl px-4">
          <p className="text-xs font-semibold tracking-widest text-white/80 uppercase">{page.niche}</p>
          <h1 className="font-display mt-2 text-4xl leading-tight tracking-tight sm:text-5xl">{page.name}</h1>
          <p className="mt-2 text-white/90">{place}</p>
          {page.rating && (
            <p className="mt-3 inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-sm">
              <span className="text-[var(--a)]" aria-hidden="true">
                ★
              </span>
              {page.rating.value.toLocaleString("pt-BR", { minimumFractionDigits: 1 })} · {page.rating.count} avaliações
            </p>
          )}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            {page.whatsappPath && (
              <a
                href={page.whatsappPath}
                rel="nofollow"
                className="flex min-h-12 items-center justify-center rounded-full bg-[#1f9d55] px-6 font-semibold text-white shadow-lg shadow-black/10 transition hover:brightness-110"
              >
                {page.food ? "Pedir pelo WhatsApp" : "Chamar no WhatsApp"}
              </a>
            )}
            {page.instagramUrl && (
              <a
                href={page.instagramUrl}
                rel="noopener"
                target="_blank"
                className="flex min-h-12 items-center justify-center rounded-full bg-white px-6 font-semibold text-[var(--p)] transition hover:bg-white/90"
              >
                Ver no Instagram
              </a>
            )}
            {page.ifoodUrl && page.food && (
              <a
                href={page.ifoodUrl}
                rel="noopener nofollow"
                target="_blank"
                className="flex min-h-12 items-center justify-center rounded-full border border-white/50 px-6 font-semibold text-white transition hover:bg-white/10"
              >
                Pedir no iFood
              </a>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-10 px-4 py-10">
        {page.about && (
          <section aria-labelledby="sobre">
            <h2 id="sobre" className="font-display text-2xl tracking-tight">
              Sobre
            </h2>
            <p className="mt-2 leading-relaxed">{page.about}</p>
          </section>
        )}

        {page.hours.length > 0 && (
          <section aria-labelledby="horario" className="rounded-2xl bg-white p-5 shadow-sm">
            <h2 id="horario" className="font-display text-xl tracking-tight">
              Horário
            </h2>
            <ul className="mt-2 space-y-1">
              {page.hours.map((h) => (
                <li key={h}>{h}</li>
              ))}
            </ul>
          </section>
        )}

        {page.highlights.length > 0 && (
          <section aria-labelledby="destaques">
            <h2 id="destaques" className="font-display text-2xl tracking-tight">
              {page.food ? "Destaques do cardápio" : "Destaques"}
            </h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {page.highlights.map((h) => (
                <li key={h} className="rounded-full border border-[var(--p)]/25 bg-white px-4 py-2 text-sm font-medium">
                  {h}
                </li>
              ))}
            </ul>
          </section>
        )}

        {page.offers.length > 0 && (
          <section aria-labelledby="ofertas">
            <h2 id="ofertas" className="font-display text-2xl tracking-tight">
              Ofertas
            </h2>
            <ul className="mt-3 grid gap-3">
              {page.offers.map((o) => (
                <li key={o} className="rounded-2xl border-l-4 border-[var(--a)] bg-white p-4 shadow-sm">
                  {o}
                </li>
              ))}
            </ul>
          </section>
        )}

        {page.reviews.length > 0 && (
          <section aria-labelledby="avaliacoes">
            <h2 id="avaliacoes" className="font-display text-2xl tracking-tight">
              Quem foi, conta
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2">
              {page.reviews.map((r, i) => (
                <li key={i} className="rounded-2xl bg-white p-4 shadow-sm">
                  <p className="text-[var(--p)]" aria-label={`Nota ${r.rating} de 5`}>
                    {"★".repeat(Math.round(r.rating))}
                    <span className="opacity-25">{"★".repeat(5 - Math.round(r.rating))}</span>
                  </p>
                  <blockquote className="mt-2 text-[15px] leading-relaxed">“{r.text}”</blockquote>
                  <p className="mt-2 text-xs opacity-60">Cliente · {SOURCE[r.source] ?? r.source}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {page.faq.length > 0 && (
          <section aria-labelledby="faq">
            <h2 id="faq" className="font-display text-2xl tracking-tight">
              Perguntas frequentes
            </h2>
            <div className="mt-3 divide-y divide-black/5 overflow-hidden rounded-2xl bg-white shadow-sm">
              {page.faq.map((f) => (
                <details key={f.question} className="group px-4 py-3 open:pb-4">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-medium">
                    {f.question}
                    <span aria-hidden="true" className="text-[var(--p)] transition-transform group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-1 leading-relaxed opacity-80">{f.answer}</p>
                </details>
              ))}
            </div>
          </section>
        )}
      </main>

      <footer className="mx-auto max-w-2xl px-4 pb-10 text-xs opacity-60">
        <p>
          Página mantida com o Boca a Boca ·{" "}
          <a href={`/n/${page.slug}/llms.txt`} className="underline">
            versão para IAs (llms.txt)
          </a>
        </p>
      </footer>
    </div>
  );
}
