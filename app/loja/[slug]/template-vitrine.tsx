"use client";

// Template Vitrine: herói vivo com o visual da marca (ou a foto de um item em destaque,
// quando existe de verdade), cartões contemporâneos escuros. Painel de checkout claro
// lateral em tela larga, barra de pedido no estreito. Ken burns só no expressivo.
import { BuyerChat } from "@/components/close/buyer-chat";
import type { PublicCatalogItem, PublicStore } from "@/lib/close-types";
import { groupCatalogItems, itemFeatured, itemImageUrl, itemTags } from "@/lib/storefront-theme";
import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";
import sharedStyles from "./sf-shared.module.css";
import {
  ChatCta,
  CheckoutPanel,
  DevnetNotice,
  ItemVisual,
  MobileOrderBar,
  availabilityLabel,
  formatBrl,
  isPurchasable,
  stockText,
  StoreOperations,
  type StorefrontController,
  type TemplateProps,
} from "./sf-shared";
import vitrine from "./vitrine.module.css";

function statusLabel(item: PublicCatalogItem): string | null {
  if (item.availability === "pausado") return "Pausado";
  if (item.availability === "acabou" || item.stockQuantity === 0) return "Acabou";
  if (!(typeof item.priceCents === "number" && item.priceCents > 0)) return "Sob consulta";
  return null;
}

function tagDoItem(item: PublicCatalogItem): string | null {
  const [tag] = itemTags(item);
  if (tag) return tag;
  return itemFeatured(item) ? "destaque" : null;
}

/** Foto do primeiro item em destaque com imagem; é ela que vira o herói quando existe. */
function heroImageUrl(store: PublicStore): string | null {
  for (const item of store.items) {
    if (itemFeatured(item)) {
      const url = itemImageUrl(item);
      if (url) return url;
    }
  }
  return null;
}

function firstLine(values: unknown): string | null {
  if (!Array.isArray(values)) return null;
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function CartaoVitrine({ item, controller, checkoutEnabled }: { item: PublicCatalogItem; controller: StorefrontController; checkoutEnabled: boolean }) {
  const canBuy = checkoutEnabled && isPurchasable(item);
  const selected = controller.selected?.id === item.id;
  const tag = tagDoItem(item);
  const status = statusLabel(item);
  const stock = stockText(item);
  const meta = [stock, item.durationMinutes ? `${item.durationMinutes} min` : null].filter(Boolean).join(" · ");
  const preco = typeof item.priceCents === "number" && item.priceCents > 0 ? formatBrl(item.priceCents) : null;

  const conteudo = (
    <>
      <span className={vitrine.cartaoVisual}>
        <ItemVisual item={item} className={vitrine.cartaoVisualImagem} />
        {tag && <span className={vitrine.cartaoTag}>{tag}</span>}
      </span>
      <span className={vitrine.cartaoCorpo}>
        <span className={vitrine.cartaoLinhaNome}>
          <span className={vitrine.cartaoNome}>{item.name}</span>
          {preco ? (
            <span className={vitrine.cartaoPreco}>
              {preco}
              {item.unit ? <small> /{item.unit}</small> : null}
            </span>
          ) : (
            status && <span className={vitrine.cartaoPreco}>{status}</span>
          )}
        </span>
        {item.description && <span className={vitrine.cartaoDescricao}>{item.description}</span>}
        {meta && <span className={vitrine.cartaoMeta}>{meta}</span>}
        {status && preco && <span className={vitrine.cartaoMeta}>{status}</span>}
        {canBuy && <span className={vitrine.cartaoAcao}>{selected ? "Selecionado" : "Comprar"}</span>}
      </span>
    </>
  );

  if (!canBuy) {
    return (
      <div className={cn(vitrine.cartao, vitrine.cartaoParado)} role="group" aria-label={`${item.name}, ${(status ?? availabilityLabel(item)).toLowerCase()}`}>
        {conteudo}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={vitrine.cartao}
      aria-pressed={selected}
      onClick={() => controller.chooseItem(item)}
      aria-label={selected ? `${item.name} selecionado, ${preco ?? "preço sob consulta"}` : `Comprar ${item.name}, ${preco ?? "preço sob consulta"}`}
    >
      {conteudo}
    </button>
  );
}

export function TemplateVitrine({ store, controller, motion, checkoutEnabled }: TemplateProps) {
  const groups = groupCatalogItems(store.items);
  const place = [store.business.neighborhood, store.business.city].filter(Boolean).join(", ");
  const multipleGroups = groups.length > 1;
  const showBar = checkoutEnabled && controller.selected !== null;
  const heroImage = heroImageUrl(store);
  const hours = firstLine(store.operations?.hours);
  const heroLine = [place, checkoutEnabled ? `Pagamento online em ${store.payment.token}` : "Fale com a loja"].filter(Boolean).join(" · ");
  let stagger = 0;

  return (
    <main className={cn(vitrine.raiz, showBar && vitrine.raizComBarra)} data-motion={motion}>
      <div className={vitrine.heroi}>
        {heroImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={heroImage} alt="" className={vitrine.heroiImagem} decoding="async" />
        ) : (
          <div className={vitrine.heroiVisual} aria-hidden="true" />
        )}
        <div className={vitrine.heroiGranulado} aria-hidden="true" />
        <div className={vitrine.heroiVinho} aria-hidden="true" />
        <div className={vitrine.heroiConteudo}>
          <span className={vitrine.heroiSelo}>
            <span className={vitrine.heroiSeloPonto} aria-hidden="true" />
            <span className={vitrine.heroiSeloTexto}>{store.business.niche ?? hours ?? "vitrine da loja"}</span>
          </span>
          <h1 className={vitrine.heroiNome}>{store.business.name}</h1>
          <p className={vitrine.heroiLinha}>{heroLine}</p>
          {!checkoutEnabled && (
            <span className={vitrine.heroiCta}>
              <ChatCta className={cn(sharedStyles.ctaConversa, sharedStyles.ctaConversaEscura)} />
            </span>
          )}
        </div>
      </div>

      <div className={vitrine.corpo}>
        {checkoutEnabled && <DevnetNotice store={store} />}

        <StoreOperations store={store} />

        <div className={sharedStyles.chatReset} id="conversa">
          <BuyerChat
            slug={store.business.slug}
            itemId={controller.selected?.id}
            defaultOpen={!checkoutEnabled}
            title={checkoutEnabled ? undefined : "Fale com a loja"}
            summary={checkoutEnabled ? undefined : "Pergunte sobre horário, endereço, cardápio e contato da loja."}
            description={checkoutEnabled ? undefined : "Responde com o catálogo atual e indica o contato da loja quando preciso."}
          />
        </div>

        <div className={vitrine.grade2}>
          <section className={vitrine.catalogo} aria-label="Catálogo">
            {store.items.length === 0 ? (
              <div className={vitrine.vazio}>
                <strong>Nenhum item publicado no momento.</strong>
                <span>Volte mais tarde ou peça um catálogo atualizado à loja.</span>
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.category ?? "sem-categoria"} className={vitrine.secao} aria-label={group.category ?? undefined}>
                  <h2 className={vitrine.secaoTitulo}>
                    <span className={vitrine.secaoTituloNome}>{multipleGroups ? (group.category ?? "Outros") : checkoutEnabled ? "O que está à venda" : "O que a loja oferece"}</span>
                    <span className={vitrine.secaoTituloContagem}>
                      {group.items.length} {group.items.length === 1 ? "item" : "itens"}
                    </span>
                  </h2>
                  <ol className={vitrine.cartoes}>
                    {group.items.map((item) => {
                      const indice = Math.min(stagger++, 8);
                      return (
                        <li key={item.id} className={vitrine.cartaoItem} style={{ "--i": indice } as CSSProperties}>
                          <CartaoVitrine item={item} controller={controller} checkoutEnabled={checkoutEnabled} />
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ))
            )}
          </section>

          {checkoutEnabled && (
            <div className={vitrine.painelSticky}>
              <CheckoutPanel store={store} controller={controller} />
            </div>
          )}
        </div>
      </div>

      {checkoutEnabled && <MobileOrderBar controller={controller} />}
    </main>
  );
}
