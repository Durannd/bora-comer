"use client";

// "Retrato para os Reels": o retrato de estúdio (frente D4) feito a partir da foto 3D do personagem que está no
// palco (e da selfie, se o dono quiser). É o que aparece no Reel; o 3D continua sendo a ferramenta de montar.
// (D5) Com o kit de rosto, a aba "Ao vivo" mostra o personagem falando (boca, expressões e piscar).
// (D9) A foto 3D é tirada na hora, do personagem aberto, e aparece aqui ("Base usada"): o dono vê de quem sai o
// retrato. Sem foto, erro claro com "Tentar de novo"; nunca gera de outro personagem.
import { imageSrc } from "@/lib/media-url";
import { useAction, useMutation } from "convex/react";
import { AlertCircle, Camera, Loader2, RefreshCw, Smile, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { defaultPortraitStyle, lookChanged } from "@/convex/lib/characterCatalog";
import type { CharacterConfig, FaceKit, PortraitKey, PortraitStyle } from "@/convex/lib/contracts/character";
import { FACE_KIT_BUDGET_UNITS } from "@/convex/lib/faceKitPrompt";
import { errorMessage, UserError } from "@/lib/errors";
import { KIT_TIMEOUT_MS, kitStatus, PORTRAIT_TIMEOUT_MS, portraitArrived } from "@/lib/portrait-progress";
import { cn } from "@/lib/utils";
import { FaceKitLive } from "./face-kit-live";

const STYLES: Array<{ id: PortraitStyle; label: string; hint: string }> = [
  { id: "estilizado", label: "Animação", hint: "Como filme de animação, igual ao boneco" },
  { id: "realista", label: "Foto realista", hint: "Retrato de estúdio, como gente" },
  { id: "mascote", label: "Mascote", hint: "Bicho ou comida fofa da marca" },
];
const EXPR: Array<{ id: PortraitKey; label: string }> = [
  { id: "neutro", label: "Neutro" },
  { id: "feliz", label: "Feliz" },
  { id: "falando", label: "Falando" },
  { id: "piscando", label: "Piscando" },
];

type Phase = "foto" | "criando" | null;

async function upload(url: string, file: File): Promise<Id<"_storage">> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
  if (!res.ok) throw new Error("Falha no envio da foto.");
  return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
}

export function PortraitPanel({
  businessId,
  config,
  portraitUrls,
  faceKit,
  disabled,
  ownAvatar,
  savedThumb,
  prepare,
  characterId,
  savedNeutro,
  savedKit,
}: {
  businessId: Id<"businesses">;
  config: CharacterConfig;
  /** Retratos salvos (URLs); null sem retrato ou quando a cara mudou desde a geração. */
  portraitUrls: Partial<Record<PortraitKey, string>> | null;
  /** (D5) Kit de rosto (recortes em URL) do retrato salvo; null sem kit. */
  faceKit?: FaceKit | null;
  disabled: boolean;
  /** Avatar realista (Avaturn): sem estilo mascote nem selfie (o avatar já é a pessoa). */
  ownAvatar: boolean;
  /** Foto 3D salva deste personagem, se ainda vale para a cara atual. */
  savedThumb: string | null;
  /** Tira a foto 3D do personagem do palco, salva e devolve o id e a foto. Erro com texto amigável se não der. */
  prepare: () => Promise<{ characterId: Id<"characters">; shot: Blob }>;
  /** Personagem salvo aberto (para refazer as expressões do retrato que já existe). */
  characterId: Id<"characters"> | null;
  /** Retrato neutro salvo no banco (sem o filtro de "a cara mudou"): é por ele que o pedido sabe que terminou. */
  savedNeutro: string | null;
  /** Já há kit de rosto salvo no banco (idem). */
  savedKit: boolean;
}) {
  const generate = useAction(api.portraitsNode.generate);
  const generateKit = useAction(api.portraitsNode.generateKit);
  const uploadUrl = useMutation(api.characters.generateUploadUrl);
  const styles = ownAvatar ? STYLES.filter((s) => s.id !== "mascote") : STYLES;
  const [picked, setStyle] = useState<PortraitStyle | null>(null);
  const wanted = picked ?? config.portraitStyle ?? defaultPortraitStyle(config);
  const style = styles.some((s) => s.id === wanted) ? wanted : styles[0].id;
  const [phase, setPhase] = useState<Phase>(null);
  const busy = phase !== null;
  const [error, setError] = useState<{ message: string; selfie?: File } | null>(null);
  const [shot, setShot] = useState<{ url: string; config: CharacterConfig } | null>(null);
  const [picked2, setShown] = useState<PortraitKey | "vivo" | null>(null);
  const live = Boolean(faceKit && portraitUrls?.neutro);
  const shown: PortraitKey | "vivo" = picked2 === "vivo" && !live ? "neutro" : (picked2 ?? (live ? "vivo" : "neutro"));
  const [kitBusy, setKitBusy] = useState(false);
  const selfieInput = useRef<HTMLInputElement>(null);
  const name = config.name.trim() || "o personagem";
  // Cada pedido tem um número: quem termina primeiro (o retrato chegando pelo banco, a action respondendo ou o
  // prazo) encerra o loading; os outros, atrasados, não mexem mais na tela.
  const runId = useRef(0);
  const waiting = useRef<{ id: number; before: string | null; selfie: boolean; character: string } | null>(null);
  const finished = useRef(0);
  // Quando o retrato chegou (e de qual personagem): a partir daí o kit de rosto está sendo preparado no servidor.
  const [kitWait, setKitWait] = useState<{ at: number; character: string } | null>(null);
  const kitSince = kitWait && kitWait.character === characterId ? kitWait.at : null;
  const [clock, setClock] = useState(0);

  function finish(id: number, missing: string[] | null) {
    const w = waiting.current;
    if (runId.current !== id || !w) return;
    const selfie = w.selfie;
    waiting.current = null;
    finished.current = id;
    setPhase(null);
    setShown(null);
    setKitWait({ at: Date.now(), character: w.character });
    toast.success(
      missing?.length
        ? "Retrato pronto! Algumas expressões não vieram; o Reel usa o rosto neutro no lugar."
        : `Retrato pronto! É assim que ${name} aparece nos Reels.${selfie ? " A foto já foi apagada." : ""}`,
    );
  }

  // O retrato aparece assim que é salvo (query reativa), mesmo que a resposta da action se perca.
  useEffect(() => {
    const w = waiting.current;
    if (w && phase === "criando" && w.character === characterId && portraitArrived(w.before, savedNeutro)) finish(w.id, null);
  });

  // Relógio só enquanto o kit de rosto está sendo preparado (para virar "atrasado" sozinho).
  const kit = kitStatus(kitSince, savedKit, Math.max(clock, kitSince ?? 0));
  useEffect(() => {
    if (kitSince === null || savedKit) return;
    const t = window.setTimeout(() => setClock(Date.now()), Math.max(1000, kitSince + KIT_TIMEOUT_MS - Date.now()));
    return () => window.clearTimeout(t);
  }, [kitSince, savedKit]);

  // A foto tirada agora vale até a cara mudar (aí volta a valer a salva, se houver).
  useEffect(() => {
    if (!shot) return;
    return () => URL.revokeObjectURL(shot.url);
  }, [shot]);
  const base = (shot && !lookChanged(shot.config, config) ? shot.url : null) ?? savedThumb;

  async function run(selfie?: File) {
    const id = ++runId.current;
    const before = savedNeutro;
    waiting.current = null;
    setPhase("foto");
    setError(null);
    setKitWait(null);
    let timer: number | undefined;
    try {
      if (selfie) {
        if (!selfie.type.startsWith("image/")) throw new UserError("Envie uma foto.");
        if (selfie.size > 6 * 1024 * 1024) throw new UserError("Foto grande demais (até 6 MB).");
      }
      const used = config;
      const { characterId: savedId, shot: png } = await prepare();
      setShot({ url: URL.createObjectURL(png), config: used });
      setPhase("criando");
      waiting.current = { id, before, selfie: Boolean(selfie), character: savedId };
      let selfieStorageId: Id<"_storage"> | undefined;
      if (selfie) selfieStorageId = await upload(await uploadUrl({ businessId, purpose: "selfie" }), selfie);
      const late = new Promise<never>((_, reject) => {
        timer = window.setTimeout(
          () => reject(new UserError("O retrato está demorando mais que o normal. Se ele aparecer aqui, está pronto; se não, tente de novo.")),
          PORTRAIT_TIMEOUT_MS,
        );
      });
      const out = await Promise.race([
        generate({ businessId, characterId: savedId, style, ...(selfieStorageId ? { selfieStorageId } : {}) }),
        late,
      ]);
      finish(id, out.missing);
    } catch (e) {
      // O retrato já chegou pelo banco (ou outro pedido começou): o erro atrasado não vale mais.
      if (runId.current !== id || finished.current === id) return;
      waiting.current = null;
      setError({ message: errorMessage(e, "Não deu para fazer o retrato agora."), selfie });
      setPhase(null);
    } finally {
      window.clearTimeout(timer);
      if (selfieInput.current) selfieInput.current.value = "";
    }
  }

  async function runKit() {
    if (!characterId) return;
    setKitBusy(true);
    try {
      const out = await generateKit({ businessId, characterId });
      setShown("vivo");
      toast.success(
        out.failed.length
          ? `Expressões prontas (${out.mouth} bocas, ${out.upper} expressões). Algumas não vieram; o Reel usa a mais parecida.`
          : `Expressões prontas! ${name} agora fala, levanta a sobrancelha e pisca no Reel.`,
      );
    } catch (e) {
      toast.error(errorMessage(e, "Não deu para gerar as expressões agora."));
    } finally {
      setKitBusy(false);
    }
  }

  const sample = config.personality.bordoes.find((b) => b.trim()) ?? `Oi! Eu sou ${name}. Bora?`;
  const current = shown === "vivo" ? null : (portraitUrls?.[shown] ?? portraitUrls?.neutro ?? null);
  const status =
    phase === "foto"
      ? ownAvatar
        ? `Fotografando o avatar de ${name}. Pode levar uns segundos.`
        : `Fotografando ${name}…`
      : phase === "criando"
        ? `Criando o retrato de ${name}. Leva cerca de 1 minuto, pode continuar mexendo na página.`
        : kit === "preparando"
          ? "Preparando a boca para falar… ~1 min. O retrato já vale para os Reels."
          : kit === "atrasado"
            ? "As expressões do rosto não ficaram prontas. Toque em Fazer expressões para tentar de novo."
            : null;
  return (
    <section className="bg-card grid gap-4 rounded-3xl border p-4 sm:grid-cols-[220px_minmax(0,1fr)]" aria-labelledby="retrato-titulo">
      <div className="space-y-2">
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-[linear-gradient(160deg,#f97316_0%,#7c2d12_100%)]">
          {shown === "vivo" && faceKit && portraitUrls?.neutro ? (
            <FaceKitLive neutro={portraitUrls.neutro} kit={faceKit} text={sample} alt={`${name} falando`} />
          ) : current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageSrc(current)} alt={`Retrato de ${name} (${shown})`} className="absolute inset-0 size-full object-contain" />
          ) : (
            <div className="grid size-full place-items-center p-4 text-center text-sm text-white/90">
              {busy
                ? "Criando o retrato…"
                : savedNeutro
                  ? `${name} mudou desde o último retrato. Refaça para os Reels mostrarem a cara nova.`
                  : `${name} ainda não tem retrato`}
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 grid place-items-center bg-black/35">
              <Loader2 className="size-8 animate-spin text-white" aria-hidden />
            </div>
          )}
        </div>
        {portraitUrls && !busy && (
          <div className="flex gap-1" role="group" aria-label="Expressões do retrato">
            {[...(live ? [{ id: "vivo" as const, label: "Ao vivo" }] : []), ...EXPR.filter((e) => portraitUrls[e.id])].map((e) => (
              <button
                key={e.id}
                type="button"
                aria-pressed={shown === e.id}
                onClick={() => setShown(e.id)}
                className={cn(
                  "min-h-9 flex-1 rounded-full text-xs font-medium transition",
                  shown === e.id ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {e.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-3">
        <div className="flex items-start gap-3">
          <div className="bg-muted size-14 shrink-0 overflow-hidden rounded-xl border" title={base ? `Foto de ${name} usada como base` : undefined}>
            {base ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc(base)} alt={`Foto 3D de ${name}`} className="size-full object-cover object-top" />
            ) : (
              <div className="text-muted-foreground grid size-full place-items-center text-[10px] leading-tight">sem foto</div>
            )}
          </div>
          <div className="min-w-0">
            <h2 id="retrato-titulo" className="text-base font-semibold">
              Retrato para os Reels
            </h2>
            <p className="text-muted-foreground text-sm">
              Personagem: <strong className="text-foreground">{name}</strong>. A gente tira uma foto do personagem que está no palco acima e
              transforma num retrato de estúdio, mantendo o jeitão dele. É esse retrato que fala nos Reels. Mudou a cara? Faça de novo.
            </p>
          </div>
        </div>
        <div className={cn("grid gap-2", styles.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")} role="radiogroup" aria-label="Estilo do retrato">
          {styles.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={style === s.id}
              disabled={busy}
              onClick={() => setStyle(s.id)}
              className={cn(
                "rounded-2xl border p-3 text-left transition disabled:opacity-60",
                style === s.id ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
              )}
            >
              <span className="block text-sm font-semibold">{s.label}</span>
              <span className="text-muted-foreground block text-xs">{s.hint}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="bg-ember hover:bg-ember/90 min-h-11 text-white sm:min-h-9" disabled={disabled || busy} onClick={() => void run()}>
            {busy ? <Loader2 className="animate-spin" /> : portraitUrls ? <RefreshCw /> : <Sparkles />}
            {portraitUrls ? `Refazer o retrato de ${name}` : `Fazer o retrato de ${name}`}
          </Button>
          {!ownAvatar && (
            <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={disabled || busy} onClick={() => selfieInput.current?.click()}>
              <Camera /> Com o meu rosto
            </Button>
          )}
          {portraitUrls && characterId && (
            <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={disabled || busy || kitBusy} onClick={() => void runKit()}>
              {kitBusy ? <Loader2 className="animate-spin" /> : <Smile />}
              {faceKit ? "Refazer expressões" : "Fazer expressões"}
            </Button>
          )}
        </div>
        {status && (
          <p className="text-sm font-medium" role="status" aria-live="polite">
            {status}
          </p>
        )}
        {error && !busy && (
          <div className="border-destructive/40 bg-destructive/5 flex flex-wrap items-start gap-2 rounded-2xl border p-3 text-sm" role="alert">
            <AlertCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">{error.message}</p>
            <Button size="sm" variant="outline" disabled={disabled} onClick={() => void run(error.selfie)}>
              <RefreshCw /> Tentar de novo
            </Button>
          </div>
        )}
        <p className="text-muted-foreground text-xs">
          Gasta 4 créditos do dia (4 expressões); com o seu rosto, 5. Depois, as expressões do rosto (bocas, sobrancelhas, olhos) saem
          sozinhas: mais {FACE_KIT_BUDGET_UNITS}.{!ownAvatar && " A sua foto só serve de referência e é apagada logo depois."}
        </p>
      </div>
      <input
        ref={selfieInput}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void run(f);
        }}
      />
    </section>
  );
}
