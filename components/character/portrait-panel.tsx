"use client";

// "Ver como fica no Reel": o retrato de estúdio (frente D4) gerado por IA de imagem a partir do boneco 3D
// (e da selfie, se o dono quiser). É o que aparece no Reel; o 3D continua sendo a ferramenta de montar.
// (D5) Com o kit de rosto, a aba "Ao vivo" mostra o personagem falando (boca, expressões e piscar).
import { useAction, useMutation } from "convex/react";
import { Camera, Loader2, RefreshCw, Smile, Sparkles } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { defaultPortraitStyle } from "@/convex/lib/characterCatalog";
import type { CharacterConfig, FaceKit, PortraitKey, PortraitStyle } from "@/convex/lib/contracts/character";
import { FACE_KIT_BUDGET_UNITS } from "@/convex/lib/faceKitPrompt";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { FaceKitLive } from "./face-kit-live";

const STYLES: Array<{ id: PortraitStyle; label: string; hint: string }> = [
  { id: "estilizado", label: "Animação", hint: "Personagem de filme animado" },
  { id: "realista", label: "Foto realista", hint: "Retrato de estúdio, como gente" },
  { id: "mascote", label: "Mascote", hint: "Bichinho/salgado fofo da marca" },
];
const EXPR: Array<{ id: PortraitKey; label: string }> = [
  { id: "neutro", label: "Neutro" },
  { id: "feliz", label: "Feliz" },
  { id: "falando", label: "Falando" },
  { id: "piscando", label: "Piscando" },
];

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
  ensureSaved,
}: {
  businessId: Id<"businesses">;
  config: CharacterConfig;
  /** Retratos salvos (URLs); null sem retrato ou quando a cara mudou desde a geração. */
  portraitUrls: Partial<Record<PortraitKey, string>> | null;
  /** (D5) Kit de rosto (recortes em URL) do retrato salvo; null sem kit. */
  faceKit?: FaceKit | null;
  disabled: boolean;
  /** Salva o personagem (com a miniatura 3D atual) e devolve o id; null se não deu. */
  ensureSaved: () => Promise<Id<"characters"> | null>;
}) {
  const generate = useAction(api.portraitsNode.generate);
  const generateKit = useAction(api.portraitsNode.generateKit);
  const uploadUrl = useMutation(api.characters.generateUploadUrl);
  const [picked, setStyle] = useState<PortraitStyle | null>(null);
  const style = picked ?? config.portraitStyle ?? defaultPortraitStyle(config);
  const [busy, setBusy] = useState(false);
  const [picked2, setShown] = useState<PortraitKey | "vivo" | null>(null);
  const live = Boolean(faceKit && portraitUrls?.neutro);
  const shown: PortraitKey | "vivo" = picked2 === "vivo" && !live ? "neutro" : (picked2 ?? (live ? "vivo" : "neutro"));
  const [kitBusy, setKitBusy] = useState(false);
  const selfieInput = useRef<HTMLInputElement>(null);

  async function run(selfie?: File) {
    setBusy(true);
    try {
      const characterId = await ensureSaved();
      if (!characterId) return;
      let selfieStorageId: Id<"_storage"> | undefined;
      if (selfie) {
        if (!selfie.type.startsWith("image/")) throw new Error("Envie uma foto.");
        if (selfie.size > 6 * 1024 * 1024) throw new Error("Foto grande demais (até 6 MB).");
        selfieStorageId = await upload(await uploadUrl({ businessId, purpose: "selfie" }), selfie);
      }
      const out = await generate({ businessId, characterId, style, ...(selfieStorageId ? { selfieStorageId } : {}) });
      setShown(null);
      toast.success(
        out.missing.length
          ? "Retrato pronto! Algumas expressões não vieram; o Reel usa o rosto neutro no lugar."
          : `Retrato pronto! É assim que ${config.name} aparece nos Reels.${selfie ? " A foto já foi apagada." : ""}`,
      );
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para gerar o retrato agora."));
    } finally {
      setBusy(false);
      if (selfieInput.current) selfieInput.current.value = "";
    }
  }

  async function runKit() {
    setKitBusy(true);
    try {
      const characterId = await ensureSaved();
      if (!characterId) return;
      const out = await generateKit({ businessId, characterId });
      setShown("vivo");
      toast.success(
        out.failed.length
          ? `Expressões prontas (${out.mouth} bocas, ${out.upper} expressões). Algumas não vieram; o Reel usa a mais parecida.`
          : `Expressões prontas! ${config.name} agora fala, levanta a sobrancelha e pisca no Reel.`,
      );
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para gerar as expressões agora."));
    } finally {
      setKitBusy(false);
    }
  }

  const sample = config.personality.bordoes.find((b) => b.trim()) ?? `Oi! Eu sou ${config.name}. Bora?`;
  const current = shown === "vivo" ? null : (portraitUrls?.[shown] ?? portraitUrls?.neutro ?? null);
  return (
    <section className="bg-card grid gap-4 rounded-3xl border p-4 sm:grid-cols-[220px_minmax(0,1fr)]" aria-labelledby="retrato-titulo">
      <div className="space-y-2">
        <div className="relative aspect-square overflow-hidden rounded-2xl bg-[linear-gradient(160deg,#f97316_0%,#7c2d12_100%)]">
          {shown === "vivo" && faceKit && portraitUrls?.neutro ? (
            <FaceKitLive neutro={portraitUrls.neutro} kit={faceKit} text={sample} alt={`${config.name} falando`} />
          ) : current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current} alt={`Retrato de ${config.name} (${shown})`} className="absolute inset-0 size-full object-contain" />
          ) : (
            <div className="grid size-full place-items-center p-4 text-center text-sm text-white/90">
              {busy ? "Gerando o retrato…" : "Ainda sem retrato de estúdio"}
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 grid place-items-center bg-black/35">
              <Loader2 className="size-8 animate-spin text-white" aria-hidden />
            </div>
          )}
        </div>
        {portraitUrls && (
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
        <div>
          <h2 id="retrato-titulo" className="text-base font-semibold">
            Ver como fica no Reel
          </h2>
          <p className="text-muted-foreground text-sm">
            A IA transforma o seu boneco num retrato de estúdio, com cara de campanha. É ele que fala nos Reels; o boneco 3D continua
            sendo onde você monta o jeitão. Mudou a cara? Gere de novo.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Estilo do retrato">
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={style === s.id}
              onClick={() => setStyle(s.id)}
              className={cn(
                "rounded-2xl border p-3 text-left transition",
                style === s.id ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
              )}
            >
              <span className="block text-sm font-semibold">{s.label}</span>
              <span className="text-muted-foreground block text-xs">{s.hint}</span>
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="bg-ember hover:bg-ember/90 min-h-11 text-white sm:min-h-9" disabled={disabled || busy} onClick={() => run()}>
            {busy ? <Loader2 className="animate-spin" /> : portraitUrls ? <RefreshCw /> : <Sparkles />}
            {portraitUrls ? "Gerar de novo" : "Gerar retrato"}
          </Button>
          <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={disabled || busy} onClick={() => selfieInput.current?.click()}>
            <Camera /> Com o meu rosto
          </Button>
          {portraitUrls && (
            <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={disabled || busy || kitBusy} onClick={() => void runKit()}>
              {kitBusy ? <Loader2 className="animate-spin" /> : <Smile />}
              {faceKit ? "Refazer expressões" : "Gerar expressões"}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs">
          Gasta 4 créditos de IA do dia (4 expressões); com o seu rosto, 5. Depois, as expressões do rosto (bocas, sobrancelhas, olhos)
          saem sozinhas: mais {FACE_KIT_BUDGET_UNITS}. A foto só serve de referência e é apagada logo depois.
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
