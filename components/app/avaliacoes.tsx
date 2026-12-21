"use client";

// Avaliações do dono simples: de onde vêm, a chave de responder sozinho e uma fila só.
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { AtSign, CheckCircle2, ChevronDown, Copy, Loader2, MapPin, RotateCw, Send, Star } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import type { ConectarGoogle } from "@/convex/avaliacoes";
import { instagramCommentId, isSending } from "@/convex/lib/replyTarget";
import { useCan } from "@/hooks/use-business";
import { relativeTime, SOURCE_LABEL } from "@/lib/agents";
import { separar } from "@/lib/avaliacoes";
import { cn } from "@/lib/utils";

type Fontes = FunctionReturnType<typeof api.avaliacoes.fontes>;
const PRIMEIRAS = 8;
const nota = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const PAINEL: Record<string, string> = { google: "https://business.google.com/reviews", ifood: "https://portal.ifood.com.br" };

export function Avaliacoes({ businessId }: { businessId: Id<"businesses"> }) {
  const fontes = useQuery(api.avaliacoes.fontes, { businessId });
  const signals = useQuery(api.signals.list, { businessId });
  const prefs = useQuery(api.copilot.prefs, { businessId });
  const conectar = useAction(api.avaliacoes.conectarGoogle);
  const desligar = useMutation(api.avaliacoes.desligarGoogle);
  const abrirInstagram = useAction(api.oauth.startInstagramOAuth);
  const buscar = useAction(api.ingest.sync.runProvider);
  const setAutonomy = useMutation(api.copilot.setAutonomy);
  const responder = useMutation(api.avaliacoes.responder);
  const aprovar = useMutation(api.signals.approveReply);
  const desfazer = useMutation(api.signals.undoBatch);
  const podeLigar = useCan("integracoes_gerir");
  const podeResponder = useCan("avaliacoes_responder");
  const podeBuscar = useCan("coleta_rodar");

  if (!fontes || !signals) {
    return (
      <div className="mx-auto max-w-2xl space-y-3" aria-busy="true" aria-label="Carregando avaliações">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-2xl" />
        ))}
      </div>
    );
  }
  return (
    <AvaliacoesView
      fontes={fontes}
      signals={signals}
      sozinho={prefs ? prefs.effective.resposta_positiva === "automatico" : null}
      podeLigar={podeLigar}
      podeResponder={podeResponder}
      onGoogle={(args) => conectar({ businessId, ...args })}
      onDesligarGoogle={async () => void (await desligar({ businessId }))}
      onInstagram={async () => window.location.assign((await abrirInstagram({ businessId })).authorizationUrl)}
      onBuscar={
        podeBuscar
          ? async () => {
              if (fontes.google.ligado) await buscar({ businessId, provider: "google_places" });
              if (fontes.instagram.ligado) await buscar({ businessId, provider: "instagram" });
            }
          : undefined
      }
      onSozinho={async (on) => void (await setAutonomy({ businessId, tipo: "resposta_positiva", modo: on ? "automatico" : "so_com_ok" }))}
      onResponder={async (signalId, text) => void (await responder({ signalId, text }))}
      onCopiada={async (signalId, text) => {
        const { batchId } = await aprovar({ signalId, text });
        return batchId ? async () => void (await desfazer({ businessId, batchId })) : undefined;
      }}
    />
  );
}

type ViewProps = {
  fontes: Fontes;
  signals: Doc<"signals">[];
  /** null: ainda carregando a preferência. */
  sozinho: boolean | null;
  podeLigar: boolean;
  podeResponder: boolean;
  onGoogle: (args: { link?: string; confirmado?: string }) => Promise<ConectarGoogle>;
  onDesligarGoogle: () => Promise<void>;
  onInstagram: () => Promise<void>;
  onBuscar?: () => Promise<void>;
  onSozinho: (on: boolean) => Promise<void>;
  onResponder: (id: Id<"signals">, text: string) => Promise<void>;
  /** Marca como respondida e devolve o desfazer. */
  onCopiada: (id: Id<"signals">, text: string) => Promise<(() => Promise<void>) | undefined>;
};

export function AvaliacoesView(p: ViewProps) {
  const { fontes, signals } = p;
  const [todas, setTodas] = useState(false);
  const [buscando, setBuscando] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const { responder, respondidas } = separar(signals);
  const algumLigado = fontes.google.ligado || fontes.instagram.ligado;
  const procurando = buscando || fontes.google.buscando || fontes.instagram.buscando;

  async function buscar() {
    setBuscando(true);
    limpar();
    try {
      await p.onBuscar!();
    } catch (e) {
      falhou(e, "Não consegui procurar agora. Tente de novo.");
    } finally {
      setBuscando(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <section aria-label="De onde vêm as avaliações" className="space-y-3">
        <GoogleFonte {...p} />
        <InstagramFonte {...p} />
      </section>

      {fontes.instagram.ligado && p.podeResponder && p.sozinho !== null && <Sozinho ligado={p.sozinho} onChange={p.onSozinho} />}

      {(algumLigado || signals.length > 0) && (
        <section aria-labelledby="responder-titulo" className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="responder-titulo" className="font-display text-2xl whitespace-nowrap">
              Para responder{responder.length ? ` (${responder.length})` : ""}
            </h2>
            {algumLigado && p.onBuscar && (
              <Button variant="ghost" className="min-h-11" disabled={procurando} onClick={() => void buscar()}>
                {procurando ? <Loader2 className="animate-spin" /> : <RotateCw aria-hidden="true" />} {procurando ? "Procurando" : "Atualizar"}
              </Button>
            )}
          </div>
          <AvisoDeErro falha={falha} assunto="procurar avaliações" />
          {responder.length === 0 && (
            <p className="bg-card rounded-2xl border p-5 text-base">
              {procurando ? "Estou procurando. O que eu achar aparece aqui." : "Tudo respondido. Quando alguém escrever, aparece aqui."}
            </p>
          )}
          {(todas ? responder : responder.slice(0, PRIMEIRAS)).map((s) => (
            <Cartao key={s._id} signal={s} podeResponder={p.podeResponder} onResponder={p.onResponder} onCopiada={p.onCopiada} />
          ))}
          {!todas && responder.length > PRIMEIRAS && (
            <Button variant="outline" className="min-h-12 w-full text-base" onClick={() => setTodas(true)}>
              Ver mais {responder.length - PRIMEIRAS}
            </Button>
          )}
        </section>
      )}

      {respondidas.length > 0 && (
        <details className="bg-card rounded-2xl border">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 text-base font-medium">Já respondidas ({respondidas.length})</summary>
          <ul className="divide-y border-t">
            {respondidas.slice(0, 30).map((s) => (
              <li key={s._id} className="space-y-1 p-4 text-base">
                <Cabecalho signal={s} />
                <p className="break-words">{s.text}</p>
                {s.replyStatus === "aprovada" && s.replyDraft && <p className="text-muted-foreground break-words">Sua resposta: {s.replyDraft}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Fonte({ icone, titulo, children }: { icone: ReactNode; titulo: string; children: ReactNode }) {
  return (
    <div className="bg-card flex gap-3 rounded-2xl border p-4">
      <span className="bg-muted grid size-11 shrink-0 place-items-center rounded-full [&>svg]:size-5" aria-hidden="true">
        {icone}
      </span>
      <div className="min-w-0 flex-1 space-y-3 text-base">
        <h2 className="flex min-h-11 items-center font-medium">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

/** Fonte já ligada: uma linha, para as respostas ficarem logo à vista. */
function FonteLigada({ icone, titulo, aberta, children }: { icone: ReactNode; titulo: string; aberta?: boolean; children: ReactNode }) {
  return (
    <details className="group bg-card rounded-2xl border" open={aberta}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-4 py-2 text-base font-medium [&>svg]:size-5 [&>svg]:shrink-0 [&::-webkit-details-marker]:hidden">
        {icone}
        <span className="min-w-0 flex-1 break-words">{titulo}</span>
        <ChevronDown className="transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="space-y-2 px-4 pb-4 text-base">{children}</div>
    </details>
  );
}

const PRINCIPAL = "bg-ember hover:bg-ember/90 min-h-12 w-full text-base text-white";
const SEGUNDO = "min-h-12 w-full text-base";

function GoogleFonte({ fontes: { google }, podeLigar, onGoogle, onDesligarGoogle }: ViewProps) {
  const [busy, setBusy] = useState(false);
  const [achado, setAchado] = useState<Extract<ConectarGoogle, { status: "confira" }> | null>(null);
  const [pedirLink, setPedirLink] = useState<string | null>(null);
  const [link, setLink] = useState("");
  // Acabou de ligar: abre com nome e endereço, para o dono conferir.
  const [recem, setRecem] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const linkId = useId();

  async function ligar(args: { link?: string; confirmado?: string } = {}) {
    setBusy(true);
    limpar();
    try {
      const r = await onGoogle(args);
      setAchado(r.status === "confira" ? r : null);
      setPedirLink(
        r.status === "nao_achou"
          ? "Não achei o seu negócio no Google pelo nome."
          : r.status === "link_invalido"
            ? "Esse link não abriu um lugar no Google Maps."
            : null,
      );
      if (r.status === "indisponivel") falhou(new Error("indisponivel"), "Não consegui falar com o Google agora. Tente mais tarde.");
      if (r.status === "ok") {
        setLink("");
        setRecem(true);
        toast.success("Google ligado. Já estou buscando as avaliações.");
      }
    } catch (e) {
      falhou(e, "Não consegui procurar no Google agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function naoEMeu() {
    setBusy(true);
    limpar();
    try {
      await onDesligarGoogle();
      setPedirLink("Certo, tirei. Cole o link do seu negócio no Google Maps.");
    } catch (e) {
      falhou(e, "Não consegui desligar agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  if (!google.disponivel && !google.ligado) return null;
  if (google.ligado) {
    return (
      <FonteLigada aberta={recem} icone={<MapPin aria-hidden="true" />} titulo={google.nota ? `Google: ${nota(google.nota.valor)} de 5, ${google.nota.total.toLocaleString("pt-BR")} avaliações` : "Google ligado"}>
        <p className="text-muted-foreground break-words">
          {google.nome}
          {google.endereco && `. ${google.endereco}`}
        </p>
        <p className="text-muted-foreground">O Google me mostra só algumas avaliações por vez.</p>
        <div className="flex flex-wrap gap-x-5">
          {google.link && (
            <a className="flex min-h-11 items-center underline underline-offset-4" href={google.link} target="_blank" rel="noopener noreferrer">
              Ver todas no Google
            </a>
          )}
          {podeLigar && (
            <button type="button" className="min-h-11 underline underline-offset-4" disabled={busy} onClick={() => void naoEMeu()}>
              Não é o meu negócio
            </button>
          )}
        </div>
        <AvisoDeErro falha={falha} assunto="mudar o Google" />
      </FonteLigada>
    );
  }
  if (!podeLigar) return null;
  return (
    <Fonte icone={<MapPin />} titulo="Avaliações do Google">
      {achado ? (
        <>
          <p>
            É este o seu negócio?
            <b className="mt-1 block break-words">{achado.nome}</b>
            <span className="text-muted-foreground block break-words">{achado.endereco}</span>
          </p>
          <Button className={PRINCIPAL} disabled={busy} onClick={() => void ligar({ confirmado: achado.placeId })}>
            {busy && <Loader2 className="animate-spin" />} É este
          </Button>
          <Button
            variant="outline"
            className={SEGUNDO}
            disabled={busy}
            onClick={() => {
              setAchado(null);
              setPedirLink("Então cole o link do seu negócio no Google Maps.");
            }}
          >
            Não é
          </Button>
        </>
      ) : pedirLink ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (link.trim()) void ligar({ link });
          }}
        >
          <p role="status">{pedirLink}</p>
          <label htmlFor={linkId} className="block font-medium">
            Link do Google Maps
          </label>
          <Input id={linkId} type="url" inputMode="url" className="h-12 text-base" placeholder="https://maps.app.goo.gl/..." value={link} onChange={(e) => setLink(e.target.value)} />
          <p className="text-muted-foreground">No Google Maps, abra o seu negócio, toque em Compartilhar e copie o link.</p>
          <Button type="submit" className={PRINCIPAL} disabled={busy || !link.trim()}>
            {busy && <Loader2 className="animate-spin" />} Ligar o Google
          </Button>
          <p className="text-muted-foreground">
            Ainda não está no Google?{" "}
            <a className="underline underline-offset-4" href="https://business.google.com/create" target="_blank" rel="noopener noreferrer">
              Cadastre de graça
            </a>
            .
          </p>
        </form>
      ) : (
        <>
          <p className="text-muted-foreground">Um toque e eu acho o seu negócio. Não precisa de senha.</p>
          <Button className={PRINCIPAL} disabled={busy} onClick={() => void ligar()}>
            {busy && <Loader2 className="animate-spin" />} {busy ? "Procurando" : "Ligar o Google"}
          </Button>
        </>
      )}
      <AvisoDeErro falha={falha} assunto="ligar o Google" />
    </Fonte>
  );
}

function InstagramFonte({ fontes: { instagram }, podeLigar, onInstagram }: ViewProps) {
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  if (instagram.ligado && !instagram.erro)
    return (
      <FonteLigada icone={<AtSign aria-hidden="true" />} titulo={`Instagram${instagram.usuario ? `: @${instagram.usuario.replace(/^@/, "")}` : ""}`}>
        <p className="text-muted-foreground">Mostro os comentários dos seus últimos 10 posts.</p>
      </FonteLigada>
    );
  if (!podeLigar) return null;
  return (
    <Fonte icone={<AtSign />} titulo="Comentários do Instagram">
      <p className="text-muted-foreground">{instagram.erro ? "O Instagram parou de responder. Ligue de novo." : "Veja e responda os comentários por aqui."}</p>
      <Button
        className={PRINCIPAL}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          limpar();
          try {
            await onInstagram();
          } catch (e) {
            falhou(e, "Não consegui abrir o Instagram agora. Tente de novo.");
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="animate-spin" />} Ligar o Instagram
      </Button>
      <AvisoDeErro falha={falha} assunto="ligar o Instagram" />
    </Fonte>
  );
}

function Sozinho({ ligado, onChange }: { ligado: boolean; onChange: (on: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  const id = useId();
  return (
    <section className="bg-card space-y-3 rounded-2xl border p-4">
      <div className="flex items-center gap-4">
        <label htmlFor={id} className="min-w-0 flex-1 text-base">
          <span className="block text-lg font-medium">Responder elogios sozinho</span>
          <span className="text-muted-foreground block">
            {ligado
              ? "Ligado. Respondo na hora os elogios novos do Instagram e aviso você. Reclamação e pergunta esperam o seu OK."
              : "Desligado. Nada sai sem o seu toque."}
          </span>
        </label>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={ligado}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            limpar();
            try {
              await onChange(!ligado);
            } catch (e) {
              falhou(e, "Não consegui mudar agora. Tente de novo.");
            } finally {
              setBusy(false);
            }
          }}
          className={cn("touch-hit relative h-8 w-14 shrink-0 rounded-full transition-colors disabled:opacity-50", ligado ? "bg-basil" : "bg-stone-400")}
        >
          <span className={cn("absolute top-1 left-1 size-6 rounded-full bg-white shadow transition-transform motion-reduce:transition-none", ligado && "translate-x-6")} />
        </button>
      </div>
      <AvisoDeErro falha={falha} assunto="mudar a resposta automática" />
    </section>
  );
}

function Cabecalho({ signal: s }: { signal: Doc<"signals"> }) {
  return (
    <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <span className="text-foreground font-medium">{SOURCE_LABEL[s.source] ?? s.source}</span>
      {typeof s.rating === "number" && (
        <span className="flex gap-0.5 text-amber-600" role="img" aria-label={`Nota ${s.rating} de 5`}>
          {Array.from({ length: 5 }, (_, i) => (
            <Star key={i} className={cn("size-4", i < s.rating! ? "fill-current" : "opacity-25")} aria-hidden="true" />
          ))}
        </span>
      )}
      <span>{relativeTime(s.date)}</span>
      {s.repliedAt && (
        <span className="text-basil flex items-center gap-1">
          <CheckCircle2 className="size-4" aria-hidden="true" /> Respondida
        </span>
      )}
    </p>
  );
}

function Cartao({ signal: s, podeResponder, onResponder, onCopiada }: { signal: Doc<"signals"> } & Pick<ViewProps, "podeResponder" | "onResponder" | "onCopiada">) {
  // Enquanto o dono não mexe, vale o rascunho do servidor (que pode chegar depois).
  const [texto, setTexto] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [agora] = useState(() => Date.now());
  const { falha, falhou, limpar } = useFalha();
  const id = useId();
  const noInstagram = instagramCommentId(s) !== null;
  const resposta = texto ?? s.replyDraft ?? "";
  const escrever = editando || !s.replyDraft;
  const enviando = busy || isSending(s, agora);
  const canal = SOURCE_LABEL[s.source] ?? "site";
  const painel = PAINEL[s.source] ?? s.url;

  async function enviar() {
    setBusy(true);
    limpar();
    try {
      await onResponder(s._id, resposta);
      setEditando(false);
    } catch (e) {
      falhou(e, "Não consegui responder agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function copiar() {
    // Abre no mesmo toque: depois de um await o celular bloqueia a janela.
    const copia = navigator.clipboard.writeText(resposta);
    if (painel) window.open(painel, "_blank", "noopener,noreferrer");
    setBusy(true);
    limpar();
    try {
      await copia;
      const desfazer = await onCopiada(s._id, resposta);
      setEditando(false);
      toast.success(`Resposta copiada. No ${canal}, toque em Responder e cole.`, {
        duration: 10000,
        action: desfazer ? { label: "Desfazer", onClick: () => void desfazer().catch((e) => falhou(e)) } : undefined,
      });
    } catch (e) {
      falhou(e, "Não consegui copiar. Segure o dedo no texto e copie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article id={`sinal-${s._id}`} className="bg-card space-y-3 rounded-2xl border p-4">
      <Cabecalho signal={s} />
      <p className="text-lg leading-relaxed break-words">{s.text}</p>
      {podeResponder && (
        <>
          <div className="bg-muted/60 space-y-1 rounded-xl p-3 text-base">
            <label htmlFor={escrever ? id : undefined} className="text-muted-foreground block text-sm">
              {s.replyDraft ? "Resposta pronta" : "Sua resposta"}
            </label>
            {escrever ? (
              <Textarea id={id} rows={4} maxLength={1200} className="bg-background text-base" value={resposta} onChange={(e) => setTexto(e.target.value)} />
            ) : (
              <p className="leading-relaxed break-words">{resposta}</p>
            )}
          </div>
          {s.replyError && !enviando && !falha && (
            <p role="alert" className="text-destructive text-base">
              {s.replyError}
            </p>
          )}
          <AvisoDeErro falha={falha} assunto="responder" guardado="O seu texto continua aqui." />
          <div className="grid gap-2">
            {noInstagram ? (
              <Button className={PRINCIPAL} disabled={enviando || !resposta.trim()} onClick={() => void enviar()}>
                {enviando ? <Loader2 className="animate-spin" /> : <Send aria-hidden="true" />} {enviando ? "Enviando" : "Responder no Instagram"}
              </Button>
            ) : (
              <Button className={PRINCIPAL} disabled={enviando || !resposta.trim()} onClick={() => void copiar()}>
                {enviando ? <Loader2 className="animate-spin" /> : <Copy aria-hidden="true" />} {painel ? `Copiar e abrir o ${canal}` : "Copiar resposta"}
              </Button>
            )}
            {s.replyDraft && (
              <Button
                variant="outline"
                className={SEGUNDO}
                disabled={enviando}
                onClick={() => {
                  if (editando) setTexto(null);
                  setEditando(!editando);
                }}
              >
                {editando ? "Voltar ao texto pronto" : "Mudar o texto"}
              </Button>
            )}
          </div>
        </>
      )}
    </article>
  );
}
