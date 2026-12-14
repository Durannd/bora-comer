"use client";

import { Check, Clock3, Loader2, Minus, Package, Plus, Store, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { BuyerChat, readBuyerSessionToken, rememberBuyerSession, rememberOrderContext } from "@/components/close/buyer-chat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CheckoutCreateInput, CheckoutCreateResult, PublicCatalogItem, PublicStore } from "@/lib/close-types";
import { cn } from "@/lib/utils";

function groupInteger(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/** Formatação determinística: servidor e navegador não dependem de versões diferentes de ICU. */
function formatBrl(cents: number): string {
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  return `${sign}R$ ${groupInteger(String(Math.floor(absolute / 100)))},${String(absolute % 100).padStart(2, "0")}`;
}

function isPurchasable(item: PublicCatalogItem): boolean {
  return item.availability === "disponivel" && (item.stockQuantity === undefined || item.stockQuantity > 0) && typeof item.priceCents === "number" && item.priceCents > 0;
}

function availabilityView(item: PublicCatalogItem): { label: string; className: string } {
  if (item.availability === "pausado") return { label: "Pausado", className: "border-stone-200 bg-stone-100 text-stone-700" };
  if (item.availability === "acabou" || item.stockQuantity === 0) return { label: "Acabou", className: "border-red-200 bg-red-50 text-red-800" };
  return { label: "Disponível", className: "border-emerald-200 bg-emerald-50 text-emerald-800" };
}

function stockText(item: PublicCatalogItem): string | null {
  if (item.stockQuantity === undefined) return null;
  if (item.stockQuantity <= 0) return "Sem estoque agora";
  if (item.stockQuantity === 1) return "1 unidade em estoque";
  return `${quantityLabel(item.stockQuantity)} unidades em estoque`;
}

function maxQuantityFor(item: PublicCatalogItem): number {
  const backendLimit = 20;
  if (item.stockQuantity !== undefined && item.stockQuantity > 0) return Math.max(1, Math.min(backendLimit, Math.floor(item.stockQuantity)));
  return backendLimit;
}

function attributionFromCurrentUrl(): Pick<CheckoutCreateInput, "utmSource" | "utmMedium" | "utmCampaign" | "linkCode"> {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  const read = (key: "utm_source" | "utm_medium" | "utm_campaign") => {
    const value = params.get(key)?.trim();
    return value ? value.slice(0, 160) : undefined;
  };
  const ref = params.get("ref")?.trim();
  return { utmSource: read("utm_source"), utmMedium: read("utm_medium"), utmCampaign: read("utm_campaign"), linkCode: ref ? ref.slice(0, 24) : undefined };
}

function isCheckoutResult(value: unknown): value is CheckoutCreateResult {
  return Boolean(value && typeof value === "object" && typeof (value as { ok?: unknown }).ok === "boolean");
}

function errorFromBody(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const message = (value as { error?: unknown }).error;
  return typeof message === "string" && message.trim() ? message : null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function quantityLabel(quantity: number): string {
  const rounded = Math.round(quantity * 100) / 100;
  const [integer, fraction] = String(rounded).split(".");
  return `${groupInteger(integer)}${fraction ? `,${fraction}` : ""}`;
}

export default function StorefrontClient({ store }: { store: PublicStore }) {
  const router = useRouter();
  const firstPurchasable = store.items.find(isPurchasable);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(firstPurchasable?.id ?? null);
  const [quantity, setQuantity] = useState(1);
  const [chargeType, setChargeType] = useState<"total" | "sinal">("total");
  const [buyerName, setBuyerName] = useState("");
  const [buyerContact, setBuyerContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const selected = store.items.find((item) => item.id === selectedItemId && isPurchasable(item)) ?? null;
  const businessPlace = [store.business.neighborhood, store.business.city].filter(Boolean).join(", ");
  const businessLine = [store.business.niche, businessPlace].filter(Boolean).join(" · ");
  const quantityMax = selected ? maxQuantityFor(selected) : 20;
  const unitPriceCents = selected?.priceCents ?? 0;
  const totalCents = unitPriceCents * quantity;
  const depositPerUnitCents =
    selected?.depositCents && selected.depositCents > 0 && selected.depositCents < unitPriceCents ? selected.depositCents : undefined;
  const depositCents = depositPerUnitCents ? depositPerUnitCents * quantity : undefined;
  const chargeNowCents = chargeType === "sinal" && depositCents ? depositCents : totalCents;

  function chooseItem(item: PublicCatalogItem) {
    if (!isPurchasable(item)) return;
    setSelectedItemId(item.id);
    setQuantity(1);
    setChargeType("total");
    window.setTimeout(() => {
      const panel = document.getElementById("finalizar-pedido");
      const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      panel?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      panel?.focus({ preventScroll: true });
    }, 0);
  }

  function setQuantitySafe(value: number) {
    const next = Number.isFinite(value) ? Math.floor(value) : 1;
    setQuantity(Math.min(quantityMax, Math.max(1, next)));
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setCheckoutError(null);

    try {
      const sessionBefore = readBuyerSessionToken(store.business.slug);
      const payload: CheckoutCreateInput = {
        slug: store.business.slug,
        itemId: selected.id,
        quantity,
        chargeType: depositCents ? chargeType : "total",
        buyerName: buyerName.trim() || undefined,
        buyerContact: buyerContact.trim() || undefined,
        sessionToken: sessionBefore ?? undefined,
        sourceChannel: "loja",
        ...attributionFromCurrentUrl(),
      };
      const response = await fetch("/api/close/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson(response);
      if (!response.ok) throw new Error("Não foi possível criar o checkout agora. Tente de novo em instantes.");
      if (!isCheckoutResult(body) || !body.ok || !body.order?.code) {
        throw new Error(errorFromBody(body) ?? "Não foi possível criar o checkout agora.");
      }

      const tokenToKeep = body.sessionToken ?? sessionBefore;
      if (tokenToKeep) rememberBuyerSession(store.business.slug, tokenToKeep);
      rememberOrderContext(body.order.code, { slug: store.business.slug, sessionToken: tokenToKeep ?? undefined });
      router.push(`/checkout/${encodeURIComponent(body.order.code)}`);
    } catch (cause) {
      setCheckoutError(cause instanceof Error && cause.message ? cause.message : "Não foi possível criar o checkout agora.");
      setBusy(false);
    }
  }

  return (
    <main className="bg-background text-foreground min-h-dvh">
      <header className="border-b bg-card/80">
        <div className="mx-auto flex max-w-5xl items-start gap-4 px-4 py-5 sm:px-6">
          <span className="bg-ember-soft text-ember grid size-12 shrink-0 place-items-center rounded-2xl" aria-hidden="true">
            <Store className="size-6" />
          </span>
          <div className="min-w-0">
            <p className="text-ember text-xs font-semibold tracking-widest uppercase">Vitrine da loja</p>
            <h1 className="font-display mt-1 text-3xl leading-tight tracking-tight sm:text-4xl">{store.business.name}</h1>
            {businessLine && <p className="text-muted-foreground mt-1 text-sm sm:text-base">{businessLine}</p>}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:py-8">
        <section className="rounded-3xl border bg-card p-4 shadow-sm sm:p-5" aria-label="Como funciona o pedido">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-xl">Peça direto por aqui</h2>
              <p className="text-muted-foreground mt-1 text-sm leading-relaxed">
                Escolha um item, confira o valor e pague em {store.payment.token}. A confirmação acontece na própria tela de checkout.
              </p>
            </div>
            <Badge variant="outline" className="w-fit border-ember/30 bg-ember-soft/60 px-3 py-1 text-ember">
              Pagamento em {store.payment.token}
              {store.payment.cluster === "devnet" ? " · devnet" : ""}
            </Badge>
          </div>
          {store.payment.cluster === "devnet" && (
            <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              Esta loja está em ambiente de teste da Solana devnet. Não envie ativos reais.
            </p>
          )}
        </section>

        <BuyerChat slug={store.business.slug} itemId={selected?.id} />

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section aria-labelledby="catalogo-titulo" className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-ember text-xs font-semibold tracking-widest uppercase">Catálogo atual</p>
                <h2 id="catalogo-titulo" className="font-display mt-1 text-2xl tracking-tight">
                  O que está à venda
                </h2>
              </div>
              <p className="text-muted-foreground text-sm tabular-nums">{store.items.length} {store.items.length === 1 ? "item" : "itens"}</p>
            </div>

            {store.items.length === 0 ? (
              <div className="rounded-3xl border border-dashed bg-card p-6 text-center">
                <p className="font-medium">Nenhum item publicado no momento.</p>
                <p className="text-muted-foreground mt-1 text-sm">Volte mais tarde ou peça um catálogo atualizado à loja.</p>
              </div>
            ) : (
              <ol className="grid gap-3 sm:grid-cols-2">
                {store.items.map((item) => {
                  const purchasable = isPurchasable(item);
                  const selectedCard = selected?.id === item.id;
                  const availability = availabilityView(item);
                  const stock = stockText(item);
                  return (
                    <li key={item.id}>
                      <article
                        className={cn(
                          "h-full rounded-3xl border bg-card p-4 shadow-sm transition-shadow",
                          selectedCard && "border-ember ring-2 ring-ember/15",
                          !purchasable && "bg-stone-50/80",
                        )}
                        aria-label={`${item.name}, ${item.priceCents ? formatBrl(item.priceCents) : "preço sob consulta"}`}
                      >
                        <div className="flex items-start gap-3">
                          <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", purchasable ? "bg-ember-soft text-ember" : "bg-muted text-muted-foreground")} aria-hidden="true">
                            {item.kind === "servico" ? <Clock3 className="size-5" /> : <Package className="size-5" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline" className={availability.className}>
                                {availability.label}
                              </Badge>
                              <span className="text-muted-foreground text-xs">{item.kind === "servico" ? "Serviço" : "Produto"}</span>
                            </div>
                            <h3 className="mt-2 text-lg leading-snug font-semibold">{item.name}</h3>
                            {item.description && <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{item.description}</p>}
                          </div>
                        </div>

                        <div className="mt-4 flex items-end justify-between gap-3 border-t pt-3">
                          <div>
                            {item.priceCents ? (
                              <>
                                <p className="text-xl font-semibold tracking-tight">{formatBrl(item.priceCents)}</p>
                                {item.unit && <p className="text-muted-foreground text-xs">por {item.unit}</p>}
                              </>
                            ) : (
                              <p className="text-sm font-medium text-muted-foreground">Preço sob consulta</p>
                            )}
                            <p className="text-muted-foreground mt-1 text-xs">
                              {[stock, item.durationMinutes ? `${item.durationMinutes} min` : null].filter(Boolean).join(" · ") || "Disponibilidade informada pela loja"}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant={selectedCard ? "default" : "outline"}
                            className={cn("h-11 rounded-full px-4", selectedCard && "bg-ember text-white hover:bg-ember/90")}
                            disabled={!purchasable}
                            onClick={() => chooseItem(item)}
                            aria-pressed={selectedCard}
                            aria-label={!purchasable ? `${item.name} indisponível` : selectedCard ? `${item.name} selecionado` : `Comprar ${item.name}`}
                          >
                            {selectedCard ? (
                              <>
                                <Check /> Selecionado
                              </>
                            ) : purchasable ? (
                              "Comprar"
                            ) : item.priceCents ? (
                              "Indisponível"
                            ) : (
                              "Sem preço"
                            )}
                          </Button>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <aside id="finalizar-pedido" tabIndex={-1} aria-labelledby="finalizar-titulo" className="scroll-mt-6 rounded-3xl border bg-card p-5 shadow-sm outline-none focus:ring-2 focus:ring-ember/35 lg:sticky lg:top-6">
            <form onSubmit={submitCheckout} className="space-y-5">
              <div>
                <p className="text-ember text-xs font-semibold tracking-widest uppercase">Pedido direto</p>
                <h2 id="finalizar-titulo" className="font-display mt-1 text-2xl tracking-tight">
                  Finalizar compra
                </h2>
              </div>

              {!selected ? (
                <div className="rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
                  {store.items.length ? "Escolha um item disponível no catálogo para montar o pedido." : "Não há itens disponíveis para pedido agora."}
                </div>
              ) : (
                <>
                  <div className="rounded-2xl bg-secondary/70 p-4">
                    <p className="font-medium">{selected.name}</p>
                    <p className="text-muted-foreground mt-1 text-sm">
                      {formatBrl(unitPriceCents)}
                      {selected.unit ? ` por ${selected.unit}` : ""}
                    </p>
                  </div>

                  <div>
                    <Label htmlFor="quantidade-pedido">Quantidade</Label>
                    <div className="mt-2 flex items-center gap-2">
                      <Button type="button" variant="outline" size="icon" className="size-11 rounded-2xl" onClick={() => setQuantitySafe(quantity - 1)} disabled={quantity <= 1} aria-label="Diminuir quantidade">
                        <Minus />
                      </Button>
                      <Input
                        id="quantidade-pedido"
                        type="number"
                        min={1}
                        max={quantityMax}
                        step={1}
                        inputMode="numeric"
                        value={quantity}
                        onChange={(event) => setQuantitySafe(Number(event.target.value))}
                        className="h-11 rounded-2xl text-center text-base font-medium"
                        aria-describedby="quantidade-ajuda"
                      />
                      <Button type="button" variant="outline" size="icon" className="size-11 rounded-2xl" onClick={() => setQuantitySafe(quantity + 1)} disabled={quantity >= quantityMax} aria-label="Aumentar quantidade">
                        <Plus />
                      </Button>
                    </div>
                    <p id="quantidade-ajuda" className="text-muted-foreground mt-1 text-xs">
                      {selected.stockQuantity !== undefined ? `Máximo por checkout: ${quantityLabel(quantityMax)}.` : "Máximo por checkout: 20. A loja confirma a disponibilidade no pedido."}
                    </p>
                  </div>

                  {depositCents !== undefined && (
                    <fieldset>
                      <legend className="text-sm font-medium">Quanto pagar agora</legend>
                      <div className="mt-2 grid gap-2">
                        <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors", chargeType === "total" ? "border-ember bg-ember-soft/50" : "bg-white")}>
                          <input type="radio" name="tipo-cobranca" value="total" checked={chargeType === "total"} onChange={() => setChargeType("total")} className="mt-1 accent-ember" />
                          <span>
                            <span className="block text-sm font-medium">Total</span>
                            <span className="text-muted-foreground text-sm">{formatBrl(totalCents)} agora</span>
                          </span>
                        </label>
                        <label className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-3 transition-colors", chargeType === "sinal" ? "border-ember bg-ember-soft/50" : "bg-white")}>
                          <input type="radio" name="tipo-cobranca" value="sinal" checked={chargeType === "sinal"} onChange={() => setChargeType("sinal")} className="mt-1 accent-ember" />
                          <span>
                            <span className="block text-sm font-medium">Sinal</span>
                            <span className="text-muted-foreground text-sm">{formatBrl(depositCents)} agora; o restante fica para depois</span>
                          </span>
                        </label>
                      </div>
                    </fieldset>
                  )}

                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="nome-comprador">Seu nome <span className="text-muted-foreground font-normal">(opcional)</span></Label>
                      <Input id="nome-comprador" value={buyerName} onChange={(event) => setBuyerName(event.target.value)} autoComplete="name" maxLength={80} className="mt-2 h-11 rounded-2xl" placeholder="Como a loja pode te chamar" />
                    </div>
                    <div>
                      <Label htmlFor="contato-comprador">WhatsApp ou e-mail <span className="text-muted-foreground font-normal">(opcional)</span></Label>
                      <Input id="contato-comprador" value={buyerContact} onChange={(event) => setBuyerContact(event.target.value)} maxLength={120} className="mt-2 h-11 rounded-2xl" placeholder="Para a loja falar com você" />
                    </div>
                  </div>

                  <div className="rounded-2xl bg-secondary/70 p-4" aria-live="polite">
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="text-muted-foreground">Total do pedido</span>
                      <span className="font-medium">{formatBrl(totalCents)}</span>
                    </div>
                    <div className="mt-2 flex justify-between gap-3 border-t border-border/70 pt-2">
                      <span className="font-medium">Cobrança agora</span>
                      <span className="text-lg font-semibold">{formatBrl(chargeNowCents)}</span>
                    </div>
                    {chargeType === "sinal" && depositCents !== undefined && (
                      <p className="text-muted-foreground mt-1 text-xs">Restante combinado com a loja: {formatBrl(Math.max(0, totalCents - depositCents))}</p>
                    )}
                  </div>

                  {checkoutError && (
                    <p className="rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950" role="alert">
                      {checkoutError}
                    </p>
                  )}
                  <noscript>
                    <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                      O catálogo fica visível sem JavaScript; para criar o checkout é preciso ativá-lo.
                    </p>
                  </noscript>

                  <Button type="submit" className="h-12 w-full rounded-2xl bg-ember text-base text-white hover:bg-ember/90" disabled={busy || !selected}>
                    {busy ? <Loader2 className="animate-spin" /> : <Wallet />}
                    {busy ? "Criando checkout…" : `Pagar ${formatBrl(chargeNowCents)} em ${store.payment.token}`}
                  </Button>
                  <p className="text-muted-foreground text-center text-xs leading-relaxed">
                    Você verá o QR e o endereço na próxima tela. Não envie valores fora do checkout gerado.
                  </p>
                </>
              )}
            </form>
          </aside>
        </div>
      </div>
    </main>
  );
}
