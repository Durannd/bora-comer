"use client";

// Template Balcão: etiquetas de feira densas, carimbo na seleção, painel de checkout
// lateral em tela larga e barra de pedido no estreito. Direção de conversão.
import { BuyerChat } from "@/components/close/buyer-chat";
import type { PublicCatalogItem, PublicStore } from "@/lib/close-types";
import { groupCatalogItems, itemFeatured, itemTags } from "@/lib/storefront-theme";
import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";
import balcao from "./balcao.module.css";
import sharedStyles from "./sf-shared.module.css";
import {
  ChatCta,
  CheckoutPanel,
  DevnetNotice,
  ItemVisual,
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

/** Etiqueta de status do item parado; null quando está comprável. */
function statusLabel(item: PublicCatalogItem): string | null {
  if (item.availability === "pausado") return "Pausado";
  if (item.availability === "acabou" || item.stockQuantity === 0) return "Acabou";
  if (!(typeof item.priceCents === "number" && item.priceCents > 0)) return "Sob consulta";
  return null;
}

function tagDoItem(item: PublicCatalogItem): string | null {
  const status = statusLabel(item);
  if (status) return status;
  const [tag] = itemTags(item);
  if (tag) return tag;
  return itemFeatured(item) ? "destaque" : null;
}

function CartaoBalcao({ item, controller, checkoutEnabled }: { item: PublicCatalogItem; controller: StorefrontController; checkoutEnabled: boolean }) {
  const canBuy = checkoutEnabled && isPurchasable(item);
  const selected = controller.selected?.id === item.id;
  const tag = tagDoItem(item);
  const stock = stockText(item);
  const meta = [stock, item.durationMinutes ? `${item.durationMinutes} min` : null].filter(Boolean).join(" · ");
  const preco = typeof item.priceCents === "number" && item.priceCents > 0 ? formatBrl(item.priceCents) : null;

  const conteudo = (
    <>
      <span className={balcao.carimbo} aria-hidden="true">
        no pedido
      </span>
      <span className={balcao.cartaoCima}>
        <ItemVisual item={item} className={balcao.cartaoTile} />
        <span className={balcao.cartaoTextos}>
          <span className={balcao.nome}>{item.name}</span>
          {item.description && <span className={balcao.descricao}>{item.description}</span>}
        </span>
      </span>
      <span className={balcao.linhaPreco}>
        <span>
          {preco ? (
            <>
              <span className={balcao.preco}>{preco}</span>
              {item.unit && <span className={balcao.precoUnidade}>por {item.unit}</span>}
            </>
          ) : (
            meta && <span className={balcao.precoUnidade}>{meta}</span>
          )}
          {preco && meta && <span className={balcao.precoUnidade}>{meta}</span>}
        </span>
        {tag && <span className={cn(balcao.tag, !canBuy && balcao.tagIndisponivel)}>{tag}</span>}
      </span>
      {canBuy && <span className={balcao.acao}>{selected ? "escolhido" : "comprar"}</span>}
    </>
  );

  if (!canBuy) {
    return (
      <div className={cn(balcao.cartao, balcao.cartaoParado)} role="group" aria-label={`${item.name}, ${(statusLabel(item) ?? availabilityLabel(item)).toLowerCase()}`}>
        {conteudo}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={balcao.cartao}
      aria-pressed={selected}
      onClick={() => controller.chooseItem(item)}
      aria-label={selected ? `${item.name} selecionado, ${preco ?? "preço sob consulta"}` : `Comprar ${item.name}, ${preco ?? "preço sob consulta"}`}
    >
      {conteudo}
    </button>
  );
}

function IntroVenda({ store }: { store: PublicStore }) {
  return (
    <section className={balcao.intro} aria-label="Como funciona o pedido">
      <div>
        <h2 className={balcao.introTitulo}>Peça direto por aqui</h2>
        <p className={balcao.introTexto}>Escolha um item, confira o valor e pague em {store.payment.token}. A confirmação acontece na própria página de pagamento.</p>
      </div>
    </section>
  );
}

function IntroVitrine() {
  return (
    <section className={balcao.intro} aria-label="Como pedir">
      <div>
        <h2 className={balcao.introTitulo}>Fale com a loja</h2>
        <p className={balcao.introTexto}>Veja o catálogo e tire dúvidas pelo assistente da loja.</p>
      </div>
      <ChatCta className={sharedStyles.ctaConversa} />
    </section>
  );
}

export function TemplateBalcao({ store, controller, motion, checkoutEnabled }: TemplateProps) {
  const groups = groupCatalogItems(store.items);
  const place = [store.business.neighborhood, store.business.city].filter(Boolean).join(", ");
  const businessLine = [store.business.niche, place].filter(Boolean).join(" · ");
  const multipleGroups = groups.length > 1;
  const showBar = checkoutEnabled && controller.selected !== null;
  let stagger = 0;

  return (
    <main className={cn(balcao.raiz, showBar && balcao.raizComBarra)} data-motion={motion}>
      <header className={balcao.topo}>
        <div className={balcao.topoInterior}>
          <StoreLogo store={store} className={balcao.topoLogo} />
          <div className={balcao.topoTextos}>
            <p className={balcao.topoSobre}>Vitrine da loja</p>
            <h1 className={balcao.topoNome}>{store.business.name}</h1>
          </div>
          <span className={balcao.topoSelo}>
            {checkoutEnabled ? store.payment.token : "catálogo"}
            {checkoutEnabled && store.payment.cluster === "devnet" ? " · teste" : ""}
          </span>
        </div>
      </header>

      <div className={balcao.faixa}>
        <div className={balcao.faixaInterior}>
          <span>{businessLine || store.business.name}</span>
          <span className={balcao.faixaPagamento}>{checkoutEnabled ? `Pagamento online em ${store.payment.token}` : "Fale com a loja"}</span>
        </div>
      </div>

      <div className={balcao.corpo}>
        {checkoutEnabled && <DevnetNotice store={store} />}
        {checkoutEnabled ? <IntroVenda store={store} /> : <IntroVitrine />}
        <StoreOperations store={store} />

        <div className={cn(balcao.chatSlot, sharedStyles.chatReset)} id="conversa">
          <BuyerChat
            slug={store.business.slug}
            itemId={controller.selected?.id}
            defaultOpen={!checkoutEnabled}
            title={checkoutEnabled ? undefined : "Fale com a loja"}
            summary={checkoutEnabled ? undefined : "Pergunte sobre horário, endereço, cardápio e contato da loja."}
            description={checkoutEnabled ? undefined : "Responde com o catálogo atual e indica o contato da loja quando preciso."}
          />
        </div>

        <div className={balcao.grade2}>
          <section className={balcao.catalogo} aria-labelledby="catalogo-titulo">
            <div className={balcao.catalogoCabeca}>
              <div>
                <p className={balcao.catalogoSobre}>Catálogo atual</p>
                <h2 id="catalogo-titulo" className={balcao.catalogoTitulo}>
                  {checkoutEnabled ? "O que está à venda" : "O que a loja oferece"}
                </h2>
              </div>
              <p className={balcao.catalogoContagem}>
                {store.items.length} {store.items.length === 1 ? "item" : "itens"}
              </p>
            </div>

            {store.items.length === 0 ? (
              <div className={balcao.vazio}>
                <strong>Nenhum item publicado no momento.</strong>
                <span>Volte mais tarde ou peça um catálogo atualizado à loja.</span>
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.category ?? "sem-categoria"} className={balcao.secao} aria-label={group.category ?? undefined}>
                  {multipleGroups && <h3 className={balcao.secaoTitulo}>{group.category ?? "Outros"}</h3>}
                  <ol className={balcao.grade}>
                    {group.items.map((item) => {
                      const indice = Math.min(stagger++, 8);
                      return (
                        <li key={item.id} className={balcao.item} style={{ "--i": indice } as CSSProperties}>
                          <CartaoBalcao item={item} controller={controller} checkoutEnabled={checkoutEnabled} />
                        </li>
                      );
                    })}
                  </ol>
                </section>
              ))
            )}
          </section>

          {checkoutEnabled && (
            <div className={balcao.painelSticky}>
              <CheckoutPanel store={store} controller={controller} />
            </div>
          )}
        </div>
      </div>

      {checkoutEnabled && <MobileOrderBar controller={controller} />}
    </main>
  );
}
