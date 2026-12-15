"use client";

// Template Editorial: menu impresso de coluna única, serifado, pontilhado ligando nome
// e preço. A conta é uma seção do próprio menu e a barra de resumo cola no fundo em
// qualquer tamanho de tela. Fotos entram como retratos pequenos quando existem de verdade;
// sem foto o menu fica só na tipografia, que é a cara dele.
import { BuyerChat } from "@/components/close/buyer-chat";
import type { PublicCatalogItem } from "@/lib/close-types";
import { groupCatalogItems, itemFeatured, itemImageUrl, itemTags } from "@/lib/storefront-theme";
import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";
import editorial from "./editorial.module.css";
import sharedStyles from "./sf-shared.module.css";
import {
  ChatCta,
  CheckoutPanel,
  DevnetNotice,
  MobileOrderBar,
  StoreLogo,
  StoreOperations,
  availabilityLabel,
  formatBrl,
  isPurchasable,
  stockText,
  type StorefrontController,
  type TemplateProps,
} from "./sf-shared";

function statusLabel(item: PublicCatalogItem): string | null {
  if (item.availability === "pausado") return "pausado no momento";
  if (item.availability === "acabou" || item.stockQuantity === 0) return "acabou por hoje";
  if (!(typeof item.priceCents === "number" && item.priceCents > 0)) return "preço sob consulta";
  return null;
}

function LinhaEditorial({ item, controller, checkoutEnabled }: { item: PublicCatalogItem; controller: StorefrontController; checkoutEnabled: boolean }) {
  const canBuy = checkoutEnabled && isPurchasable(item);
  const selected = controller.selected?.id === item.id;
  const imageUrl = itemImageUrl(item);
  const tags = itemTags(item);
  const destaque = itemFeatured(item) && tags.length === 0;
  const stock = stockText(item);
  const meta = [stock, item.durationMinutes ? `${item.durationMinutes} min` : null].filter(Boolean).join(" · ");
  const preco = typeof item.priceCents === "number" && item.priceCents > 0 ? formatBrl(item.priceCents) : null;
  const status = statusLabel(item);

  const nomeComRetrato = (
    <span className={editorial.linhaNome}>
      <span className={editorial.linhaMarca} aria-hidden="true" />
      {imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" loading="lazy" decoding="async" className={editorial.linhaRetrato} />
      )}
      {item.name}
      {(tags[0] || destaque) && <span className={editorial.linhaTag}>{tags[0] ?? "destaque"}</span>}
    </span>
  );

  if (!canBuy) {
    return (
      <div className={cn(editorial.linhaBotao, editorial.linhaParada)}>
        <span className={editorial.linhaTopo}>
          {nomeComRetrato}
          <span className={editorial.pontilhado} aria-hidden="true" />
          <span className={editorial.linhaPreco}>{status ?? availabilityLabel(item).toLowerCase()}</span>
        </span>
        {item.description && <span className={editorial.linhaDescricao}>{item.description}</span>}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={editorial.linhaBotao}
      aria-pressed={selected}
      onClick={() => controller.chooseItem(item)}
      aria-label={selected ? `${item.name} selecionado, ${preco ?? "preço sob consulta"}` : `Comprar ${item.name}, ${preco ?? "preço sob consulta"}`}
    >
      <span className={editorial.linhaTopo}>
        {nomeComRetrato}
        <span className={editorial.pontilhado} aria-hidden="true" />
        <span className={editorial.linhaPreco}>
          {preco}
          {item.unit ? <small> por {item.unit}</small> : null}
        </span>
      </span>
      {item.description && <span className={editorial.linhaDescricao}>{item.description}</span>}
      {meta && <span className={editorial.linhaMeta}>{meta}</span>}
      <span className={editorial.linhaAcao}>{selected ? "selecionado" : "pedir este item"}</span>
    </button>
  );
}

export function TemplateEditorial({ store, controller, motion, checkoutEnabled }: TemplateProps) {
  const groups = groupCatalogItems(store.items);
  const place = [store.business.neighborhood, store.business.city].filter(Boolean).join(", ");
  const multipleGroups = groups.length > 1;
  const showBar = checkoutEnabled && controller.selected !== null;
  let stagger = 0;

  return (
    <main className={cn(editorial.raiz, showBar && editorial.raizComBarra)} data-motion={motion}>
      <div className={editorial.papel}>
        <header className={editorial.cabeca}>
          <StoreLogo store={store} className={editorial.cabecaLogo} />
          {store.business.niche && <p className={editorial.cabecaSobre}>{store.business.niche}</p>}
          <h1 className={editorial.cabecaNome}>{store.business.name}</h1>
          {place && <p className={editorial.cabecaDetalhe}>{place}</p>}
          <div className={editorial.ornamento} aria-hidden="true">
            <span className={editorial.ornamentoPonto} />
          </div>
        </header>

        {checkoutEnabled && store.payment.cluster === "devnet" && (
          <div className={editorial.avisoSlot}>
            <DevnetNotice store={store} />
          </div>
        )}

        {!checkoutEnabled && (
          <div className={editorial.chamadaVitrine}>
            <p>Veja o cardápio e tire dúvidas pelo assistente da loja.</p>
            <ChatCta className={sharedStyles.ctaConversa} />
          </div>
        )}

        <StoreOperations store={store} />

        <div className={cn(editorial.chatSlot, sharedStyles.chatReset)} id="conversa">
          <BuyerChat
            slug={store.business.slug}
            itemId={controller.selected?.id}
            defaultOpen={!checkoutEnabled}
            title={checkoutEnabled ? undefined : "Fale com a loja"}
            summary={checkoutEnabled ? undefined : "Pergunte sobre horário, endereço, cardápio e contato da loja."}
            description={checkoutEnabled ? undefined : "Responde com o catálogo atual e indica o contato da loja quando preciso."}
          />
        </div>

        {store.items.length === 0 ? (
          <div className={editorial.vazio}>
            <strong>Nenhum item publicado no momento.</strong>
            <span>Volte mais tarde ou peça um cardápio atualizado à loja.</span>
          </div>
        ) : (
          groups.map((group) => (
            <section key={group.category ?? "sem-categoria"} className={editorial.secao} aria-label={group.category ?? undefined}>
              {multipleGroups && (
                <h3 className={editorial.secaoTitulo} style={{ "--i": stagger } as CSSProperties}>
                  {group.category ?? "Outros"}
                </h3>
              )}
              <ul className={editorial.linhas}>
                {group.items.map((item) => {
                  const indice = Math.min(stagger++, 8);
                  return (
                    <li key={item.id} className={editorial.linha} style={{ "--i": indice } as CSSProperties}>
                      <LinhaEditorial item={item} controller={controller} checkoutEnabled={checkoutEnabled} />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))
        )}

        {checkoutEnabled && (
          <div className={editorial.conta}>
            <CheckoutPanel store={store} controller={controller} className={editorial.painelConta} overline="A conta" title="Seu pedido" />
          </div>
        )}

        {checkoutEnabled && (
          <p className={editorial.rodapeMenu}>
            Pagamento em {store.payment.token} na hora do pedido.
            {store.payment.cluster === "devnet" ? " Ambiente de teste, sem dinheiro real." : ""}
          </p>
        )}
      </div>

      {checkoutEnabled && <MobileOrderBar controller={controller} alwaysVisible />}
    </main>
  );
}
