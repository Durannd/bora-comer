"use client";

import { ChevronDown, Loader2, MessageCircle, SendHorizontal, ShoppingBag, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { BuyerCheckoutSuggestion, BuyerConversation, BuyerMessage, BuyerMessageResult, CheckoutCreateInput, CheckoutCreateResult } from "@/lib/close-types";
import { cn } from "@/lib/utils";

export type CloseOrderContext = {
  slug?: string;
  sessionToken?: string;
};

export function closeBuyerSessionKey(slug: string): string {
  return `ravi-close:v1:buyer-session:${slug}`;
}

export function closeOrderContextKey(code: string): string {
  return `ravi-close:v1:order-context:${code}`;
}

function storageGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Navegador em modo restrito: a conversa continua nesta aba, só não fica retomável.
  }
}

export function readBuyerSessionToken(slug: string): string | null {
  const token = storageGet(closeBuyerSessionKey(slug))?.trim();
  return token || null;
}

export function rememberBuyerSession(slug: string, sessionToken: string) {
  const token = sessionToken.trim();
  if (token) storageSet(closeBuyerSessionKey(slug), token);
}

export function readOrderContext(code: string): CloseOrderContext | null {
  const raw = storageGet(closeOrderContextKey(code));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CloseOrderContext>;
    const context: CloseOrderContext = {
      slug: typeof parsed.slug === "string" && parsed.slug.trim() ? parsed.slug : undefined,
      sessionToken: typeof parsed.sessionToken === "string" && parsed.sessionToken.trim() ? parsed.sessionToken : undefined,
    };
    return context.slug || context.sessionToken ? context : null;
  } catch {
    return null;
  }
}

export function rememberOrderContext(code: string, context: CloseOrderContext) {
  const previous = readOrderContext(code) ?? {};
  const next: CloseOrderContext = {
    slug: context.slug ?? previous.slug,
    sessionToken: context.sessionToken ?? previous.sessionToken,
  };
  if (!next.slug && !next.sessionToken) return;
  storageSet(closeOrderContextKey(code), JSON.stringify(next));
}

function isConversation(value: unknown): value is BuyerConversation {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<BuyerConversation>;
  return typeof candidate.sessionToken === "string" && Array.isArray(candidate.messages);
}

function isMessageResult(value: unknown): value is BuyerMessageResult {
  return Boolean(value && typeof value === "object" && typeof (value as { ok?: unknown }).ok === "boolean");
}

function errorFromBody(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const message = (value as { error?: unknown }).error;
  return typeof message === "string" && message.trim() ? message : null;
}

function isCheckoutResult(value: unknown): value is CheckoutCreateResult {
  return Boolean(value && typeof value === "object" && typeof (value as { ok?: unknown }).ok === "boolean");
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

function groupInteger(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function formatBrl(cents: number): string {
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? "-" : "";
  const absolute = Math.abs(rounded);
  return `${sign}R$ ${groupInteger(String(Math.floor(absolute / 100)))},${String(absolute % 100).padStart(2, "0")}`;
}

function checkoutAmounts(checkout: BuyerCheckoutSuggestion): { totalCents?: number; chargeCents?: number } {
  if (!checkout.priceCents) return {};
  const totalCents = checkout.priceCents * checkout.quantity;
  const depositCents = checkout.depositCents && checkout.depositCents > 0 && checkout.depositCents < checkout.priceCents ? checkout.depositCents * checkout.quantity : undefined;
  return { totalCents, chargeCents: checkout.chargeType === "sinal" && depositCents ? depositCents : totalCents };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

type BuyerChatProps = {
  slug: string;
  itemId?: string;
  sessionToken?: string;
  orderCode?: string;
  title?: string;
  description?: string;
  summary?: string;
  defaultOpen?: boolean;
  /** false: painel sempre aberto, sem o sanfona do <details> — usado na página dedicada do agente. */
  collapsible?: boolean;
  /** Sugestões curtas de primeiro contato; enviar uma continua exigindo confirmação antes de qualquer pedido. */
  quickPrompts?: string[];
  /** Prévia do dono: mantém o visual do bloco sem criar conversa nem pedido. */
  preview?: boolean;
  className?: string;
};

/**
 * Assistente público do comprador. É deliberadamente limitado ao catálogo atual:
 * preço, unidade, disponibilidade, estoque e características informadas pela loja.
 */
export function BuyerChat({
  slug,
  itemId,
  sessionToken,
  orderCode,
  title = "Perguntar antes de comprar",
  description = "Responde com o catálogo atual. O pedido só é criado depois da sua confirmação.",
  summary = "Pergunte sobre o catálogo ou diga item e quantidade para montar o pedido.",
  defaultOpen = false,
  collapsible = true,
  quickPrompts,
  preview = false,
  className,
}: BuyerChatProps) {
  const router = useRouter();
  const inputId = useId();
  const tokenStorageKey = closeBuyerSessionKey(slug);
  const [token, setToken] = useState<string | null>(sessionToken ?? null);
  const [messages, setMessages] = useState<BuyerMessage[]>([]);
  const [historyOutcome, setHistoryOutcome] = useState<{ token: string; status: "done" | "error" } | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [checkoutBusyKey, setCheckoutBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);
  const messagesRef = useRef<BuyerMessage[]>([]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    if (sessionToken) {
      rememberBuyerSession(slug, sessionToken);
      return;
    }
    const timeout = window.setTimeout(() => {
      const stored = storageGet(tokenStorageKey)?.trim();
      if (stored) setToken((current) => current ?? stored);
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [sessionToken, slug, tokenStorageKey]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetch(`/api/close/conversation?session=${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = await readJson(response);
        if (!alive) return;
        if (!response.ok) {
          setHistoryOutcome({ token, status: "error" });
          setError("Não foi possível retomar a conversa anterior. Você ainda pode perguntar de novo.");
          return;
        }
        if (!isConversation(body)) {
          setHistoryOutcome({ token, status: "done" });
          return;
        }
        // Se a pessoa já enviou algo antes da retomada terminar, a resposta mais nova vence.
        if (body.sessionToken === token && messagesRef.current.length === 0) setMessages(body.messages);
        setHistoryOutcome({ token, status: "done" });
      })
      .catch(() => {
        if (!alive) return;
        setHistoryOutcome({ token, status: "error" });
        setError("Não foi possível retomar a conversa anterior. Você ainda pode perguntar de novo.");
      });
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, sending]);

  const loadingHistory = Boolean(token && messages.length === 0 && historyOutcome?.token !== token);

  async function sendContent(rawContent: string) {
    const content = rawContent.trim();
    if (!content || sending || preview) return;

    setSending(true);
    setError(null);
    setText("");
    setMessages((current) => [...current, { role: "user", content, status: "ok", createdAt: Date.now() }]);

    try {
      const response = await fetch("/api/close/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slug, sessionToken: token ?? undefined, itemId, orderCode, text: content }),
      });
      const body = await readJson(response);
      if (!response.ok) throw new Error("O assistente não respondeu agora. Tente de novo em instantes.");
      if (!isMessageResult(body) || !body.ok) {
        throw new Error(errorFromBody(body) ?? "O assistente não respondeu agora.");
      }

      const nextToken = body.conversation.sessionToken.trim();
      if (nextToken) {
        rememberBuyerSession(slug, nextToken);
        if (orderCode) rememberOrderContext(orderCode, { slug, sessionToken: nextToken });
        setToken(nextToken);
      }
      setMessages(body.conversation.messages);
    } catch {
      setText(content);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: "Não consegui responder neste momento. Tente enviar de novo em instantes.",
          status: "erro",
          createdAt: Date.now(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendContent(text);
  }

  async function confirmCheckout(checkout: BuyerCheckoutSuggestion, key: string) {
    if (checkoutBusyKey) return;
    setCheckoutBusyKey(key);
    setError(null);
    try {
      const sessionBefore = token ?? readBuyerSessionToken(slug);
      const payload: CheckoutCreateInput = {
        slug,
        itemId: checkout.itemId,
        quantity: checkout.quantity,
        chargeType: checkout.chargeType,
        sessionToken: sessionBefore ?? undefined,
        sourceChannel: "conversa",
        ...attributionFromCurrentUrl(),
      };
      const response = await fetch("/api/close/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await readJson(response);
      if (!response.ok) throw new Error(errorFromBody(body) ?? "Não foi possível preparar o pagamento agora. Tente de novo em instantes.");
      if (!isCheckoutResult(body) || !body.ok || !body.order?.code) throw new Error(errorFromBody(body) ?? "Não foi possível preparar o pagamento agora.");
      const tokenToKeep = body.sessionToken ?? sessionBefore;
      if (tokenToKeep) rememberBuyerSession(slug, tokenToKeep);
      rememberOrderContext(body.order.code, { slug, sessionToken: tokenToKeep ?? undefined });
      router.push(`/checkout/${encodeURIComponent(body.order.code)}`);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : "Não foi possível preparar o pagamento agora.");
      setCheckoutBusyKey(null);
    }
  }

  const heading = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-ember-soft text-ember" aria-hidden="true">
        <MessageCircle className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        <span className="text-muted-foreground mt-0.5 block text-xs leading-relaxed">{summary}</span>
      </span>
    </>
  );

  const body = (
      <div className="border-t px-4 py-4">
        <p className="rounded-2xl bg-secondary/70 px-3 py-2 text-xs leading-relaxed text-muted-foreground">{description}</p>
        <noscript>
          <p className="mt-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            O catálogo da página fica visível sem JavaScript; para conversar com o assistente é preciso ativá-lo.
          </p>
        </noscript>

        <div ref={logRef} role="log" aria-live="polite" aria-busy={sending} aria-label="Conversa com o assistente da loja" className="scrollbar-thin mt-3 max-h-72 space-y-3 overflow-y-auto sm:max-h-96 pr-1">
          {loadingHistory && (
            <div className="text-muted-foreground flex items-center gap-2 rounded-2xl border border-dashed p-3 text-sm">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Retomando conversa anterior…
            </div>
          )}
          {!loadingHistory && messages.length === 0 && !sending && (
            <div className="rounded-2xl border border-dashed p-3 text-sm text-muted-foreground">
              Ainda não há mensagens por aqui. Exemplo: “Este item está disponível hoje?” ou “Quero 2 batatas”.
            </div>
          )}
          <ol className="space-y-3">
            {messages.map((message, index) => {
              const mine = message.role === "user";
              return (
                <li key={`${message.createdAt}-${index}`} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[86%] rounded-2xl px-3 py-2 text-sm leading-relaxed shadow-sm",
                      mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-secondary text-secondary-foreground",
                      message.status === "erro" && "border border-red-200 bg-red-50 text-red-950",
                    )}
                  >
                    <span className="sr-only">{mine ? "Você: " : "Assistente: "}</span>
                    <p className="whitespace-pre-wrap">{message.content}</p>
                    {message.checkout && !mine && (
                      <div className="bg-card text-card-foreground mt-3 rounded-xl border p-3 shadow-none">
                        <div className="flex items-start gap-2">
                          <span className="bg-ember-soft text-ember grid size-8 shrink-0 place-items-center rounded-lg" aria-hidden="true">
                            <ShoppingBag className="size-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">Pedido sugerido</p>
                            <p className="text-muted-foreground mt-0.5 text-xs leading-relaxed">
                              {message.checkout.quantity} × {message.checkout.itemName}
                              {message.checkout.unit ? ` (${message.checkout.unit})` : ""}
                            </p>
                            {(() => {
                              const amounts = checkoutAmounts(message.checkout!);
                              return amounts.totalCents !== undefined && amounts.chargeCents !== undefined ? (
                                <p className="text-muted-foreground mt-1 text-xs">
                                  {message.checkout!.chargeType === "sinal" ? `Sinal ${formatBrl(amounts.chargeCents)} · total ${formatBrl(amounts.totalCents)}` : `Total ${formatBrl(amounts.totalCents)}`}
                                </p>
                              ) : null;
                            })()}
                          </div>
                        </div>
                        <Button
                          type="button"
                          className="mt-3 h-10 w-full rounded-xl bg-ember text-sm text-white hover:bg-ember/90"
                          disabled={checkoutBusyKey !== null}
                          onClick={() => void confirmCheckout(message.checkout!, `${message.createdAt}-${index}`)}
                        >
                          {checkoutBusyKey === `${message.createdAt}-${index}` ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Wallet />}
                          {checkoutBusyKey === `${message.createdAt}-${index}` ? "Preparando pagamento…" : "Confirmar e pagar"}
                        </Button>
                        <p className="text-muted-foreground mt-2 text-[11px] leading-relaxed">O pedido só é criado depois deste clique e confirma o estoque antes de cobrar.</p>
                      </div>
                    )}
                    {message.status === "gerando" && <span className="mt-1 block text-xs opacity-75">respondendo…</span>}
                  </div>
                </li>
              );
            })}
          </ol>
          {sending && (
            <div className="text-muted-foreground flex items-center gap-2 text-sm" aria-live="polite">
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Consultando o catálogo atual…
            </div>
          )}
        </div>

        {error && (
          <p className="mt-3 rounded-2xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-950" role="alert">
            {error}
          </p>
        )}

        {preview && (
          <p className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
            Prévia: a conversa aparece como na vitrine, mas não cria pedido nem mensagem.
          </p>
        )}
        {quickPrompts && quickPrompts.length > 0 && messages.length === 0 && !loadingHistory && (
          <div className="mt-3 flex flex-wrap gap-2">
            {quickPrompts.map((prompt) => (
              <Button
                key={prompt}
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-full bg-white px-3 text-xs"
                disabled={sending || preview}
                onClick={() => void sendContent(prompt)}
              >
                {prompt}
              </Button>
            ))}
          </div>
        )}
        <form onSubmit={submit} className="mt-3 flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor={inputId} className="sr-only">
              Escreva sua pergunta sobre o catálogo
            </label>
            <Textarea
              id={inputId}
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.shiftKey) return;
                event.preventDefault();
                if (!sending && text.trim()) event.currentTarget.form?.requestSubmit();
              }}
              placeholder="Escreva sua pergunta…"
              maxLength={500}
              rows={2}
              disabled={sending || preview}
              className="max-h-32 min-h-11 resize-none rounded-2xl bg-white"
            />
          </div>
          <Button type="submit" size="icon" className="size-11 rounded-2xl bg-ember text-white hover:bg-ember/90" disabled={sending || preview || !text.trim()} aria-label="Enviar pergunta">
            {sending ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <SendHorizontal />}
          </Button>
        </form>
      </div>
  );

  if (!collapsible) {
    return (
      <section className={cn("overflow-hidden rounded-3xl border bg-card shadow-sm", className)} aria-label={title}>
        <div className="flex items-center gap-3 p-4">{heading}</div>
        {body}
      </section>
    );
  }

  return (
    <details open={defaultOpen} className={cn("group overflow-hidden rounded-3xl border bg-card shadow-sm open:shadow-md", className)}>
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 select-none focus-visible:ring-2 focus-visible:ring-ember/50 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        {heading}
        <ChevronDown className="text-muted-foreground size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>

      {body}
    </details>
  );
}
