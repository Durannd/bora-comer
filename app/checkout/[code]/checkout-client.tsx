"use client";

import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  ExternalLink,
  Loader2,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Wallet,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BuyerChat, readOrderContext, rememberBuyerSession, type CloseOrderContext } from "@/components/close/buyer-chat";
import { PaymentQr } from "@/components/close/payment-qr";
import { Button } from "@/components/ui/button";
import type { OrderStatus, PublicOrder } from "@/lib/close-types";
import { endpointForDisplay } from "@/lib/quote-display";
import { explorerTxUrl } from "@/lib/solana";
import { cn } from "@/lib/utils";

// Fuso fixo evita divergência de hidratação entre servidor UTC e navegador do comprador.
const dateTime = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const timeOnly = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/Sao_Paulo" });

function groupInteger(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatMoneyParts(value: number): string {
  const sign = value < 0 ? "-" : "";
  const [integer, fraction = "00"] = Math.abs(value).toFixed(2).split(".");
  return `${sign}R$ ${groupInteger(integer)},${fraction}`;
}

/** Formatação determinística: servidor e navegador não dependem de versões diferentes de ICU. */
function formatBrl(cents: number): string {
  return formatMoneyParts(Math.round(cents) / 100);
}

function formatBrlUnit(value: number): string {
  return formatMoneyParts(value);
}

function formatCompactUsd(value: number): string {
  const abs = Math.abs(value);
  const [divisor, suffix] = abs >= 1_000_000_000 ? [1_000_000_000, " bi"] : abs >= 1_000_000 ? [1_000_000, " mi"] : abs >= 1_000 ? [1_000, " mil"] : [1, ""];
  const scaled = value / divisor;
  const decimals = Math.abs(scaled) >= 100 ? 0 : Math.abs(scaled) >= 10 ? 1 : 2;
  return `US$ ${scaled.toFixed(decimals).replace(".", ",")}${suffix}`;
}

function formatSignedPct(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1).replace(".", ",")}%`;
}

function formatDateTime(timestamp: number): string {
  return dateTime.format(new Date(timestamp));
}

function formatTime(timestamp: number): string {
  return timeOnly.format(new Date(timestamp));
}

function truncateMiddle(value: string, start = 8, end = 8): string {
  if (value.length <= start + end + 3) return value;
  return `${value.slice(0, start)}…${value.slice(-end)}`;
}

function formatCountdown(milliseconds: number): string {
  const totalSeconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours) return `${hours}h ${String(minutes).padStart(2, "0")}min`;
  if (minutes) return `${minutes}min ${String(seconds).padStart(2, "0")}s`;
  return `${seconds}s`;
}

function isActiveStatus(status: OrderStatus): boolean {
  return status === "cotando" || status === "pendente";
}

function isOrderStatus(status: unknown): status is OrderStatus {
  return status === "cotando" || status === "pendente" || status === "pago" || status === "expirado" || status === "cancelado" || status === "erro";
}

function isPublicOrder(value: unknown): value is PublicOrder {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<PublicOrder>;
  return Boolean(
    typeof candidate.code === "string" &&
      isOrderStatus(candidate.status) &&
      typeof candidate.title === "string" &&
      typeof candidate.quantity === "number" &&
      typeof candidate.totalCents === "number" &&
      typeof candidate.chargeCents === "number" &&
      (candidate.chargeType === "total" || candidate.chargeType === "sinal") &&
      typeof candidate.businessName === "string" &&
      typeof candidate.recipientWallet === "string" &&
      (candidate.paymentToken === "SOL" || candidate.paymentToken === "USDC") &&
      (candidate.paymentCluster === "mainnet" || candidate.paymentCluster === "devnet") &&
      typeof candidate.expiresAt === "number" &&
      typeof candidate.createdAt === "number",
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function solanaPaymentUrl(order: PublicOrder): string | null {
  const url = order.paymentUrl?.trim();
  return url && /^solana:/i.test(url) ? url : null;
}

async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Tenta o caminho antigo abaixo antes de desistir.
  }
  try {
    const area = document.createElement("textarea");
    area.value = value;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    area.remove();
    return copied;
  } catch {
    return false;
  }
}

type CopyField = "url" | "address" | "hash";

function useCopyFeedback() {
  const [copied, setCopied] = useState<CopyField | null>(null);
  const [copyError, setCopyError] = useState<{ field: CopyField; message: string } | null>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    };
  }, []);

  const copy = useCallback(async (value: string, field: CopyField) => {
    const ok = await copyText(value);
    if (!ok) {
      const message =
        field === "url"
          ? "Não deu para copiar o link neste aparelho. Use o QR ou abra direto na carteira."
          : field === "address"
            ? "Não deu para copiar o endereço neste aparelho. Use o QR ou o link de pagamento."
            : "Não deu para copiar o hash neste aparelho. Abra a transação no Solana Explorer.";
      setCopyError({ field, message });
      return;
    }
    setCopyError(null);
    setCopied(field);
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current);
    timeoutRef.current = window.setTimeout(() => setCopied(null), 1600);
  }, []);

  return { copied, copyError, copy };
}

function StatusChip({ status }: { status: OrderStatus }) {
  const meta: Record<OrderStatus, { label: string; className: string; Icon: typeof Clock3 }> = {
    cotando: { label: "Preparando cotação", className: "border-amber-200 bg-amber-50 text-amber-900", Icon: Clock3 },
    pendente: { label: "Aguardando pagamento", className: "border-amber-200 bg-amber-50 text-amber-900", Icon: Clock3 },
    pago: { label: "Pagamento confirmado", className: "border-emerald-200 bg-emerald-50 text-emerald-800", Icon: CheckCircle2 },
    expirado: { label: "Checkout expirado", className: "border-stone-200 bg-stone-100 text-stone-700", Icon: XCircle },
    cancelado: { label: "Checkout cancelado", className: "border-stone-200 bg-stone-100 text-stone-700", Icon: XCircle },
    erro: { label: "Erro no pagamento", className: "border-red-200 bg-red-50 text-red-800", Icon: AlertTriangle },
  };
  const { label, className, Icon } = meta[status];
  return (
    <span role="status" className={cn("inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold", className)}>
      <Icon className="size-3.5" aria-hidden="true" /> {label}
    </span>
  );
}

function VerifyControls({
  checking,
  error,
  lastCheckAt,
  onVerify,
}: {
  checking: boolean;
  error: string | null;
  lastCheckAt: number | null;
  onVerify: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button type="button" variant="outline" className="h-11 rounded-2xl bg-white" onClick={onVerify} disabled={checking}>
          {checking ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {checking ? "Verificando…" : "Já paguei, verificar agora"}
        </Button>
        <p className="text-muted-foreground text-xs">A página também verifica automaticamente a cada 7 segundos.</p>
      </div>
      {lastCheckAt && <p className="text-muted-foreground text-xs">Última verificação às {formatTime(lastCheckAt)}.</p>}
      {error && (
        <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function CoinGeckoAttribution({ source }: { source?: string }) {
  const usesGeckoTerminal = source?.toLowerCase().includes("geckoterminal") ?? false;
  return (
    <div className="text-xs leading-relaxed text-emerald-950">
      <a className="font-semibold underline underline-offset-2" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        Powered by CoinGecko API
      </a>
      {usesGeckoTerminal && (
        <>
          {" · "}
          <a className="font-semibold underline underline-offset-2" href="https://www.geckoterminal.com/" target="_blank" rel="noreferrer">
            On-chain data provided by GeckoTerminal
          </a>
        </>
      )}
    </div>
  );
}

function marketStatusView(status: PublicOrder["quoteMarketStatus"]): { label: string; className: string; tone: "ok" | "warning" | "neutral" } {
  if (status === "verificado") return { label: "Verificado", className: "border-emerald-200 bg-emerald-50 text-emerald-900", tone: "ok" };
  if (status === "atencao") return { label: "Atenção", className: "border-amber-200 bg-amber-50 text-amber-950", tone: "warning" };
  return { label: "Parcial", className: "border-stone-200 bg-stone-50 text-stone-800", tone: "neutral" };
}

function QuoteMarketCheck({ order }: { order: PublicOrder }) {
  const hasMetrics = order.quoteVolume24hUsd !== undefined || order.quoteReserveUsd !== undefined || order.quotePriceChange24hPct !== undefined;
  if (!order.quoteMarketStatus && !hasMetrics) return null;
  const view = marketStatusView(order.quoteMarketStatus);
  const Icon = view.tone === "warning" ? AlertTriangle : ShieldCheck;
  const freshnessAt = order.quoteMarketAt ?? order.quoteAt;
  const freshnessLabel = order.quoteMarketAt !== undefined ? "Último dado de mercado" : "Cotação registrada";
  return (
    <div className={cn("rounded-2xl border p-3 text-xs leading-relaxed", view.className)}>
      <div className="flex items-start gap-2">
        <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <p className="font-semibold">CoinGecko market check</p>
            <span className="rounded-full border border-current/20 px-2 py-0.5 text-[11px] font-medium">{view.label}</span>
          </div>
          {order.quoteMarketSummary && <p className="mt-1">{order.quoteMarketSummary}</p>}
        </div>
      </div>
      {hasMetrics && (
        <dl className="mt-3 grid gap-2 sm:grid-cols-3">
          <div>
            <dt className="opacity-70">Liquidez em pools</dt>
            <dd className="mt-0.5 font-semibold">{order.quoteReserveUsd !== undefined ? formatCompactUsd(order.quoteReserveUsd) : "não informada"}</dd>
          </div>
          <div>
            <dt className="opacity-70">Volume 24h</dt>
            <dd className="mt-0.5 font-semibold">{order.quoteVolume24hUsd !== undefined ? formatCompactUsd(order.quoteVolume24hUsd) : "não informado"}</dd>
          </div>
          <div>
            <dt className="opacity-70">Variação 24h</dt>
            <dd className="mt-0.5 font-semibold">{order.quotePriceChange24hPct !== undefined ? formatSignedPct(order.quotePriceChange24hPct) : "não informada"}</dd>
          </div>
        </dl>
      )}
      {freshnessAt !== undefined && (
        <p className="mt-2 opacity-80">
          {freshnessLabel}: {formatDateTime(freshnessAt)}.
        </p>
      )}
    </div>
  );
}

function QuoteAttribution({ order }: { order: PublicOrder }) {
  return (
    <div className="space-y-3 rounded-2xl bg-white/70 p-3 text-xs leading-relaxed text-emerald-950">
      <CoinGeckoAttribution source={order.quoteSource} />
      <QuoteMarketCheck order={order} />
      <details className="rounded-2xl border border-emerald-900/10 bg-white/60 px-3 py-2">
        <summary className="cursor-pointer font-medium select-none">Auditoria da cotação</summary>
        <div className="mt-2 space-y-1">
          {order.quoteBrlPerToken !== undefined && (
            <p>
              Cotação registrada: 1 {order.paymentToken} ≈ {formatBrlUnit(order.quoteBrlPerToken)}.
            </p>
          )}
          {order.quoteAt !== undefined && <p>Data da cotação: {formatDateTime(order.quoteAt)}.</p>}
          <p>Fonte registrada no pedido: {order.quoteSource ?? "CoinGecko API"}.</p>
          {order.quoteEndpoint && (
            <p className="break-all">
              Endpoint da cotação: <code>{endpointForDisplay(order.quoteEndpoint)}</code>
            </p>
          )}
        </div>
      </details>
    </div>
  );
}

function OrderSummary({ order }: { order: PublicOrder }) {
  const remainingCents = Math.max(0, order.totalCents - order.chargeCents);
  return (
    <section className="rounded-3xl border bg-card p-5 shadow-sm" aria-labelledby="resumo-pedido">
      <div className="flex items-start gap-3">
        <span className="bg-secondary text-muted-foreground grid size-10 shrink-0 place-items-center rounded-2xl" aria-hidden="true">
          <ReceiptText className="size-5" />
        </span>
        <div>
          <h2 id="resumo-pedido" className="font-display text-2xl tracking-tight">
            Resumo do pedido
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Código público <code className="rounded bg-secondary px-1.5 py-0.5 text-xs">{order.code}</code>
          </p>
        </div>
      </div>

      <dl className="mt-5 space-y-3 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Item</dt>
          <dd className="text-right font-medium">{order.title}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">Quantidade</dt>
          <dd className="text-right font-medium">{order.quantity}</dd>
        </div>
        {order.item?.priceCents !== undefined && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Preço unitário</dt>
            <dd className="text-right font-medium">
              {formatBrl(order.item.priceCents)}
              {order.item.unit ? ` / ${order.item.unit}` : ""}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-4 border-t pt-3">
          <dt className="text-muted-foreground">Total do pedido</dt>
          <dd className="text-right font-semibold">{formatBrl(order.totalCents)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">{order.chargeType === "sinal" ? "Sinal" : "Cobrança agora"}</dt>
          <dd className="text-right font-semibold">{formatBrl(order.chargeCents)}</dd>
        </div>
        {order.chargeType === "sinal" && remainingCents > 0 && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Restante combinado com a loja</dt>
            <dd className="text-right font-medium">{formatBrl(remainingCents)}</dd>
          </div>
        )}
      </dl>
      {order.description && <p className="text-muted-foreground mt-4 rounded-2xl bg-secondary/60 p-3 text-sm leading-relaxed">{order.description}</p>}
    </section>
  );
}

function TerminalState({ status, order, storeHref }: { status: "expirado" | "cancelado" | "erro"; order: PublicOrder; storeHref: string | null }) {
  const content: Record<"expirado" | "cancelado" | "erro", { title: string; text: string }> = {
    expirado: {
      title: "Este checkout expirou",
      text: "Não envie um pagamento novo para este pedido. Se você já tinha enviado antes do prazo, aguarde a conciliação ou fale com a loja.",
    },
    cancelado: {
      title: "Este checkout foi cancelado",
      text: "O pedido não está mais aberto para pagamento. Peça um novo checkout à loja se ainda quiser comprar.",
    },
    erro: {
      title: "Não foi possível concluir este checkout",
      text: "Houve um problema na preparação ou na verificação do pagamento. Não reenvie valores sem confirmar com a loja.",
    },
  };
  const state = content[status];
  const Icon = status === "erro" ? AlertTriangle : XCircle;
  return (
    <section className="rounded-3xl border bg-card p-5 shadow-sm" role="alert">
      <div className="flex items-start gap-3">
        <span className={cn("grid size-11 shrink-0 place-items-center rounded-2xl", status === "erro" ? "bg-red-50 text-red-800" : "bg-stone-100 text-stone-700")} aria-hidden="true">
          <Icon className="size-6" />
        </span>
        <div>
          <h2 className="font-display text-2xl tracking-tight">{state.title}</h2>
          <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{state.text}</p>
          {order.status === "erro" && order.paymentError && <p className="mt-3 rounded-2xl bg-red-50 p-3 text-sm break-words text-red-950">{order.paymentError}</p>}
          {storeHref && (
            <Button asChild className="mt-4 rounded-2xl bg-ember text-white hover:bg-ember/90">
              <Link href={storeHref}>Voltar para a vitrine</Link>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

function PaidReceipt({
  order,
  copied,
  copyError,
  onCopy,
}: {
  order: PublicOrder;
  copied: CopyField | null;
  copyError: { field: CopyField; message: string } | null;
  onCopy: (value: string, field: CopyField) => void;
}) {
  return (
    <section className="rounded-3xl border border-emerald-200 bg-emerald-50 p-5 shadow-sm" aria-labelledby="pago-titulo">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-emerald-600 text-white" aria-hidden="true">
          <CheckCircle2 className="size-6" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="pago-titulo" className="font-display text-2xl tracking-tight text-emerald-950">
            Pagamento confirmado
          </h2>
          <p className="mt-1 text-sm text-emerald-900">
            {order.paidAt ? `Confirmado em ${formatDateTime(order.paidAt)}.` : "Pagamento confirmado na rede Solana."} Guarde este comprovante onchain; ele não substitui nota fiscal.
          </p>
        </div>
      </div>

      <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2">
        <div className="rounded-2xl bg-white/70 p-3">
          <dt className="text-emerald-900/70">Valor pago</dt>
          <dd className="mt-1 font-semibold text-emerald-950">
            {order.amountToken ? `${order.amountToken} ${order.paymentToken}` : formatBrl(order.chargeCents)}
          </dd>
          <dd className="mt-0.5 text-xs text-emerald-900/70">{formatBrl(order.chargeCents)} em reais no momento da cotação</dd>
        </div>
        <div className="rounded-2xl bg-white/70 p-3">
          <dt className="text-emerald-900/70">Hash da transação</dt>
          <dd className="mt-1 font-mono text-sm font-medium break-words text-emerald-950" title={order.signature}>
            {order.signature ? truncateMiddle(order.signature, 12, 10) : "Ainda não disponível"}
          </dd>
        </div>
      </dl>

      {order.signature && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" className="h-11 rounded-2xl bg-white" onClick={() => order.signature && onCopy(order.signature, "hash")}>
            {copied === "hash" ? <Check /> : <Copy />} {copied === "hash" ? "Hash copiado" : "Copiar hash"}
          </Button>
          <Button asChild variant="outline" className="h-11 rounded-2xl bg-white">
            <a href={explorerTxUrl(order.signature, order.paymentCluster)} target="_blank" rel="noreferrer">
              <ExternalLink /> Ver no Solana Explorer
            </a>
          </Button>
        </div>
      )}
      {copyError?.field === "hash" && (
        <p className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950" role="alert">
          {copyError.message}
        </p>
      )}

      <div className="mt-4">
        <QuoteAttribution order={order} />
      </div>
    </section>
  );
}

export default function CheckoutClient({ initialOrder }: { initialOrder: PublicOrder }) {
  const [order, setOrder] = useState(initialOrder);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [lastCheckAt, setLastCheckAt] = useState<number | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [orderContext, setOrderContext] = useState<CloseOrderContext | null>(null);
  const verifyInFlight = useRef(false);
  const { copied, copyError, copy } = useCopyFeedback();

  const verifyNow = useCallback(async (manual = false) => {
    if (verifyInFlight.current) return;
    verifyInFlight.current = true;
    setChecking(true);

    let nextOrder: PublicOrder | null = null;
    try {
      const response = await fetch("/api/close/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: order.code }),
      });
      const body = await readJson(response);
      if (response.ok && isPublicOrder(body)) nextOrder = body;
    } catch {
      // O GET abaixo é o caminho de contingência.
    }

    if (!nextOrder) {
      try {
        const response = await fetch(`/api/close/order?code=${encodeURIComponent(order.code)}`, { cache: "no-store" });
        const body = await readJson(response);
        if (response.ok && isPublicOrder(body)) nextOrder = body;
      } catch {
        // Mantém o estado atual; a próxima rodada tenta de novo.
      }
    }

    if (nextOrder) {
      setOrder(nextOrder);
      setCheckError(manual && isActiveStatus(nextOrder.status) ? "Ainda não encontrei o pagamento na rede. Se você acabou de enviar, aguarde alguns segundos." : null);
    } else {
      setCheckError("Ainda não consegui confirmar agora. A página continua tentando automaticamente.");
    }
    setLastCheckAt(Date.now());
    verifyInFlight.current = false;
    setChecking(false);
  }, [order.code]);

  const activelyWaiting = isActiveStatus(order.status);

  useEffect(() => {
    if (!activelyWaiting) return;
    const first = window.setTimeout(() => void verifyNow(), 1200);
    const interval = window.setInterval(() => void verifyNow(), 7000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [activelyWaiting, verifyNow]);

  useEffect(() => {
    if (!activelyWaiting) return;
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [activelyWaiting]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const context = readOrderContext(order.code);
      if (context?.slug && context.sessionToken) rememberBuyerSession(context.slug, context.sessionToken);
      setOrderContext(context);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [order.code]);

  const timeLeftMs = now === null ? null : Math.max(0, order.expiresAt - now);
  const locallyExpired = activelyWaiting && timeLeftMs !== null && timeLeftMs <= 0;
  const displayStatus: OrderStatus = locallyExpired ? "expirado" : order.status;
  const paymentUrl = solanaPaymentUrl(order);
  const readyToPay = displayStatus === "pendente" && Boolean(paymentUrl && order.amountToken);
  const preparing = displayStatus === "cotando" || (displayStatus === "pendente" && !readyToPay);
  const countdownText = timeLeftMs === null ? "calculando…" : formatCountdown(timeLeftMs);
  const storeSlug = orderContext?.slug ?? order.storeSlug;
  const storeHref = storeSlug ? `/loja/${encodeURIComponent(storeSlug)}` : null;

  return (
    <main className="bg-background text-foreground min-h-dvh">
      <div className="mx-auto max-w-3xl space-y-5 px-4 py-6 sm:px-6 lg:py-8">
        <header className="rounded-3xl border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-ember text-xs font-semibold tracking-widest uppercase">Checkout da loja</p>
              <h1 className="font-display mt-1 text-3xl leading-tight tracking-tight">{order.businessName}</h1>
              <p className="text-muted-foreground mt-1 text-sm">
                {order.title} · criado em {formatDateTime(order.createdAt)}
              </p>
              {storeHref && (
                <Link href={storeHref} className="text-ember mt-2 inline-flex min-h-8 items-center text-sm font-medium underline underline-offset-4">
                  Voltar para a vitrine
                </Link>
              )}
            </div>
            <StatusChip status={displayStatus} />
          </div>
        </header>

        {order.paymentCluster === "devnet" && (
          <p className="rounded-3xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950" role="alert">
            Este checkout está na Solana devnet, ambiente de teste. Não envie ativos reais; a confirmação usa apenas a rede de teste.
          </p>
        )}

        {displayStatus === "pago" ? (
          <PaidReceipt order={order} copied={copied} copyError={copyError} onCopy={(value, field) => void copy(value, field)} />
        ) : displayStatus === "expirado" || displayStatus === "cancelado" || displayStatus === "erro" ? (
          <TerminalState status={displayStatus} order={order} storeHref={storeHref} />
        ) : preparing ? (
          <section className="rounded-3xl border bg-card p-5 shadow-sm" aria-labelledby="preparando-titulo">
            <div className="flex items-start gap-3">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-amber-50 text-amber-800" aria-hidden="true">
                <Loader2 className="size-6 animate-spin" />
              </span>
              <div>
                <h2 id="preparando-titulo" className="font-display text-2xl tracking-tight">
                  {displayStatus === "cotando" ? "Preparando a cotação" : "Finalizando o pagamento"}
                </h2>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  Estamos convertendo {formatBrl(order.chargeCents)} para {order.paymentToken} e montando a referência única deste pedido. Isso costuma levar poucos segundos.
                </p>
              </div>
            </div>
            <div className="mt-5 space-y-2" aria-hidden="true">
              <div className="bg-muted h-3 w-2/3 animate-pulse rounded-full" />
              <div className="bg-muted h-3 w-1/2 animate-pulse rounded-full" />
            </div>
            <div className="mt-5">
              <VerifyControls checking={checking} error={checkError} lastCheckAt={lastCheckAt} onVerify={() => void verifyNow(true)} />
            </div>
          </section>
        ) : (
          <section className="rounded-3xl border bg-card p-5 shadow-sm" aria-labelledby="pagamento-titulo">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 id="pagamento-titulo" className="font-display text-2xl tracking-tight">
                  Pague com {order.paymentToken}
                </h2>
                <p className="text-muted-foreground mt-1 text-sm">Escaneie o QR ou abra o link na carteira do seu celular.</p>
              </div>
              <div className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" role="timer" aria-label={`Tempo restante ${countdownText}`}>
                <span className="block text-[11px] font-medium tracking-wide uppercase">Expira em</span>
                <span className="font-semibold tabular-nums">{countdownText}</span>
              </div>
            </div>

            <div className="mt-5 grid gap-5 sm:grid-cols-[220px_minmax(0,1fr)]">
              <div className="mx-auto w-full max-w-56 sm:max-w-none">
                <PaymentQr value={paymentUrl!} label={`QR de pagamento Solana do pedido ${order.code}`} />
              </div>

              <div className="min-w-0 space-y-4">
                <div>
                  <p className="text-muted-foreground text-sm">Valor em cripto</p>
                  <p className="font-display mt-1 text-4xl tracking-tight break-words">
                    {order.amountToken} <span className="text-2xl">{order.paymentToken}</span>
                  </p>
                  <p className="text-muted-foreground mt-1 text-sm">
                    Referente a {formatBrl(order.chargeCents)} ({order.chargeType === "sinal" ? "sinal" : "total do pedido"})
                  </p>
                  {order.quoteBrlPerToken !== undefined && (
                    <p className="text-muted-foreground mt-1 text-xs">
                      1 {order.paymentToken} ≈ {formatBrlUnit(order.quoteBrlPerToken)}
                      {order.quoteAt ? ` · cotação de ${formatDateTime(order.quoteAt)}` : ""}
                    </p>
                  )}
                  {order.quoteStale && <p className="mt-1 text-xs text-amber-800">A fonte de mercado oscilou e usamos a cotação recente registrada; o valor deste checkout segue fixo e é conferido onchain.</p>}
                </div>

                <div className="rounded-2xl border bg-secondary/50 p-3">
                  <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Recebedor</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <code className="min-w-0 truncate font-mono text-sm" title={order.recipientWallet}>
                      {truncateMiddle(order.recipientWallet, 7, 7)}
                    </code>
                    <Button type="button" variant="outline" className="h-11 rounded-full bg-white" onClick={() => void copy(order.recipientWallet, "address")}>
                      {copied === "address" ? <Check /> : <Copy />} {copied === "address" ? "Copiado" : "Copiar"}
                    </Button>
                  </div>
                </div>

                <div className="grid gap-2">
                  <Button asChild className="h-12 rounded-2xl bg-ember text-base text-white hover:bg-ember/90">
                    <a href={paymentUrl!}>
                      <Wallet /> Abrir na carteira Solana
                    </a>
                  </Button>
                  <Button type="button" variant="outline" className="h-11 rounded-2xl bg-white" onClick={() => void copy(paymentUrl!, "url")}>
                    {copied === "url" ? <Check /> : <Copy />} {copied === "url" ? "Link copiado" : "Copiar link de pagamento"}
                  </Button>
                  {(copyError?.field === "url" || copyError?.field === "address") && (
                    <p className="rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950" role="alert">
                      {copyError.message}
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-dashed p-3 text-xs leading-relaxed text-muted-foreground">
                  <p className="flex gap-2">
                    <ShieldCheck className="size-4 shrink-0 text-basil" aria-hidden="true" />
                    O pagamento só é confirmado depois da validação onchain do destinatário, do valor e da referência deste pedido.
                  </p>
                  <p className="mt-2">O valor em cripto fica fixo até este checkout expirar, mesmo se o mercado oscilar.</p>
                </div>

                <QuoteAttribution order={order} />

                {order.paymentError && (
                  <p className="rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-950" role="alert">
                    A última transação encontrada ainda não confirmou este pedido: {order.paymentError}. Confira valor e destinatário antes de tentar de novo.
                  </p>
                )}

                <VerifyControls checking={checking} error={checkError} lastCheckAt={lastCheckAt} onVerify={() => void verifyNow(true)} />
              </div>
            </div>
          </section>
        )}

        <OrderSummary order={order} />

        {orderContext?.slug && (
          <BuyerChat
            key={`${orderContext.slug}:${orderContext.sessionToken ?? "nova"}`}
            slug={orderContext.slug}
            itemId={order.item?.id}
            sessionToken={orderContext.sessionToken}
            orderCode={order.code}
            title="Dúvidas sobre este pedido?"
            description="O assistente responde só com fatos do catálogo atual: preço, unidade, estoque e disponibilidade. Ele não confirma pagamento, não altera pedido nem reserva item."
          />
        )}

        <p className="text-muted-foreground pb-4 text-center text-xs leading-relaxed">
          Checkout público com dados mínimos. O código do pedido não expõe identificadores internos da loja.
        </p>
      </div>
    </main>
  );
}
