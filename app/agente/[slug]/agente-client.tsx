"use client";

// Página dedicada do agente público da loja: a conversa é o conteúdo, não um bloco no meio
// da vitrine. Nenhum item pré-selecionado (sem itemId) e nenhum checkout automático — o pedido
// continua nascendo só do clique de confirmação no cartão montado pelo assistente, como na vitrine.
// A marca saneada da loja pinta a página pelas mesmas variáveis CSS da vitrine.
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, type CSSProperties } from "react";
import { BuyerChat } from "@/components/close/buyer-chat";
import type { PublicStore } from "@/lib/close-types";
import { ensureBrandFonts, fontsCssVars, paletteCssVars, resolveStorefrontFonts, resolveStorefrontPalette } from "@/lib/storefront-theme";
import { DevnetNotice, StoreLogo } from "@/app/loja/[slug]/sf-shared";

export default function AgenteClient({ store, lojaHref }: { store: PublicStore; lojaHref: string }) {
  const palette = useMemo(() => resolveStorefrontPalette(store.brand), [store.brand]);
  const fonts = useMemo(() => resolveStorefrontFonts(store.brand), [store.brand]);

  useEffect(() => {
    ensureBrandFonts(fonts);
  }, [fonts]);

  // Mesma regra da vitrine: a prévia do dono mostra o formato do modo escolhido (sem cobrar),
  // e loja de venda sem carteira conversa como vitrine até o recebimento existir.
  const checkoutEnabled = store.preview ? store.mode !== "vitrine" : store.checkoutEnabled !== false;
  const place = [store.business.neighborhood, store.business.city].filter(Boolean).join(", ");
  const businessLine = [store.business.niche, place].filter(Boolean).join(" · ");
  const themeVars = { ...paletteCssVars(palette), ...fontsCssVars(fonts) } as CSSProperties;

  return (
    <div style={themeVars}>
      {store.preview && (
        <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950" role="status">
          Prévia da página do agente. A conversa fica desligada; o link público continua fechado.
        </div>
      )}
      <main className="min-h-dvh bg-[var(--sf-bg)] text-[var(--sf-text)]" style={{ fontFamily: "var(--sf-font-body)" }}>
        <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 pt-6 pb-8 sm:px-6">
          <header className="flex items-center gap-3">
            <StoreLogo store={store} className="size-11 shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg leading-tight font-semibold" style={{ fontFamily: "var(--sf-font-heading)" }}>
                {store.business.name}
              </h1>
              {businessLine && <p className="truncate text-xs text-[var(--sf-muted)]">{businessLine}</p>}
            </div>
            <Link
              href={lojaHref}
              className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-[var(--sf-action)]/35 px-3.5 text-sm font-medium text-[var(--sf-action)] transition hover:bg-[var(--sf-soft)] focus-visible:ring-2 focus-visible:ring-[var(--sf-action)]/50 focus-visible:outline-none motion-reduce:transition-none"
            >
              Ver vitrine
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </header>

          {checkoutEnabled && <DevnetNotice store={store} className="mt-4" />}

          <div className="mt-5 flex-1">
            <BuyerChat
              slug={store.business.slug}
              preview={store.preview}
              collapsible={false}
              title={checkoutEnabled ? "Conversa com a loja" : "Fale com a loja"}
              summary={
                checkoutEnabled
                  ? "Pergunte sobre o catálogo ou diga item e quantidade para montar o pedido."
                  : "Pergunte sobre horário, endereço, cardápio e contato da loja."
              }
              description={
                checkoutEnabled
                  ? "Responde com o catálogo atual. O pedido só é criado depois da sua confirmação."
                  : "Responde com o catálogo atual e indica o contato da loja quando preciso."
              }
              quickPrompts={checkoutEnabled ? ["Quero 2 batatas", "Tem burger vegetariano?"] : ["Qual o horário?", "Tem cardápio?"]}
            />
          </div>

          <p className="mt-5 text-center text-xs leading-relaxed text-[var(--sf-muted)]">
            O assistente responde só com informações confirmadas pela loja.
            {checkoutEnabled ? " Nenhum pedido é criado sem o seu clique de confirmação." : " Esta página informa, mas não cobra online."}
          </p>
        </div>
      </main>
    </div>
  );
}
