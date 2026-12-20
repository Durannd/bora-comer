"use client";

import { useAction } from "convex/react";
import { ArrowLeft, ArrowRight, AtSign, Check, Link2, Loader2, MapPin, Mic, Plus, Sparkles, Square, Star, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { LiveCard, ReviewForm } from "@/components/app/profile-card";
import { canRecord, MAX_RECORDING_MS, useVoiceRecorder } from "@/components/voice/use-voice-recorder";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  applyAnswer,
  classifyLink,
  dropEnded,
  emptyState,
  FIELD_KEYS,
  FIELD_LABELS,
  hoursText,
  isEmpty,
  localHints,
  mergeStates,
  nextQuestion,
  NOT_SURE,
  pendingFieldsOf,
  unsureVoiceFieldsOf,
  REQUIRED_FIELDS,
  stateFromHints,
  stateFromPlace,
  type FieldKey,
  type ProfileState,
  type Question,
} from "@/convex/lib/onboardingProfile";
import type { PlaceCandidate } from "@/convex/onboarding";
import { mascaraTelefone, problemaTelefoneLivre } from "@/lib/campos";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/** Rodadas de leitura pela IA por visita (o servidor também tem teto diário). */
const MAX_ROUNDS = 4;

/** Exemplos do que dá para contar: um clique começa a frase no campo. */
const EXAMPLES: Array<{ label: string; starter: string }> = [
  { label: "Nome e onde fica", starter: "Meu negócio se chama … e fica no bairro …, em …." },
  { label: "O que mais sai", starter: "O que mais sai aqui é …." },
  { label: "Dias e horários", starter: "Abro de … a …, das … às …." },
  { label: "Promoção de agora", starter: "Agora tem uma promoção: …." },
  { label: "Quem compra", starter: "Quem mais compra da gente é …." },
  { label: "Por que escolhem vocês", starter: "O pessoal escolhe a gente porque …." },
  { label: "Jeito de falar", starter: "Com os clientes eu falo de um jeito …." },
  { label: "Cores da casa", starter: "As cores da casa são …." },
  { label: "Concorrentes", starter: "Os concorrentes aqui perto são …." },
];

type Phase = "falar" | "perguntas" | "revisar";

export type SavePayload = {
  state: ProfileState;
  placeId?: string;
  mapsUrl?: string;
  /** Campos "a confirmar" que ficam fora do público até o dono confirmar (QA O-02). */
  pending: string[];
  /** Lugares do Google que o dono recusou (QA O-06). */
  rejectedPlaceIds: string[];
};

/** Rascunho da conversa (QA O-10): recarregar a página não perde o cartão. Só neste navegador. */
type Draft = {
  v: 1;
  phase: Phase;
  text: string;
  links: string[];
  card: ProfileState;
  suggested: Question[];
  asked: FieldKey[];
  rounds: number;
  placeChosen: PlaceCandidate | null;
  rejected: string[];
  savedAt: number;
};
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const draftKey = (mode: string, businessId?: string) => `boca:perfil-conversado:${mode}:${businessId ?? "novo"}`;
function readDraft(key: string): Draft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Draft;
    if (d?.v !== 1 || !d.card?.profile || Date.now() - d.savedAt > DRAFT_TTL_MS) return null;
    return d;
  } catch {
    return null;
  }
}
function writeDraft(key: string, d: Draft | null) {
  try {
    if (d) window.localStorage.setItem(key, JSON.stringify(d));
    else window.localStorage.removeItem(key);
  } catch {
    // Sem armazenamento (aba anônima): segue sem rascunho.
  }
}

const subscribeNothing = () => () => {};

/** Resumo do cartão para o modelo não perguntar de novo o que já se sabe. */
function knownSummary(state: ProfileState): string {
  return FIELD_KEYS.filter((k) => !isEmpty(state.profile[k]))
    .map((k) => {
      const v = state.profile[k];
      const text = k === "hours" ? hoursText(state.profile.hours) : Array.isArray(v) ? v.join("; ") : String(v);
      return `${FIELD_LABELS[k]}: ${text}${state.status[k] === "a_confirmar" ? " (a confirmar)" : ""}`;
    })
    .join("\n");
}

/**
 * Onboarding conversado (O2): o dono conta do jeito dele (texto, áudio e links), o cartão do negócio vai se
 * montando ao vivo, um entrevistador pergunta só o que faltou (até 5, com respostas prontas) e no fim tudo
 * fica num lugar para revisar. Falha da IA: `onFallback` (o formulário de sempre).
 */
export function ProfileTalk({
  mode,
  businessId,
  initial,
  onSave,
  onFallback,
  onCancel,
}: {
  mode: "novo" | "ajustes";
  businessId?: Id<"businesses">;
  initial?: ProfileState;
  onSave: (payload: SavePayload) => Promise<void>;
  /** Falha da IA ou limite do dia: o formulário, com o que o cartão já tem (QA O-11). */
  onFallback: (card: ProfileState) => void;
  onCancel?: () => void;
}) {
  const interpret = useAction(api.onboarding.interpret);
  const [phase, setPhase] = useState<Phase>("falar");
  const [text, setText] = useState("");
  const [links, setLinks] = useState<string[]>([]);
  const [linkDraft, setLinkDraft] = useState("");
  const [card, setCard] = useState<ProfileState>(() => initial ?? emptyState());
  const [suggested, setSuggested] = useState<Question[]>([]);
  const [asked, setAsked] = useState<FieldKey[]>([]);
  const [ownAnswer, setOwnAnswer] = useState("");
  const [place, setPlace] = useState<PlaceCandidate | null>(null);
  const [placeChosen, setPlaceChosen] = useState<PlaceCandidate | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [read, setRead] = useState<string[]>([]);
  const [working, setWorking] = useState(false);
  const [rounds, setRounds] = useState(0);
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const erroAoSalvar = useFalha();
  const [saving, setSaving] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  // Trava síncrona: o estado do React não segura dois toques no mesmo instante (QA O-03).
  const savingRef = useRef(false);
  const key = draftKey(mode, businessId);
  const [restored, setRestored] = useState(false);

  // Rascunho: volta ao recarregar (lido depois de montar, por causa do SSR) e é salvo a cada mudança.
  useEffect(() => {
    const d = readDraft(key);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura uma vez, depois de montar
    setRestored(true);
    if (!d) return;
    setPhase(d.phase);
    setText(d.text);
    setLinks(d.links);
    setCard(d.card);
    setSuggested(d.suggested);
    setAsked(d.asked);
    setRounds(d.rounds);
    setPlaceChosen(d.placeChosen);
    setRejected(d.rejected);
  }, [key]);
  const dirty = rounds > 0 || text.trim().length > 0 || links.length > 0;
  useEffect(() => {
    if (!restored || saving) return;
    writeDraft(key, dirty ? { v: 1, phase, text, links, card, suggested, asked, rounds, placeChosen, rejected, savedAt: Date.now() } : null);
  }, [restored, saving, key, dirty, phase, text, links, card, suggested, asked, rounds, placeChosen, rejected]);
  // Sair no meio (fechar a aba, voltar): o navegador pergunta antes.
  useEffect(() => {
    if (!dirty || saving) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);

  // Leitura local e grátis enquanto digita (links, telefone, @, horário): o cartão anda antes da IA.
  const display = useMemo(() => mergeStates(stateFromHints(localHints(text, links)), card), [text, links, card]);
  // Na revisão vale só o cartão (o que o dono apagar não volta pela leitura dos links).
  const shown = phase === "revisar" ? card : display;
  const goReview = () => {
    setCard(display);
    setPhase("revisar");
  };
  const question = phase === "perguntas" ? nextQuestion(display, suggested, asked) : null;
  const missingRequired = REQUIRED_FIELDS.filter((k) => isEmpty(shown.profile[k]));

  const addLink = (raw: string) => {
    const parts = raw.split(/\s+/).filter(Boolean);
    const ok: string[] = [];
    for (const p of parts) {
      const link = classifyLink(p);
      if (link) ok.push(link.url);
    }
    if (!ok.length) {
      if (raw.trim()) toast.error("Esse link não parece válido. Copie e cole o endereço inteiro.");
      return;
    }
    setLinks((l) => [...new Set([...l, ...ok])].slice(0, 6));
    setLinkDraft("");
  };

  const run = async () => {
    if (!text.trim() && !links.length) {
      toast.error("Conte um pouco do seu negócio ou cole um link.");
      return;
    }
    if (rounds >= MAX_ROUNDS) {
      if (nextQuestion(display, suggested, asked)) setPhase("perguntas");
      else goReview();
      return;
    }
    setWorking(true);
    limpar();
    try {
      const res = await interpret({
        ...(businessId ? { businessId } : {}),
        text: text.replace(/…/g, " ").trim(),
        links,
        ...(rounds > 0 || mode === "ajustes" ? { known: knownSummary(display) } : {}),
        // Já escolheu ou recusou o lugar do Google: não procura (nem cobra) de novo (QA O-06).
        ...(placeChosen || rejected.length ? { skipPlace: true } : {}),
        ...(rejected.length ? { rejectedPlaceIds: rejected } : {}),
      });
      deuCerto();
      setRounds((r) => r + 1);
      // A fala já foi lida: o texto vira parte do cartão. O que o dono disse que acabou sai (QA O-01).
      const merged = dropEnded(mergeStates(display, res.state), res.ended);
      setCard(merged);
      setText("");
      setSuggested((prev) => [...res.questions, ...prev.filter((q) => !res.questions.some((n) => n.field === q.field))]);
      if (res.place && !placeChosen) setPlace(res.place);
      setNotes(res.notes);
      setRead((r) => [...new Set([...r, ...res.read])]);
      setPhase(nextQuestion(merged, res.questions, asked) ? "perguntas" : "revisar");
    } catch (e) {
      falhou(e, "Não consegui entender agora. Tente de novo.");
    } finally {
      setWorking(false);
    }
  };

  const answer = (value: string) => {
    if (!question) return;
    setCard(applyAnswer(display, question, value));
    setAsked((a) => [...a, question.field]);
    setOwnAnswer("");
  };

  const skip = () => question && setAsked((a) => [...a, question.field]);

  const confirmPlace = (yes: boolean) => {
    if (!place) return;
    if (yes) {
      setCard(mergeStates(display, stateFromPlace(place, display)));
      setPlaceChosen(place);
    } else {
      setRejected((r) => [...new Set([...r, place.placeId])]);
      setRead((r) => r.filter((x) => x !== "google"));
    }
    setPlace(null);
  };

  const save = async () => {
    if (missingRequired.length) {
      toast.error(`Falta preencher: ${missingRequired.map((k) => FIELD_LABELS[k].toLowerCase()).join(", ")}.`);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    erroAoSalvar.limpar();
    setSaving(true);
    try {
      await onSave({
        state: shown,
        pending: [...pendingFieldsOf(shown), ...unsureVoiceFieldsOf(shown)],
        rejectedPlaceIds: rejected,
        ...(placeChosen ? { placeId: placeChosen.placeId, ...(placeChosen.mapsUrl ? { mapsUrl: placeChosen.mapsUrl } : {}) } : {}),
      });
      writeDraft(key, null);
    } catch (e) {
      erroAoSalvar.falhou(e, "Não consegui salvar agora. Tente de novo.");
      savingRef.current = false;
      setSaving(false);
    }
  };

  const title =
    phase === "revisar"
      ? "Confere se ficou do seu jeito"
      : phase === "perguntas"
        ? "Só mais umas perguntinhas"
        : mode === "ajustes"
          ? "Conta o que mudou no seu negócio"
          : "Conta pra gente sobre o seu negócio, do seu jeito";

  // Em Ajustes a tela já está dentro do AppShell (que tem o <main>).
  const Wrapper = mode === "ajustes" ? "div" : "main";
  return (
    <Wrapper className={cn("mx-auto w-full max-w-6xl", mode === "novo" && "px-4 py-8 sm:py-12")}>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="min-w-0">
          {onCancel && (
            <button
              type="button"
              onClick={() => {
                // "Voltar" em Ajustes descarta o rascunho: um cartão velho não pode voltar e desfazer o que mudou depois.
                writeDraft(key, null);
                onCancel();
              }}
              className="text-muted-foreground hover:text-foreground mb-4 inline-flex items-center gap-1 text-sm">
              <ArrowLeft className="size-4" aria-hidden="true" /> Voltar
            </button>
          )}
          <p className="text-ember mb-2 inline-flex items-center gap-1.5 text-xs font-medium tracking-wide uppercase">
            <Sparkles className="size-3.5" aria-hidden="true" />
            {phase === "falar" ? "Sem formulário" : phase === "perguntas" ? (question ? `Pergunta ${Math.min(asked.length + 1, 5)} de até 5` : "Perguntas feitas") : "Último passo"}
          </p>
          <h1 className="font-display mb-3 text-3xl leading-tight tracking-tight text-balance sm:text-4xl">{title}</h1>

          {phase === "falar" && (
            <TalkStep
              mode={mode}
              businessId={businessId}
              text={text}
              setText={setText}
              links={links}
              setLinks={setLinks}
              linkDraft={linkDraft}
              setLinkDraft={setLinkDraft}
              addLink={addLink}
              working={working}
              onRun={() => void run()}
              hasCard={rounds > 0}
              onReview={goReview}
            />
          )}

          {phase === "perguntas" && (
            <div className="space-y-4">
              {question ? (
                <div key={question.field} className="bg-card rise-in rounded-3xl border p-5 shadow-sm sm:p-6">
                  <p className="text-lg font-medium text-balance">{question.question}</p>
                  {question.options.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-2">
                      {question.options.map((o) => (
                        <Button key={o} type="button" variant="outline" className="h-11 rounded-full" onClick={() => answer(o)}>
                          {o}
                        </Button>
                      ))}
                      <Button type="button" variant="ghost" className="text-muted-foreground h-11 rounded-full" onClick={() => answer(NOT_SURE)}>
                        Não sei
                      </Button>
                    </div>
                  )}
                  <form
                    className="mt-4 flex items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (ownAnswer.trim()) answer(ownAnswer);
                    }}
                  >
                    {question.field === "whatsapp" ? (
                      <Campo
                        rotulo="Número com DDD"
                        bloco="flex-1"
                        type="tel"
                        autoComplete="tel"
                        placeholder="(11) 95271-9041"
                        mascara={mascaraTelefone}
                        problema={problemaTelefoneLivre}
                        valor={ownAnswer}
                        onValor={setOwnAnswer}
                      />
                    ) : (
                      <Input
                        value={ownAnswer}
                        onChange={(e) => setOwnAnswer(e.target.value)}
                        placeholder={question.options.length ? "Ou responda do seu jeito" : "Sua resposta"}
                        aria-label="Sua resposta"
                      />
                    )}
                    <Button type="submit" className="bg-ember hover:bg-ember/90 h-11 text-white" disabled={!ownAnswer.trim()}>
                      <Check /> <span className="sr-only sm:not-sr-only">Responder</span>
                    </Button>
                  </form>
                  <div className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
                    <button type="button" className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline" onClick={skip}>
                      Pular esta
                    </button>
                    {!question.options.length && (
                      <button type="button" className="text-muted-foreground hover:text-foreground underline-offset-4 hover:underline" onClick={() => answer(NOT_SURE)}>
                        Não sei
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="bg-card rise-in rounded-3xl border p-6">
                  <p className="font-medium">Pronto, entendi o principal.</p>
                  <p className="text-muted-foreground mt-1 text-sm">Agora é só conferir tudo num lugar só.</p>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="button" className="bg-ember hover:bg-ember/90 h-11 text-white" onClick={goReview}>
                  Revisar tudo <ArrowRight />
                </Button>
                <Button type="button" variant="outline" className="h-11" onClick={() => setPhase("falar")}>
                  <Mic /> Contar mais
                </Button>
              </div>
            </div>
          )}

          {phase === "revisar" && (
            <div className="space-y-5">
              <p className="text-muted-foreground text-sm">
                O que está <b className="text-[#8a5a10] dark:text-mustard">a confirmar</b> foi deduzido por nós: ajuste se não for bem assim. Dá para mudar tudo
                depois em Ajustes.
              </p>
              <ReviewForm state={card} onChange={setCard} />
              <PendingNote state={card} onConfirmAll={() => setCard(confirmAll(card))} />
              <AvisoDeErro falha={erroAoSalvar.falha} assunto="salvar o perfil do negócio" guardado="Tudo o que você preencheu continua aqui." />
              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button type="button" className="bg-ember hover:bg-ember/90 h-12 text-base text-white sm:flex-1" disabled={saving} aria-busy={saving} onClick={() => void save()}>
                  {saving ? <Loader2 className="animate-spin" /> : <Check />} {mode === "novo" ? "Criar meu negócio" : "Salvar o perfil"}
                </Button>
                <Button type="button" variant="outline" className="h-12" disabled={saving} onClick={() => setPhase("falar")}>
                  <Mic /> Contar mais
                </Button>
              </div>
            </div>
          )}

          {phase === "falar" && !falha && mode === "novo" && (
            <button type="button" onClick={() => onFallback(display)} className="text-muted-foreground hover:text-foreground mt-5 text-sm underline-offset-4 hover:underline">
              Prefiro preencher um formulário
            </button>
          )}

          <AvisoDeErro falha={falha} assunto="contar do meu negócio" guardado="O que você contou continua aqui." onTentar={() => void run()} className="mt-5">
            <Button type="button" variant="outline" className="bg-background min-h-12 text-base" onClick={() => onFallback(display)}>
              Preencher pelo formulário
            </Button>
          </AvisoDeErro>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-6">
          {place && (
            <div className="bg-card rise-in rounded-2xl border p-4 text-sm shadow-sm">
              <p className="mb-2 flex items-center gap-1.5 font-medium">
                <MapPin className="text-ember size-4" aria-hidden="true" /> Achamos no Google. É o seu?
              </p>
              <p className="bg-muted rounded-xl px-3 py-2">
                <b>{place.name}</b>
                {place.address && <span className="text-muted-foreground block text-xs">{place.address}</span>}
                {place.rating !== null && (
                  <span className="text-muted-foreground mt-1 inline-flex items-center gap-1 text-xs">
                    <Star className="fill-mustard text-mustard size-3" aria-hidden="true" /> {place.rating.toFixed(1)}
                    {place.reviews ? ` (${place.reviews} avaliações)` : ""}
                  </span>
                )}
              </p>
              <div className="mt-3 flex gap-2">
                <Button type="button" className="h-10" onClick={() => confirmPlace(true)}>
                  <Check /> É este
                </Button>
                <Button type="button" variant="outline" className="h-10" onClick={() => confirmPlace(false)}>
                  Não é
                </Button>
              </div>
            </div>
          )}
          <LiveCard state={shown} working={working} />
          {(read.length > 0 || notes.includes("instagram_conectar") || notes.includes("site_falhou")) && (
            <div className="text-muted-foreground space-y-1.5 px-1 text-xs">
              {read.length > 0 && <p>Também lemos: {read.map((r) => (r === "site" ? "o seu site" : r === "google" ? "o Google" : "o seu Instagram")).join(", ")}.</p>}
              {notes.includes("site_falhou") && <p>Não conseguimos abrir o site agora. Sem problema, seguimos com o que você contou.</p>}
              {notes.includes("instagram_conectar") &&
                (mode === "ajustes" ? (
                  <p className="flex items-start gap-1.5">
                    <AtSign className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      O Instagram a gente só lê pela conexão oficial.{" "}
                      <Link href="/configuracoes#integracoes" className="text-ember underline underline-offset-2">
                        Conectar Instagram
                      </Link>
                    </span>
                  </p>
                ) : (
                  <p className="flex items-start gap-1.5">
                    <AtSign className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <span>O Instagram a gente só lê pela conexão oficial: ele aparece nos Primeiros passos logo depois de criar a conta.</span>
                  </p>
                ))}
            </div>
          )}
        </aside>
      </div>
    </Wrapper>
  );
}

/** Tudo o que estava "a confirmar" passa a valer (o dono conferiu). */
function confirmAll(state: ProfileState): ProfileState {
  const status = { ...state.status };
  for (const k of FIELD_KEYS) if (status[k] === "a_confirmar" && !isEmpty(state.profile[k])) status[k] = "entendido";
  return { profile: state.profile, status };
}

/** Aviso antes de salvar: o que está "a confirmar" fica guardado, mas fora dos posts e da página (QA O-02). */
function PendingNote({ state, onConfirmAll }: { state: ProfileState; onConfirmAll: () => void }) {
  const pending = pendingFieldsOf(state);
  if (!pending.length) return null;
  return (
    <div className="border-mustard/40 bg-mustard/10 rounded-2xl border p-4 text-sm">
      <p>
        <b>{pending.map((k) => FIELD_LABELS[k].toLowerCase()).join(", ")}</b> {pending.length > 1 ? "estão" : "está"} a confirmar. A gente guarda,
        mas não usa nos posts nem na sua página até você confirmar.
      </p>
      <Button type="button" variant="outline" className="mt-3 h-10" onClick={onConfirmAll}>
        <Check /> Está certo, confirmar tudo
      </Button>
    </div>
  );
}

function TalkStep(props: {
  mode: "novo" | "ajustes";
  businessId?: Id<"businesses">;
  text: string;
  setText: (fn: (t: string) => string) => void;
  links: string[];
  setLinks: (fn: (l: string[]) => string[]) => void;
  linkDraft: string;
  setLinkDraft: (v: string) => void;
  addLink: (raw: string) => void;
  working: boolean;
  onRun: () => void;
  hasCard: boolean;
  onReview: () => void;
}) {
  const { text, setText, links, working } = props;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const insertStarter = (starter: string) => {
    setText((t) => (t.trim() ? `${t.trimEnd()} ${starter}` : starter));
    requestAnimationFrame(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      const at = el.value.indexOf("…", Math.max(0, el.value.length - starter.length - 2));
      if (at >= 0) el.setSelectionRange(at, at + 1);
    });
  };

  return (
    <div className="space-y-5">
      <p className="text-muted-foreground max-w-prose text-base">
        Escreva ou grave um áudio como se estivesse explicando para um cliente novo: o nome, o que vende, onde fica, os horários, as
        promoções. A gente vai entendendo e montando o cartão ao lado.
      </p>

      <div className="bg-card focus-within:ring-ember/30 rounded-3xl border shadow-sm transition-shadow focus-within:ring-4">
        <textarea
          ref={textRef}
          value={text}
          onChange={(e) => setText(() => e.target.value)}
          rows={7}
          maxLength={4000}
          aria-label="Conte sobre o seu negócio"
          placeholder={
            props.mode === "ajustes"
              ? "Ex.: Agora a gente abre também na segunda, e entrou uma promoção nova: na quarta o rodízio sai por R$ 49."
              : "Ex.: Sou a Ana, tenho a Doceria da Ana no Centro de Campinas. Faço bolos de festa e brigadeiro gourmet, abro de terça a sábado das 9h às 19h. Quem compra é muita mãe preparando aniversário. Meu WhatsApp é 19 99999-0000."
          }
          className="placeholder:text-muted-foreground/70 block min-h-44 w-full resize-y rounded-t-3xl bg-transparent px-5 pt-5 pb-3 text-base leading-relaxed outline-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5">
          <TalkMic businessId={props.businessId} onText={(t) => setText((cur) => (cur.trim() ? `${cur.trimEnd()} ${t}` : t))} disabled={working} />
          <span className="text-muted-foreground text-xs tabular-nums">{text.length > 3000 ? `${text.length}/4000` : ""}</span>
        </div>
      </div>

      <div>
        <p className="text-muted-foreground mb-2 text-xs font-medium">Não sabe por onde começar? Toque num assunto:</p>
        <div className="flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button
              key={ex.label}
              type="button"
              onClick={() => insertStarter(ex.starter)}
              className="hover:border-ember/50 hover:bg-ember-soft/60 bg-background inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-sm transition-colors"
            >
              <Plus className="text-ember size-3.5" aria-hidden="true" /> {ex.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="talk-link" className="text-muted-foreground mb-2 flex items-center gap-1.5 text-xs font-medium">
          <Link2 className="size-3.5" aria-hidden="true" /> Tem link? Cole aqui: Google Maps, site, Instagram, iFood (opcional)
        </label>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            props.addLink(props.linkDraft);
          }}
        >
          <Input
            id="talk-link"
            value={props.linkDraft}
            onChange={(e) => props.setLinkDraft(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData.getData("text");
              if (pasted && classifyLink(pasted.trim())) {
                e.preventDefault();
                props.addLink(pasted);
              }
            }}
            inputMode="url"
            placeholder="https://maps.app.goo.gl/..."
            className="h-11"
          />
          <Button type="submit" variant="outline" className="h-11" disabled={!props.linkDraft.trim()}>
            Adicionar
          </Button>
        </form>
        {links.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {links.map((l) => {
              const kind = classifyLink(l)?.kind;
              const label = kind === "maps" ? "Google Maps" : kind === "instagram" ? "Instagram" : kind === "ifood" ? "iFood" : kind === "whatsapp" ? "WhatsApp" : "Site";
              return (
                <li key={l} className="bg-muted rise-in inline-flex max-w-full items-center gap-1.5 rounded-full py-1 pr-1 pl-3 text-xs">
                  <b>{label}</b>
                  <span className="text-muted-foreground max-w-48 truncate">{l.replace(/^https?:\/\/(www\.)?/, "")}</span>
                  <button
                    type="button"
                    aria-label={`Tirar o link ${label}`}
                    className="hover:bg-background rounded-full p-1"
                    onClick={() => props.setLinks((cur) => cur.filter((x) => x !== l))}
                  >
                    <X className="size-3" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="bg-ember hover:bg-ember/90 h-12 text-base text-white sm:flex-1"
          disabled={working || (!text.trim() && !links.length)}
          aria-busy={working}
          onClick={props.onRun}
        >
          {working ? (
            <>
              <Loader2 className="animate-spin" /> Entendendo o que você contou…
            </>
          ) : (
            <>
              <Sparkles /> {props.hasCard ? "Juntar ao cartão" : "Montar meu perfil"}
            </>
          )}
        </Button>
        {props.hasCard && (
          <Button type="button" variant="outline" className="h-12" disabled={working} onClick={props.onReview}>
            Revisar tudo <ArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
}

const clock = (ms: number) => {
  const s = Math.min(Math.floor(ms / 1000), MAX_RECORDING_MS / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** Gravar áudio (até 1 min): vai para o servidor, o Gemini transcreve e o texto entra no campo. */
function TalkMic({ businessId, onText, disabled }: { businessId?: Id<"businesses">; onText: (text: string) => void; disabled?: boolean }) {
  const supported = useSyncExternalStore(subscribeNothing, canRecord, () => false);
  const transcribe = useAction(api.onboarding.transcribeTalk);
  const [busy, setBusy] = useState(false);
  const recorder = useVoiceRecorder(async (blob) => {
    setBusy(true);
    try {
      const { text } = await transcribe({ ...(businessId ? { businessId } : {}), audio: await blob.arrayBuffer(), mime: blob.type || "audio/webm" });
      onText(text);
    } catch (e) {
      toast.error(errorMessage(e, "Não consegui entender o áudio. Tente de novo ou escreva."));
    } finally {
      setBusy(false);
    }
  });
  if (!supported) return <span />;
  const recording = recorder.state === "recording";
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={(disabled && !recording) || busy}
        onClick={() => (recording ? recorder.stop() : void recorder.start())}
        aria-label={busy ? "Transcrevendo o áudio" : recording ? "Parar e transcrever" : "Gravar um áudio"}
        className={cn(
          "relative inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-medium transition-colors disabled:opacity-60",
          recording ? "bg-red-600 text-white" : "bg-ember-soft text-ember hover:bg-ember hover:text-white",
        )}
      >
        {recording && (
          <span
            className="absolute inset-0 rounded-full ring-4 ring-red-500/30 transition-transform duration-100"
            style={{ transform: `scale(${1 + recorder.level * 0.15})` }}
            aria-hidden="true"
          />
        )}
        {busy ? <Loader2 className="size-4 animate-spin" /> : recording ? <Square className="size-4" /> : <Mic className="size-4" />}
        {busy ? "Transcrevendo…" : recording ? `Parar ${clock(recorder.elapsed)}` : "Gravar áudio"}
      </button>
      {recorder.error && <span className="text-destructive text-xs">{recorder.error}</span>}
    </div>
  );
}
