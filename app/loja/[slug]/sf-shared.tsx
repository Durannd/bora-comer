"use client";

// Peças compartilhadas pelos três templates da vitrine: formatação, regras de compra,
// painel de checkout (a lógica é a mesma de sempre), barra inferior de pedido e os
// visuais determinísticos de fallback. O visual varia por template; a mecânica não.
import { Clock3, Globe2, Loader2, MapPin, MessageCircle, Minus, Phone, Plus, Tag, Wallet } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { PublicCatalogItem, PublicStore } from "@/lib/close-types";
import { hueFromString, initialsOf, itemImageUrl, type StorefrontMotion } from "@/lib/storefront-theme";
import { cn } from "@/lib/utils";
import shared from "./sf-shared.module.css";

export function groupInteger(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Formatação determinística: servidor e navegador não dependem de versões diferentes de ICU. */
export function formatBrl(cents: number): string {
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  return `${sign}R$ ${groupInteger(String(Math.floor(absolute / 100)))},${String(absolute % 100).padStart(2, "0")}`;
}

export function quantityLabel(quantity: number): string {
  const rounded = Math.round(quantity * 100) / 100;
  const [integer, fraction] = String(rounded).split(".");
  return `${groupInteger(integer)}${fraction ? `,${fraction}` : ""}`;
}

export function isPurchasable(item: PublicCatalogItem): boolean {
  return item.availability === "disponivel" && (item.stockQuantity === undefined || item.stockQuantity > 0) && typeof item.priceCents === "number" && item.priceCents > 0;
}

export function availabilityLabel(item: PublicCatalogItem): string {
  if (item.availability === "pausado") return "Pausado";
  if (item.availability === "acabou" || item.stockQuantity === 0) return "Acabou";
  return "Disponível";
}

export function stockText(item: PublicCatalogItem): string | null {
  if (item.stockQuantity === undefined) return null;
  if (item.stockQuantity <= 0) return "Sem estoque agora";
  if (item.stockQuantity === 1) return "1 unidade em estoque";
  return `${quantityLabel(item.stockQuantity)} unidades em estoque`;
}

export function maxQuantityFor(item: PublicCatalogItem): number {
  const backendLimit = 20;
  if (item.stockQuantity !== undefined && item.stockQuantity > 0) return Math.max(1, Math.min(backendLimit, Math.floor(item.stockQuantity)));
  return backendLimit;
}

/** Props comuns aos três templates de vitrine. */
export type TemplateProps = {
  store: PublicStore;
  controller: StorefrontController;
  motion: StorefrontMotion;
  /** false esconde compra e formulário: o assistente vira a ação principal. */
  checkoutEnabled: boolean;
};

/** Botão que leva até o assistente, usado quando a loja está em modo vitrine sem checkout. */
export function ChatCta({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        const alvo = document.getElementById("conversa");
        const details = alvo?.querySelector("details");
        if (details) details.open = true;
        const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        alvo?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        const summary = alvo?.querySelector("summary");
        if (summary instanceof HTMLElement) summary.focus({ preventScroll: true });
      }}
    >
      <MessageCircle size={18} aria-hidden="true" />
      Conversar com a loja
    </button>
  );
}

/** Estado e ações do pedido de item único, montados no cliente da vitrine. */
export type StorefrontController = {
  selected: PublicCatalogItem | null;
  quantity: number;
  quantityMax: number;
  chargeType: "total" | "sinal";
  buyerName: string;
  buyerContact: string;
  busy: boolean;
  checkoutError: string | null;
  unitPriceCents: number;
  totalCents: number;
  depositCents: number | undefined;
  chargeNowCents: number;
  chooseItem: (item: PublicCatalogItem) => void;
  setQuantitySafe: (value: number) => void;
  setChargeType: (value: "total" | "sinal") => void;
  setBuyerName: (value: string) => void;
  setBuyerContact: (value: string) => void;
  submitCheckout: (event: FormEvent<HTMLFormElement>) => void;
  /** Leva a tela até o painel de finalizar e passa o foco para ele. */
  goToCheckout: () => void;
};

/* ---------------------------------------------------------------- aviso de teste */

export function DevnetNotice({ store, className }: { store: PublicStore; className?: string }) {
  if (store.payment.cluster !== "devnet") return null;
  return <p className={cn(shared.avisoTeste, className)}>Esta loja está em ambiente de teste. Não use dinheiro real.</p>;
}

/* ---------------------------------------------------------------- visuais */

/** Azulejo do item: foto quando existe imageUrl; senão bloco de cor determinístico com iniciais. */
export function ItemVisual({ item, className, initialsClassName }: { item: PublicCatalogItem; className?: string; initialsClassName?: string }) {
  const imageUrl = itemImageUrl(item);
  const hue = hueFromString(`${item.id}:${item.name}`);
  return (
    <span className={cn(shared.tile, className)} style={{ "--h": hue } as CSSProperties} aria-hidden="true">
      {imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imageUrl} alt="" loading="lazy" decoding="async" className={shared.tileImagem} />
      ) : (
        <span className={cn(shared.tileIniciais, initialsClassName)}>{initialsOf(item.name)}</span>
      )}
    </span>
  );
}

/** Logo da loja quando existe; senão selo com as iniciais no matiz do nome. */
export function StoreLogo({ store, className, style }: { store: PublicStore; className?: string; style?: CSSProperties }) {
  const logoUrl = typeof store.brand?.logoUrl === "string" && /^https?:\/\//i.test(store.brand.logoUrl) ? store.brand.logoUrl : null;
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" className={cn(shared.logo, className)} style={style} loading="lazy" decoding="async" />;
  }
  const hue = hueFromString(store.business.slug || store.business.name);
  return (
    <span className={cn(shared.logoIniciais, className)} style={{ "--h": hue, ...style } as CSSProperties} aria-hidden="true">
      {initialsOf(store.business.name)}
    </span>
  );
}

/* ---------------------------------------------------------------- informações da loja */

function firstText(values: unknown): string | null {
  if (!Array.isArray(values)) return null;
  for (const value of values) if (typeof value === "string" && value.trim()) return value.trim();
  return null;
}

function siteHref(site: string): string {
  return /^https?:\/\//i.test(site) ? site : `https://${site.replace(/^\/+/, "")}`;
}

function whatsappHref(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 ? `https://wa.me/${digits}` : null;
}

/** Horário, endereço e contato confirmados: visíveis sem depender da conversa. Nada é inventado; ausente simplesmente não aparece. */
export function StoreOperations({ store }: { store: PublicStore }) {
  const operations = store.operations;
  if (!operations) return null;
  const hours = firstText(operations.hours);
  const phone = operations.phone ?? operations.whatsapp;
  const site = operations.site;
  const offer = firstText(operations.offers);
  const rows: Array<{ key: string; label: string; value: string; href?: string; Icon: typeof Clock3 }> = [];
  if (hours) rows.push({ key: "horario", label: "Horário", value: hours, Icon: Clock3 });
  if (operations.address) rows.push({ key: "endereco", label: "Endereço", value: operations.address, Icon: MapPin });
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    const href = operations.phone && digits.length >= 8 ? `tel:${digits}` : whatsappHref(phone) ?? undefined;
    rows.push({ key: "contato", label: "Contato", value: phone, href, Icon: Phone });
  }
  if (site) rows.push({ key: "site", label: "Site", value: site.replace(/^https?:\/\//i, ""), href: siteHref(site), Icon: Globe2 });
  if (!rows.length && !offer) return null;
  return (
    <section className={shared.infoLoja} aria-label="Informações da loja">
      <div className={shared.infoLojaCabeca}>
        <h2 className={shared.infoLojaTitulo}>Informações rápidas</h2>
        {offer && (
          <p className={shared.infoLojaOferta}>
            <Tag size={13} aria-hidden="true" /> {offer}
          </p>
        )}
      </div>
      {rows.length > 0 && (
        <ul className={shared.infoLojaLista}>
          {rows.map(({ key, label, value, href, Icon }) => (
            <li key={key} className={shared.infoLojaItem}>
              <Icon className={shared.infoLojaIcone} aria-hidden="true" />
              <span className={shared.infoLojaRotulo}>{label}</span>
              {href ? (
                <a className={shared.infoLojaLink} href={href} target="_blank" rel="noreferrer">
                  {value}
                </a>
              ) : (
                <span className={shared.infoLojaValor}>{value}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------------------------------------------------------------- painel de checkout */

export function CheckoutPanel({
  store,
  controller,
  className,
  overline = "Pedido direto",
  title = "Finalizar compra",
}: {
  store: PublicStore;
  controller: StorefrontController;
  className?: string;
  overline?: string;
  title?: string;
}) {
  const { selected, quantity, quantityMax, chargeType, busy, checkoutError, unitPriceCents, totalCents, depositCents, chargeNowCents } = controller;
  // Campo digitável sem o micro-bug do number controlado: apagar não vira 1 imediatamente.
  // Ele é não-controlado; o controller recebe só números válidos e o input é sincronizado
  // por fora quando os botões mudam a quantidade.
  const quantityInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    const input = quantityInputRef.current;
    if (input && document.activeElement !== input) input.value = String(quantity);
  }, [quantity]);

  function changeQuantityText(input: HTMLInputElement) {
    const digits = input.value.replace(/\D/g, "").slice(0, 3);
    if (input.value !== digits) input.value = digits;
    if (!digits) return;
    const value = Number(digits);
    if (value < 1) return;
    const committed = Math.min(quantityMax, value);
    controller.setQuantitySafe(committed);
    if (value > quantityMax) input.value = String(committed);
  }

  function blurQuantityText(input: HTMLInputElement) {
    const value = Number(input.value.replace(/\D/g, ""));
    const committed = Number.isFinite(value) && value >= 1 ? Math.min(quantityMax, Math.floor(value)) : 1;
    controller.setQuantitySafe(committed);
    input.value = String(committed);
  }

  return (
    <aside id="finalizar-pedido" tabIndex={-1} aria-labelledby="finalizar-titulo" className={cn(shared.painel, className)}>
      <form onSubmit={controller.submitCheckout}>
        <p className={shared.painelSobre}>{overline}</p>
        <h2 id="finalizar-titulo" className={shared.painelTitulo}>
          {title}
        </h2>

        {!selected ? (
          <div className={shared.painelVazio}>
            {store.items.length ? "Escolha um item disponível no catálogo para montar o pedido." : "Não há itens disponíveis para pedido agora."}
          </div>
        ) : (
          <div className={shared.forma}>
            <div className={shared.resumoItem}>
              <p className={shared.resumoItemNome}>{selected.name}</p>
              <p className={shared.resumoItemPreco}>
                {formatBrl(unitPriceCents)}
                {selected.unit ? ` por ${selected.unit}` : ""}
              </p>
            </div>

            <div className={shared.campo}>
              <label htmlFor="quantidade-pedido" className={shared.campoRotulo}>
                Quantidade
              </label>
              <div className={shared.passoQuantidade}>
                <button type="button" className={shared.botaoPasso} onClick={() => controller.setQuantitySafe(quantity - 1)} disabled={quantity <= 1} aria-label="Diminuir quantidade">
                  <Minus size={18} aria-hidden="true" />
                </button>
                <input
                  id="quantidade-pedido"
                  type="number"
                  min={1}
                  max={quantityMax}
                  step={1}
                  inputMode="numeric"
                  key={selected.id}
                  ref={quantityInputRef}
                  defaultValue={quantity}
                  onChange={(event) => changeQuantityText(event.currentTarget)}
                  onBlur={(event) => blurQuantityText(event.currentTarget)}
                  className={cn(shared.entrada, shared.entradaQuantidade)}
                  aria-describedby="quantidade-ajuda"
                />
                <button type="button" className={shared.botaoPasso} onClick={() => controller.setQuantitySafe(quantity + 1)} disabled={quantity >= quantityMax} aria-label="Aumentar quantidade">
                  <Plus size={18} aria-hidden="true" />
                </button>
              </div>
              <p id="quantidade-ajuda" className={shared.campoAjuda}>
                {selected.stockQuantity !== undefined ? `Máximo por pedido: ${quantityLabel(quantityMax)}.` : "Máximo por pedido: 20. A loja confirma a disponibilidade antes de cobrar."}
              </p>
            </div>

            {depositCents !== undefined && (
              <fieldset className={shared.opcaoCobranca}>
                <legend className={shared.opcaoCobrancaLegenda}>Quanto pagar agora</legend>
                <div className={shared.opcaoCobrancaGrade}>
                  <label className={cn(shared.opcaoCobrancaItem, chargeType === "total" && shared.opcaoCobrancaItemSelecionada)}>
                    <input type="radio" name="tipo-cobranca" value="total" checked={chargeType === "total"} onChange={() => controller.setChargeType("total")} />
                    <span>
                      <span className={shared.opcaoCobrancaNome}>Total</span>
                      <span className={shared.opcaoCobrancaValor}>{formatBrl(totalCents)} agora</span>
                    </span>
                  </label>
                  <label className={cn(shared.opcaoCobrancaItem, chargeType === "sinal" && shared.opcaoCobrancaItemSelecionada)}>
                    <input type="radio" name="tipo-cobranca" value="sinal" checked={chargeType === "sinal"} onChange={() => controller.setChargeType("sinal")} />
                    <span>
                      <span className={shared.opcaoCobrancaNome}>Sinal</span>
                      <span className={shared.opcaoCobrancaValor}>{formatBrl(depositCents)} agora; o restante fica para depois</span>
                    </span>
                  </label>
                </div>
              </fieldset>
            )}

            <div className={shared.campo}>
              <label htmlFor="nome-comprador" className={shared.campoRotulo}>
                Seu nome <span>(opcional)</span>
              </label>
              <input
                id="nome-comprador"
                value={controller.buyerName}
                onChange={(event) => controller.setBuyerName(event.target.value)}
                autoComplete="name"
                maxLength={80}
                className={shared.entrada}
                placeholder="Como a loja pode te chamar"
              />
            </div>
            <div className={shared.campo}>
              <label htmlFor="contato-comprador" className={shared.campoRotulo}>
                WhatsApp ou e-mail <span>(opcional)</span>
              </label>
              <input
                id="contato-comprador"
                value={controller.buyerContact}
                onChange={(event) => controller.setBuyerContact(event.target.value)}
                maxLength={120}
                className={shared.entrada}
                placeholder="Para a loja falar com você"
              />
            </div>

            <div className={shared.totais} aria-live="polite">
              <div className={shared.totaisLinha}>
                <span>Total do pedido</span>
                <strong>{formatBrl(totalCents)}</strong>
              </div>
              <div className={shared.totaisCobranca}>
                <span>Cobrança agora</span>
                <strong>{formatBrl(chargeNowCents)}</strong>
              </div>
              {chargeType === "sinal" && depositCents !== undefined && <p className={shared.totaisRestante}>Restante combinado com a loja: {formatBrl(Math.max(0, totalCents - depositCents))}</p>}
            </div>

            {checkoutError && (
              <p className={shared.erroCheckout} role="alert">
                {checkoutError}
              </p>
            )}
            <noscript>
              <p className={shared.avisoTeste}>O catálogo fica visível sem JavaScript; para criar o pedido é preciso ativá-lo.</p>
            </noscript>

            <button type="submit" className={shared.botaoPagar} disabled={busy || !selected || store.preview}>
              {busy ? <Loader2 className={shared.giro} aria-hidden="true" /> : <Wallet aria-hidden="true" />}
              {store.preview ? "Pagamento desligado na prévia" : busy ? "Preparando pagamento…" : `Pagar ${formatBrl(chargeNowCents)}`}
            </button>
            <p className={shared.microcopy}>Na próxima tela você confere o QR e o valor antes de pagar. Não envie nada fora deste pedido.</p>
          </div>
        )}
      </form>
    </aside>
  );
}

/* ---------------------------------------------------------------- barra inferior */

export function MobileOrderBar({ controller, alwaysVisible = false }: { controller: StorefrontController; alwaysVisible?: boolean }) {
  const { selected, quantity, chargeNowCents } = controller;
  const [panelVisible, setPanelVisible] = useState(false);

  useEffect(() => {
    if (!selected) return;
    const panel = document.getElementById("finalizar-pedido");
    if (!panel || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setPanelVisible(entry.isIntersecting), { threshold: 0.12 });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [selected]);

  if (!selected || panelVisible) return null;
  return (
    <div className={cn(shared.barra, !alwaysVisible && shared.barraSoMobile)} role="region" aria-label="Resumo do pedido">
      <div className={shared.barraInterior}>
        <span className={shared.barraTexto}>
          <span className={shared.barraItem}>
            {quantityLabel(quantity)} × {selected.name}
          </span>
          <strong className={shared.barraTotal}>{formatBrl(chargeNowCents)}</strong>
        </span>
        <button type="button" className={shared.barraBotao} onClick={controller.goToCheckout} aria-label="Ir para finalizar o pedido">
          Finalizar
        </button>
      </div>
    </div>
  );
}
