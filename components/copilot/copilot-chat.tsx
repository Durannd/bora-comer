"use client";

import { useMutation, useQuery } from "convex/react";
import { ArrowUp, Loader2, MessageCircle, MessageSquarePlus, NotebookPen, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Message, MessageAvatar, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { nomeLimpo, ofertaNoSite } from "@/convex/lib/messaging/negocio";
import { selectBusiness, useFeature, useMyBusinesses } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { cn } from "@/lib/utils";
import { StoryInChat } from "@/components/studio/story-avulso";
import { ConfirmCard } from "./confirm-card";
import { setCopilotPrefill, takeCopilotPrefill } from "./prefill";
import { RevealView, useReveal } from "./message-text";
import { VoiceButton } from "@/components/voice/voice-button";
import { ToolChips } from "./tool-chips";

const MAX = 1500;

export const SUGGESTIONS = [
  "Como estão minhas avaliações esta semana?",
  "O que meus concorrentes fazem melhor?",
  "Que post eu deveria fazer hoje?",
  "Quais ações faltam no plano?",
];

/** Sem Oportunidades e plano na tela, as sugestões são pedidos que o Ravi resolve na hora. */
const SIMPLE_SUGGESTIONS = ["Faça um post para hoje", "Mude o horário da loja", "Me ajude a responder minhas avaliações"];

export function CopilotChat({ businessId }: { businessId: Id<"businesses"> }) {
  const threads = useQuery(api.copilot.threads, { businessId });
  // Conversa única com o WhatsApp: sem escolha explícita, abre a conversa ativa (a mesma do Zap).
  const active = useQuery(api.copilot.activeThread, { businessId });
  const [picked, setPicked] = useState<Id<"chatThreads"> | null>(null);
  // "Nova conversa": a próxima pergunta abre outra (que passa a ser a ativa também no WhatsApp).
  const [fresh, setFresh] = useState(false);
  const threadId = picked ?? (fresh ? null : (active ?? null));
  const select = (id: Id<"chatThreads"> | null) => {
    setPicked(id);
    setFresh(id === null);
  };
  const messages = useQuery(api.copilot.messages, threadId ? { threadId } : "skip");
  const send = useMutation(api.copilot.send);
  const say = useRaviVoice();
  const advanced = useFeature("ajustes_avancados");
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  // Texto veio do microfone (e não foi reescrito): a anotação no diário fica como "voz".
  const [fromVoice, setFromVoice] = useState(false);
  const [listening, setListening] = useState(false);
  const [saving, setSaving] = useState(false);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const diary = useQuery(api.diary.today, { businessId });
  const addDiary = useMutation(api.diary.add);

  const onTranscript = useCallback((value: string) => {
    setText(value.slice(0, MAX));
    setFromVoice(true);
  }, []);

  const saveDiary = async () => {
    const clean = text.trim();
    if (!clean || saving) return;
    setSaving(true);
    limpar();
    try {
      await addDiary({ businessId, text: clean, kind: fromVoice ? "voz" : "texto" });
      setText("");
      setFromVoice(false);
      toast.success(
        say(
          "Anotado no diário de hoje. A Nina e a Maya usam isso nos próximos posts e no plano.",
          "Anotado. O Ravi usa isso nos próximos posts.",
        ),
      );
    } catch (error) {
      falhou(error, "Não consegui anotar agora. Tente de novo.");
    } finally {
      setSaving(false);
    }
  };

  const generating = messages?.some((m) => m.status === "gerando") ?? false;
  const busy = sending || generating;

  // Cuida de mais de um negócio: o assunto é o aberto na tela. Falou de outro, oferece trocar antes de mandar.
  const mine = useMyBusinesses();
  const names = (mine ?? []).map((m) => ({ id: m.business._id as string, nome: m.business.name, ramo: m.business.niche }));
  const here = names.length > 1 ? names.find((n) => n.id === businessId)?.nome : undefined;
  const [offer, setOffer] = useState<Offer | null>(null);
  const goTo = (id: string, value: string) => {
    setCopilotPrefill(value);
    selectBusiness(id as Id<"businesses">);
  };

  const submit = async (value: string, checked = false) => {
    const clean = value.trim();
    if (!clean || busy) return;
    const other = checked ? null : ofertaNoSite(clean, businessId, names);
    if (other) {
      setOffer({ text: clean, ...other });
      setText("");
      return;
    }
    setOffer((o) => (o?.partes ? { text: "", partes: null, outros: [], falta: o.partes.filter((p) => p.id !== businessId) } : null));
    setSending(true);
    limpar();
    setText("");
    setFromVoice(false);
    try {
      const res = await send({
        businessId,
        threadId: threadId ?? undefined,
        text: clean,
        ...(fresh && !threadId ? { newThread: true } : {}),
      });
      // A conversa pode ter "virado" (6 h parada ou 20 trocas): segue a que recebeu a pergunta.
      setPicked(res.threadId);
      setFresh(false);
      deuCerto();
    } catch (error) {
      setText(clean);
      falhou(error, "Não consegui enviar agora. Tente de novo.");
    } finally {
      setSending(false);
    }
  };

  // Pergunta vinda de outra tela (ex.: "Perguntar ao copiloto" no plano): envia sozinha, uma vez só.
  // A leitura consome o sessionStorage; o ref guarda a pergunta para o duplo efeito do StrictMode.
  const prefill = useRef<string | null>(null);
  useEffect(() => {
    if (prefill.current === null) prefill.current = takeCopilotPrefill();
    const q = prefill.current;
    if (!q) return;
    const timer = setTimeout(() => {
      prefill.current = "";
      void submit(q, true);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit(text);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit(text);
    }
  };

  return (
    // Ocupa a altura que o shell reserva (/copiloto): mensagens rolam por dentro, o campo fica no fim.
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3 lg:grid lg:grid-cols-[230px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-4">
      <ThreadList threads={threads} current={threadId} onSelect={select} />

      <section
        aria-label={say("Conversa com o Assistente", "Conversa com o Ravi")}
        className="bg-card flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border lg:h-full"
      >
        {threadId && messages === undefined ? (
          <ConversationSkeleton />
        ) : !threadId || !messages?.length ? (
          <EmptyState onPick={(q) => void submit(q)} disabled={busy} />
        ) : (
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="min-h-0 flex-1">
              <MessageScrollerViewport className="px-3 py-4 sm:px-5">
                <MessageScrollerContent className="gap-5">
                  {messages.map((m, i) => (
                    <MessageScrollerItem key={m._id} messageId={m._id} scrollAnchor={m.role === "user"}>
                      <ChatMessage message={m} business={here} onPick={i === messages.length - 1 && !busy ? (q) => void submit(q) : undefined} />
                    </MessageScrollerItem>
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton />
            </MessageScroller>
          </MessageScrollerProvider>
        )}

        {offer && here && (
          <SwitchOffer
            offer={offer}
            here={here}
            nameOf={(id) => nomeLimpo(names.find((n) => n.id === id)?.nome ?? "")}
            disabled={busy}
            onGo={goTo}
            onStay={() => void submit(offer.partes?.find((p) => p.id === businessId)?.texto ?? offer.text, true)}
            onClose={() => {
              if (offer.text) setText(offer.text);
              setOffer(null);
            }}
          />
        )}
        <form
          onSubmit={onSubmit}
          className="bg-card sticky bottom-0 shrink-0 border-t p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-3"
        >
          <AvisoDeErro falha={falha} assunto="conversar com o Ravi" guardado={text.trim() ? "O que você escreveu continua aqui embaixo." : undefined} className="mb-2" />
          <div className="focus-within:ring-ring/50 bg-background flex items-end gap-1 rounded-xl border p-1.5 focus-within:ring-3 sm:gap-2">
            <VoiceButton businessId={businessId} disabled={busy || saving} onTranscript={onTranscript} onBusyChange={setListening} />
            <Textarea
              value={text}
              onChange={(e) => {
                setText(e.target.value.slice(0, MAX));
                if (!e.target.value.trim()) setFromVoice(false);
              }}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={MAX}
              placeholder={listening ? "Transcrevendo…" : "Pergunte ou conte como está o dia…"}
              aria-label="Sua pergunta"
              className="max-h-36 min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={saving || !text.trim()}
              onClick={() => void saveDiary()}
              aria-label="Registrar no diário de hoje"
              title="Registrar no diário de hoje (o que tem, o que acabou, eventos, clima)"
              className="size-11 shrink-0"
            >
              {saving ? <Loader2 className="animate-spin" /> : <NotebookPen />}
            </Button>
            <Button
              type="submit"
              size="icon"
              disabled={busy || !text.trim()}
              aria-label="Enviar"
              className="bg-ember hover:bg-ember/90 size-11 shrink-0 text-white"
            >
              {busy ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
          </div>
          <div className="text-muted-foreground mt-1 flex justify-between px-1 text-[11px]">
            <span>
              {advanced
                ? "Ações que mudam algo pedem sua confirmação (ou rodam sozinhas, se você ligou a autonomia). A conversa é a mesma do WhatsApp."
                : "Antes de mudar alguma coisa, o Ravi pergunta para você."}
              {!!diary?.entries.length && (
                <>
                  {" "}
                  · Diário de hoje: {diary.entries.length} {diary.entries.length === 1 ? "anotação" : "anotações"}
                </>
              )}
            </span>
            {text.length > MAX - 300 && (
              <span>
                {text.length}/{MAX}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}

/** `falta`: o pedido do outro negócio, depois de mandar o deste. */
type Offer = { text: string; outros: string[]; partes: Array<{ id: string; texto: string }> | null; falta?: Array<{ id: string; texto: string }> };

/** Falou de outro negócio dela: um toque troca a tela e manda lá; nada é feito no negócio errado. */
function SwitchOffer({
  offer,
  here,
  nameOf,
  disabled,
  onGo,
  onStay,
  onClose,
}: {
  offer: Offer;
  here: string;
  nameOf: (id: string) => string;
  disabled: boolean;
  onGo: (id: string, text: string) => void;
  onStay: () => void;
  onClose: () => void;
}) {
  const others = offer.outros.map(nameOf).join(" e ");
  return (
    <div className="border-mustard/60 bg-mustard/10 shrink-0 border-t px-3 py-3 text-sm" role="status">
      <p>
        {offer.falta
          ? "Agora falta o pedido do outro negócio."
          : offer.partes
            ? "Vou fazer um de cada vez, para não misturar."
            : `Você falou de ${others}, mas aqui estamos em ${here}. Onde eu faço?`}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {(offer.falta ?? []).map((p) => (
          <Button key={p.id} className="h-auto min-h-11 whitespace-normal" disabled={disabled} onClick={() => onGo(p.id, p.texto)}>
            Ir para {nameOf(p.id)}
          </Button>
        ))}
        {!offer.partes &&
          offer.outros.map((id) => (
            <Button key={id} className="h-auto min-h-11 whitespace-normal" disabled={disabled} onClick={() => onGo(id, offer.text)}>
              Ir para {nameOf(id)}
            </Button>
          ))}
        {!offer.falta && (
          <Button variant="outline" className="h-auto min-h-11 whitespace-normal" disabled={disabled} onClick={onStay}>
            {offer.partes ? "Começar por" : "Continuar em"} {here}
          </Button>
        )}
        <Button variant="ghost" className="min-h-11" onClick={onClose}>
          {offer.falta ? "Agora não" : "Cancelar"}
        </Button>
      </div>
    </div>
  );
}

function ThreadList({
  threads,
  current,
  onSelect,
}: {
  threads: Doc<"chatThreads">[] | undefined;
  current: Id<"chatThreads"> | null;
  onSelect: (id: Id<"chatThreads"> | null) => void;
}) {
  return (
    <>
      {/* Celular: seletor compacto. */}
      <div className="flex min-w-0 shrink-0 items-center gap-2 lg:hidden">
        <NativeSelect
          aria-label="Conversas anteriores"
          className="h-11 min-w-0 flex-1"
          value={current ?? ""}
          onChange={(e) => onSelect((e.target.value || null) as Id<"chatThreads"> | null)}
        >
          <NativeSelectOption value="">Nova conversa</NativeSelectOption>
          {threads?.map((t) => (
            <NativeSelectOption key={t._id} value={t._id}>
              {t.title}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Button variant="outline" size="icon" aria-label="Nova conversa" className="size-11" onClick={() => onSelect(null)}>
          <MessageSquarePlus />
        </Button>
      </div>

      {/* Desktop: lista lateral. */}
      <aside className="hidden min-h-0 min-w-0 flex-col gap-2 lg:flex" aria-label="Conversas">
        <Button variant="outline" className="h-11 justify-start" onClick={() => onSelect(null)}>
          <MessageSquarePlus /> Nova conversa
        </Button>
        <nav aria-label="Conversas anteriores" className="scrollbar-thin flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {threads?.length === 0 && <p className="text-muted-foreground px-2 py-1 text-xs">Nenhuma conversa ainda.</p>}
          {threads?.map((t) => (
            <button
              key={t._id}
              type="button"
              onClick={() => onSelect(t._id)}
              aria-current={t._id === current ? "true" : undefined}
              className={cn(
                "truncate rounded-lg px-3 py-2 text-left text-sm transition-colors",
                t._id === current ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
              )}
            >
              {t.title}
            </button>
          ))}
        </nav>
      </aside>
    </>
  );
}

/** Selo das mensagens trocadas pelo WhatsApp (a conversa é a mesma nos dois canais). */
function ViaChannel({ channel, className }: { channel?: string; className?: string }) {
  if (channel !== "whatsapp" && channel !== "telegram") return null;
  return (
    <span className={cn("text-muted-foreground inline-flex items-center gap-1 text-[11px]", className)}>
      <MessageCircle className={cn("size-3", channel === "telegram" ? "text-sky-600" : "text-emerald-600")} aria-hidden="true" />
      {channel === "telegram" ? "via Telegram" : "via WhatsApp"}
    </span>
  );
}

/** Esqueleto de conversa (no lugar de "Carregando conversa…"). */
function ConversationSkeleton() {
  return (
    <div className="flex flex-1 flex-col gap-5 overflow-hidden px-3 py-4 sm:px-5" role="status" aria-label="Carregando a conversa">
      <Skeleton className="ml-auto h-9 w-2/5 rounded-2xl" />
      <div className="flex gap-2">
        <Skeleton className="size-8 shrink-0 rounded-full" />
        <Skeleton className="h-20 w-3/4 rounded-2xl" />
      </div>
      <Skeleton className="ml-auto h-9 w-1/3 rounded-2xl" />
      <div className="flex gap-2">
        <Skeleton className="size-8 shrink-0 rounded-full" />
        <Skeleton className="h-14 w-2/3 rounded-2xl" />
      </div>
    </div>
  );
}

function EmptyState({ onPick, disabled }: { onPick: (q: string) => void; disabled: boolean }) {
  const opportunities = useFeature("oportunidades");
  const plan = useFeature("hoje");
  const full = opportunities && plan;
  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-6 text-center">
      <span className="bg-mustard/20 text-ember mb-3 grid size-12 place-items-center rounded-full">
        <Sparkles className="size-6" aria-hidden="true" />
      </span>
      <h2 className="font-display text-2xl tracking-tight">Oi! Eu sou o Ravi.</h2>
      <p className="text-muted-foreground mt-1 max-w-sm text-sm">
        {full
          ? "Pergunte sobre suas avaliações, concorrentes, tendências e posts. Eu consulto os dados do app antes de responder."
          : "Peça do seu jeito, escrevendo ou falando."}
      </p>
      <div className="mt-5 grid w-full max-w-lg gap-2 sm:grid-cols-2">
        {(full ? SUGGESTIONS : SIMPLE_SUGGESTIONS).map((q) => (
          <button
            key={q}
            type="button"
            disabled={disabled}
            onClick={() => onPick(q)}
            className={cn(
              "hover:border-ember/50 hover:bg-ember-soft/40 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors disabled:opacity-50",
              !full && "min-h-11",
            )}
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function ChatMessage({ message, business, onPick }: { message: Doc<"chatMessages">; business?: string; onPick?: (q: string) => void }) {
  // Só anima a resposta que estava sendo gerada quando a tela abriu.
  const [live] = useState(message.status === "gerando");
  const reveal = useReveal(message.content, live);
  if (message.role === "user") {
    return (
      <Message align="end">
        <MessageContent>
          <Bubble align="end" variant="default">
            <BubbleContent className="whitespace-pre-wrap">{message.content}</BubbleContent>
          </Bubble>
          <ViaChannel channel={message.channel} className="self-end" />
        </MessageContent>
      </Message>
    );
  }
  const calls = message.toolCalls ?? [];
  return (
    <Message align="start">
      <MessageAvatar className="bg-mustard text-sidebar-primary-foreground size-8 text-sm font-bold" aria-hidden="true">
        B
      </MessageAvatar>
      <MessageContent>
        <ToolChips calls={calls} />
        {message.status === "gerando" && !message.content ? (
          <div className="text-muted-foreground flex items-center gap-2 text-sm" role="status">
            <span className="flex gap-1" aria-hidden="true">
              <span className="bg-muted-foreground/60 size-1.5 animate-bounce rounded-full [animation-delay:-0.3s]" />
              <span className="bg-muted-foreground/60 size-1.5 animate-bounce rounded-full [animation-delay:-0.15s]" />
              <span className="bg-muted-foreground/60 size-1.5 animate-bounce rounded-full" />
            </span>
            {calls.length ? "Analisando os dados…" : "Pensando…"}
          </div>
        ) : (
          <Bubble variant={message.status === "erro" ? "destructive" : "muted"} className="max-w-[92%] sm:max-w-[85%]">
            <BubbleContent>
              <RevealView text={reveal.visible} typing={!reveal.done} />
            </BubbleContent>
          </Bubble>
        )}
        {message.status !== "gerando" && <ViaChannel channel={message.channel} />}
        {business && (message.story || message.pendingAction) && <p className="text-sm font-medium">{business}</p>}
        {message.story && <StoryInChat story={message.story} />}
        {message.pendingAction && <ConfirmCard message={message} />}
        {/* Sugestões só depois de o texto terminar de aparecer. */}
        {onPick && message.status === "ok" && reveal.done && !!message.suggestions?.length && (
          <div className="flex flex-wrap gap-1.5" aria-label="Sugestões de continuação">
            {message.suggestions.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onPick(q)}
                className="hover:border-ember/50 hover:bg-ember-soft/40 rounded-full border px-3 py-1 text-left text-xs transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </MessageContent>
    </Message>
  );
}
