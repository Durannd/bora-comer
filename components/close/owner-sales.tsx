"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, Copy, ExternalLink, Link2, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Section, Stat } from "@/components/app/ui-bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatDateTime, formatDecimal } from "@/lib/agents";
import { errorMessage, UserError } from "@/lib/errors";
import { explorerTxUrl } from "@/lib/solana";
import { formatBrl } from "@/convex/lib/catalog";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";

type OrderRow = FunctionReturnType<typeof api.close.orders>[number];
type OrderStatus = OrderRow["status"];

type CheckoutForm = {
  itemId: string;
  quantity: string;
  chargeType: "total" | "sinal";
  buyerName: string;
  buyerContact: string;
  sourceChannel: string;
};

const EMPTY_CHECKOUT_FORM: CheckoutForm = {
  itemId: "",
  quantity: "1",
  chargeType: "total",
  buyerName: "",
  buyerContact: "",
  sourceChannel: "manual",
};

const STATUS_COPY: Record<OrderStatus, { label: string; className: string }> = {
  cotando: { label: "Calculando valor", className: "border-sky-200 bg-sky-50 text-sky-800" },
  pendente: { label: "Aguardando pagamento", className: "border-amber-200 bg-amber-50 text-amber-900" },
  pago: { label: "Pago", className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
  expirado: { label: "Expirado", className: "border-stone-200 bg-stone-100 text-stone-700" },
  cancelado: { label: "Cancelado", className: "border-stone-200 bg-stone-100 text-stone-700" },
  erro: { label: "Erro", className: "border-red-200 bg-red-50 text-red-800" },
};

const CHANNEL_LABEL: Record<string, string> = {
  manual: "Balcão",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  loja: "Loja pública",
  conversa: "Conversa do comprador",
  copiloto: "Copiloto",
};

function channelLabel(value: string | undefined): string {
  if (!value || value === "(direto)") return "Direto";
  return CHANNEL_LABEL[value] ?? value.replace(/[-_]+/g, " ");
}

function checkoutPath(code: string): string {
  return `/checkout/${code}`;
}

export function OwnerSales({ businessId }: { businessId: Id<"businesses"> }) {
  const orders = useQuery(api.close.orders, { businessId, limit: 50 });
  const stats = useQuery(api.close.stats, { businessId, days: 30 });
  const items = useQuery(api.catalog.list, { businessId });
  const settings = useQuery(api.close.settings, { businessId });
  const createCheckout = useMutation(api.close.createCheckout);
  const verifyNow = useMutation(api.close.verifyNow);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<CheckoutForm>(EMPTY_CHECKOUT_FORM);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<{ code: string; path: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<Id<"salesOrders"> | null>(null);

  const sellableItems = items?.filter((item) => item.active && item.availability === "disponivel" && item.priceCents) ?? [];
  const selectedItem = sellableItems.find((item) => String(item._id) === form.itemId);
  const quantityPreview = Math.max(1, Math.min(20, Number.parseInt(form.quantity, 10) || 1));
  const unitChargePreview =
    selectedItem?.priceCents === undefined
      ? undefined
      : form.chargeType === "sinal" && selectedItem.depositCents
        ? selectedItem.depositCents
        : selectedItem.priceCents;
  const chargePreview = unitChargePreview === undefined ? undefined : unitChargePreview * quantityPreview;
  const storePath = settings?.store.active ? `/loja/${encodeURIComponent(settings.store.slug)}` : null;

  function set<K extends keyof CheckoutForm>(key: K, value: CheckoutForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function closeForm() {
    setFormOpen(false);
    setForm(EMPTY_CHECKOUT_FORM);
  }

  async function copyCheckout(code: string) {
    const path = checkoutPath(code);
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((current) => (current === code ? null : current)), 1500);
      toast.success("Link de pagamento copiado.");
    } catch {
      toast.error("Não deu para copiar. Selecione o endereço e copie manualmente.");
    }
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreating(true);
    try {
      if (!selectedItem) throw new UserError("Escolha um item disponível com preço para criar o link de pagamento.");
      const quantity = Number(form.quantity);
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) throw new UserError("A quantidade precisa ser um inteiro entre 1 e 20.");
      const result = await createCheckout({
        businessId,
        itemId: selectedItem._id,
        quantity,
        chargeType: form.chargeType,
        buyerName: form.buyerName.trim() || undefined,
        buyerContact: form.buyerContact.trim() || undefined,
        sourceChannel: form.sourceChannel,
      });
      const path = checkoutPath(result.code);
      setCreated({ code: result.code, path });
      setForm((current) => ({ ...current, quantity: "1", buyerName: "", buyerContact: "" }));
      setFormOpen(false);
      toast.success("Link criado. O valor e o QR ficam prontos em instantes.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível criar o link de pagamento."));
    } finally {
      setCreating(false);
    }
  }

  async function verify(order: OrderRow) {
    setVerifyingId(order._id);
    try {
      await verifyNow({ businessId, orderId: order._id });
      toast.success("Verificação iniciada. O status atualiza sozinho quando a rede confirmar.");
    } catch (error) {
      toast.error(errorMessage(error, "Não foi possível verificar agora."));
    } finally {
      setVerifyingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <Section
        title="Cobrar um cliente"
        hint="Gere um link de pagamento para mandar no WhatsApp, no balcão ou onde a venda começou. O cliente vê o valor em reais e as instruções antes de pagar."
        action={
          <div className="flex flex-wrap gap-2">
            {storePath && (
              <Button size="sm" variant="outline" asChild>
                <a href={storePath} target="_blank" rel="noreferrer">
                  <ExternalLink /> Abrir vitrine
                </a>
              </Button>
            )}
            <Button
              size="sm"
              className="bg-ember hover:bg-ember/90 text-white"
              disabled={items === undefined || sellableItems.length === 0}
              onClick={formOpen ? closeForm : () => setFormOpen(true)}
            >
              {formOpen ? <X /> : <Plus />} {formOpen ? "Fechar" : "Novo link"}
            </Button>
          </div>
        }
      >
        {created && (
          <div className="mb-4 rounded-2xl border border-emerald-300 bg-emerald-50 p-4" role="status">
            <div className="flex flex-wrap items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-600 text-white" aria-hidden="true">
                <Link2 className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-emerald-950">Link de pagamento pronto para enviar</p>
                <p className="mt-0.5 text-sm text-emerald-900/80">
                  Copie e mande para o cliente. O valor e o QR aparecem na página em instantes.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg bg-white px-3 py-2 text-sm shadow-xs">{created.path}</code>
                  <Button size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => void copyCheckout(created.code)}>
                    {copiedCode === created.code ? <Check /> : <Copy />} Copiar link
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {items !== undefined && sellableItems.length === 0 && (
          <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            Para criar um link de pagamento, cadastre no catálogo um item ativo, disponível e com preço.
          </p>
        )}

        {formOpen && (
          <form className="rounded-2xl border border-ember/30 bg-ember-soft/25 p-4" onSubmit={(event) => void submitCheckout(event)}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Item" wide>
                <NativeSelect
                  value={form.itemId}
                  onChange={(event) => {
                    const itemId = event.target.value;
                    const item = sellableItems.find((candidate) => String(candidate._id) === itemId);
                    setForm((current) => ({ ...current, itemId, chargeType: item?.depositCents ? current.chargeType : "total" }));
                  }}
                  required
                >
                  <NativeSelectOption value="" disabled>
                    Escolha um item disponível
                  </NativeSelectOption>
                  {sellableItems.map((item) => (
                    <NativeSelectOption key={item._id} value={item._id}>
                      {item.name} · {formatBrl(item.priceCents ?? 0)}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Quantidade">
                <Input type="number" min={1} max={20} step={1} value={form.quantity} onChange={(event) => set("quantity", event.target.value)} required />
              </Field>
              <Field label="Cobrança">
                <NativeSelect value={form.chargeType} onChange={(event) => set("chargeType", event.target.value as CheckoutForm["chargeType"])}>
                  <NativeSelectOption value="total">Total agora</NativeSelectOption>
                  <NativeSelectOption value="sinal" disabled={!selectedItem?.depositCents}>
                    Só o sinal agora
                  </NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field label="Canal da venda">
                <NativeSelect value={form.sourceChannel} onChange={(event) => set("sourceChannel", event.target.value)}>
                  <NativeSelectOption value="manual">Balcão / atendimento direto</NativeSelectOption>
                  <NativeSelectOption value="whatsapp">WhatsApp</NativeSelectOption>
                  <NativeSelectOption value="instagram">Instagram</NativeSelectOption>
                </NativeSelect>
              </Field>
              <Field label="Nome do cliente (opcional)">
                <Input value={form.buyerName} onChange={(event) => set("buyerName", event.target.value)} maxLength={80} placeholder="Maria" />
              </Field>
              <Field label="Contato do cliente (opcional)">
                <Input value={form.buyerContact} onChange={(event) => set("buyerContact", event.target.value)} maxLength={120} placeholder="WhatsApp ou e-mail" />
              </Field>
            </div>

            {selectedItem && chargePreview !== undefined && (
              <div className="mt-4 rounded-xl bg-white/80 p-3 text-sm" aria-live="polite">
                <p className="font-medium">{selectedItem.name}</p>
                <p className="text-muted-foreground mt-0.5">
                  {quantityPreview} × {formatBrl(unitChargePreview ?? 0)} = <b className="text-foreground">{formatBrl(chargePreview)}</b> cobrados agora
                </p>
                {form.chargeType === "sinal" && selectedItem.depositCents !== undefined && (
                  <p className="text-muted-foreground mt-0.5 text-xs">O restante é combinado diretamente com o cliente.</p>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              <Button type="submit" className="bg-ember hover:bg-ember/90 text-white max-md:min-h-11" disabled={creating || !selectedItem}>
                {creating ? <Loader2 className="animate-spin" /> : <Link2 />} Criar link de pagamento
              </Button>
              <Button type="button" variant="outline" disabled={creating} onClick={closeForm}>
                Cancelar
              </Button>
            </div>
          </form>
        )}
      </Section>

      <Section title="Vendas e atribuição" hint="Últimos 30 dias: dinheiro confirmado, pagamentos em aberto e de onde vieram as vendas pagas.">
        {stats === undefined ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-busy="true">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} className="h-28 rounded-2xl" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Stat label="Receita confirmada" value={formatBrl(stats.revenueCents)} hint={`${plural(stats.sales, "venda paga", "vendas pagas")}`} />
              <Stat label="Vendas pagas" value={stats.sales} hint={`de ${plural(stats.checkouts, "link criado", "links criados")}`} />
              <Stat
                label="Pagamentos pendentes"
                value={stats.pending}
                hint={stats.pending ? "Aguardando cálculo ou pagamento" : "Nenhum pagamento esperando"}
                tone={stats.pending ? "neutral" : "good"}
              />
              <Stat label="Conversão" value={`${formatDecimal(stats.conversionPct)}%`} hint="links criados → pagos" />
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
              <Attribution title="Canal" rows={stats.byChannel} label={channelLabel} />
              <Attribution title="Origem do link" rows={stats.byUtmSource} />
              <Attribution title="Campanha" rows={stats.byCampaign} />
              <Attribution title="Links rastreados" rows={stats.byLink.map((row) => ({ key: row.label, revenueCents: row.revenueCents, sales: row.sales }))} />
              <Attribution title="Posts que venderam" rows={stats.byPost.map((row) => ({ key: row.label, revenueCents: row.revenueCents, sales: row.sales }))} />
              <div className="rounded-xl border p-3">
                <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Conversas</h3>
                <p className="mt-2 text-2xl font-semibold tabular-nums">{stats.conversations}</p>
                <p className="text-muted-foreground text-sm">pedidos ligados à conversa do comprador</p>
              </div>
            </div>
          </>
        )}

        <div className="mt-6 border-t pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-medium">Pagamentos recentes</h3>
              <p className="text-muted-foreground text-xs">Copie o link ou verifique o pagamento sem esperar o próximo ciclo.</p>
            </div>
          </div>
          {orders === undefined ? (
            <div className="grid gap-3 xl:grid-cols-2" aria-busy="true">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-36 rounded-2xl" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <p className="text-muted-foreground rounded-xl border border-dashed p-4 text-sm">
              Nenhum pagamento ainda. Crie um link acima ou abra a loja pública depois de configurar a carteira e o catálogo.
            </p>
          ) : (
            <div className="grid gap-3 xl:grid-cols-2">
              {orders.map((order) => (
                <OrderCard
                  key={order._id}
                  order={order}
                  copied={copiedCode === order.code}
                  verifying={verifyingId === order._id}
                  onCopy={(code) => void copyCheckout(code)}
                  onVerify={() => void verify(order)}
                />
              ))}
            </div>
          )}
        </div>
      </Section>
    </div>
  );
}

function Attribution({
  title,
  rows,
  label = (key) => (key === "(direto)" ? "Direto" : key),
}: {
  title: string;
  rows: Array<{ key: string; revenueCents: number; sales: number }>;
  label?: (key: string) => string;
}) {
  return (
    <div className="rounded-xl border p-3">
      <h3 className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-sm">Nenhuma venda paga ainda.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {rows.map((row, index) => (
            <li key={`${row.key}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">{label(row.key)}</span>
              <span className="shrink-0 text-right">
                <b>{formatBrl(row.revenueCents)}</b>
                <span className="text-muted-foreground block text-xs">{plural(row.sales, "venda", "vendas")}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderCard({
  order,
  copied,
  verifying,
  onCopy,
  onVerify,
}: {
  order: OrderRow;
  copied: boolean;
  verifying: boolean;
  onCopy: (code: string) => void;
  onVerify: () => void;
}) {
  const status = STATUS_COPY[order.status];
  const attribution = [
    channelLabel(order.sourceChannel),
    order.utmSource ? `origem ${order.utmSource}` : null,
    order.utmCampaign ? `campanha ${order.utmCampaign}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const buyer = [order.buyerName, order.buyerContact].filter(Boolean).join(" · ");
  const shortSignature = order.signature && order.signature.length > 20 ? `${order.signature.slice(0, 8)}…${order.signature.slice(-8)}` : order.signature;

  return (
    <article className={cn("min-w-0 rounded-2xl border p-4 text-sm", order.status === "pago" ? "border-emerald-200 bg-emerald-50/40" : "bg-card")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="font-medium break-words">
            {order.quantity} × {order.title}
          </h4>
          <p className="text-muted-foreground mt-0.5 text-xs">Criado em {formatDateTime(order.createdAt)}</p>
        </div>
        <Badge variant="outline" className={cn("shrink-0", status.className)}>
          {status.label}
        </Badge>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <p className="text-muted-foreground text-xs">Cobrança agora</p>
          <p className="font-semibold">{formatBrl(order.chargeCents)}</p>
        </div>
        <div>
          <p className="text-muted-foreground text-xs">Total do pedido</p>
          <p>{formatBrl(order.totalCents)}</p>
        </div>
      </div>

      <div className="text-muted-foreground mt-3 space-y-1 text-xs">
        <p>{attribution}</p>
        {buyer && <p className="text-foreground">Comprador: {buyer}</p>}
        {order.amountToken && (
          <p>
            Valor cotado: {order.amountToken} {order.paymentToken} ·{" "}
            <a className="font-medium text-emerald-900 underline underline-offset-2" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
              Powered by CoinGecko API
            </a>
          </p>
        )}
        {order.paidAt && <p className="font-medium text-emerald-800">Pagamento confirmado em {formatDateTime(order.paidAt)}</p>}
        {order.signature && (
          <p className="break-all">
            Transação: <code className="text-foreground">{shortSignature}</code>
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t pt-3">
        <Button size="sm" variant="outline" onClick={() => onCopy(order.code)}>
          {copied ? <Check /> : <Copy />} Copiar link
        </Button>
        {order.status === "pago" && (
          <Button size="sm" variant="outline" asChild>
            <a href={checkoutPath(order.code)} target="_blank" rel="noreferrer">
              Ver recibo
            </a>
          </Button>
        )}
        {order.signature && order.paymentCluster && (
          <Button size="sm" variant="outline" asChild>
            <a href={explorerTxUrl(order.signature, order.paymentCluster)} target="_blank" rel="noreferrer">
              <ExternalLink /> Ver transação
            </a>
          </Button>
        )}
        {(order.status === "pendente" || order.status === "expirado") && (
          <Button size="sm" variant="outline" disabled={verifying} onClick={onVerify}>
            {verifying ? <Loader2 className="animate-spin" /> : <RefreshCw />} Verificar agora
          </Button>
        )}
      </div>
    </article>
  );
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={wide ? "block min-w-0 sm:col-span-2 lg:col-span-3" : "block min-w-0"}>
      <span className="text-muted-foreground mb-1 block text-xs">{label}</span>
      <span className="block w-full [&>div]:w-full">{children}</span>
    </label>
  );
}
