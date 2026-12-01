"use client";

// Criador de personagem/influencer da marca (aba Personagem do Estúdio), passo a passo como no The Sims e no
// Animal Crossing: tipo, rosto, cabelo e acessórios, roupa e marca, voz e pronto. Palco 3D ao vivo (a câmera
// chega no rosto nos passos de rosto e cabelo e mostra o corpo na roupa), desfazer/refazer, Aleatório, comparar
// com o antes e presets "Comece por um rosto" e "Comece por um bicho". Grava CharacterConfig + miniatura no Convex
// (convex/characters.ts); um ativo por negócio, que a Nina usa nos Reels. Lógica pura em
// convex/lib/characterEditor.ts. Carregado sob demanda (next/dynamic, ssr:false).
import { imageSrc } from "@/lib/media-url";
import { useAction, useMutation, useQuery } from "convex/react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Dices,
  Eye,
  Laugh,
  Loader2,
  MessageCircle,
  Mic,
  Plus,
  Redo2,
  ScanFace,
  Scissors,
  Shapes,
  Shirt,
  Smile,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  User,
  Volume2,
  Wand2,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { buildActing } from "@/convex/lib/acting";
import {
  BROW_COLORS,
  baseModelOf,
  browColorOf,
  CLOTH_COLORS,
  defaultConfig,
  demoConfig,
  EXPRESSIONS,
  EYE_COLORS,
  HAIR_COLORS,
  lookChanged,
  normalizeConfig,
  PARTS,
  partAllowed,
  SKIN_TONES,
  SPECIES,
  speciesOf,
  TONES,
  TTS_VOICES,
  withSpecies,
  type BaseModelKind,
  type ColorSlot,
  type Expression,
  type PartSlot,
} from "@/convex/lib/characterCatalog";
import {
  applyFacePreset,
  applySpecies,
  createHistory,
  endGesture,
  FACE_PRESETS,
  nextStep,
  pushHistory,
  randomConfig,
  redo,
  sliderText,
  slidersFor,
  stepsFor,
  undo,
  type History,
  type StepId,
} from "@/convex/lib/characterEditor";
import type { CharacterAppearances, CharacterConfig, FaceKit, PortraitKey } from "@/convex/lib/contracts/character";
import { layerWeights } from "@/convex/lib/faceFrame";
import { mouthCuesFromText, shapeAtMs } from "@/convex/lib/visemes";
import { errorMessage, UserError } from "@/lib/errors";
import { nextCharacterName } from "@/lib/character-name";
import { cn } from "@/lib/utils";
import { AvaturnDialog } from "./avaturn-dialog";
import { PortraitPanel } from "./portrait-panel";
import type { CharacterModel } from "./rig";
import type { StageFocus } from "./stage";

const CharacterStage = dynamic(() => import("./stage"), {
  ssr: false,
  loading: () => <div className="text-muted-foreground grid h-full place-items-center text-sm">Acendendo o estúdio…</div>,
});
const CharacterPortrait = dynamic(() => import("./stage").then((m) => m.CharacterPortrait), { ssr: false });

/** Lado da miniatura (PNG transparente em plano médio): nítida no gancho do Reel em tela cheia. */
const PORTRAIT_SIZE = 1024;

type Row = {
  _id: Id<"characters">;
  config: CharacterConfig;
  active: boolean;
  thumbnailUrl: string | null;
  modelUrl: string | null;
  portraitUrls: Partial<Record<PortraitKey, string>> | null;
  /** (D5) Kit de rosto com os recortes em URL; ausente/null sem kit. */
  faceKit?: FaceKit | null;
};

const STEP_ICONS: Record<StepId, typeof Shapes> = { tipo: Shapes, rosto: Smile, cabelo: Scissors, roupa: Shirt, voz: Mic, pronto: CheckCircle2 };

const PALETTE: Record<ColorSlot, string[]> = {
  pele: SKIN_TONES,
  cabelo: HAIR_COLORS,
  olhos: EYE_COLORS,
  roupa: CLOTH_COLORS,
  avental: CLOTH_COLORS,
  detalhe: CLOTH_COLORS,
  calca: ["#2f3542", "#1f2937", "#3b4a6b", "#5b4636", "#e5e0d8", "#2f7d4f"],
  sapato: ["#3b2a20", "#1a1a1a", "#ffffff", "#c2410c", "#6b7280"],
  chapeu: ["#ffffff", "#1f2937", "#c2410c", "#e9a23b", "#2f7d4f", "#1d6fa5", "#e8c77a"],
  fundo: ["#fde8da", "#fef3c7", "#dcfce7", "#dbeafe", "#fce7f3", "#ede9fe", "#e7e5e4"],
};

const APPEARANCES: Array<{ key: keyof CharacterAppearances; label: string; hint: string }> = [
  { key: "gancho", label: "Gancho", hint: "Abre o Reel falando a primeira frase (até 3 s)." },
  { key: "pip", label: "Comentário no canto", hint: "Aparece pequeno no canto comentando um trecho." },
  { key: "cta", label: "Chamada final", hint: "Fecha o vídeo chamando para pedir ou visitar." },
  { key: "ninaDecide", label: "A Nina decide pelo formato", hint: "Ela liga ou desliga o personagem conforme o objetivo do post." },
];

function initialFor(business: Doc<"businesses">): CharacterConfig {
  if (business.isDemo) return demoConfig();
  const c = defaultConfig(`Mascote ${business.name}`.slice(0, 40));
  c.logoText = business.name.split(/\s+/)[0].toUpperCase().slice(0, 12);
  return c;
}

async function uploadBlob(url: string, blob: Blob, type: string): Promise<Id<"_storage">> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": type }, body: blob });
  if (!res.ok) throw new Error("upload");
  const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
  return storageId;
}

const same = (a: CharacterConfig | null, b: CharacterConfig | null) => JSON.stringify(a) === JSON.stringify(b);

/** Fala teste com a mesma lógica do Reel: letras viram formas de boca, a atuação mexe sobrancelha e olhar. */
function speechFace(text: string, start: number) {
  const durationMs = Math.min(6000, 900 + text.split(/\s+/).length * 380);
  const cues = mouthCuesFromText(text, durationMs);
  const acting = buildActing({ text, durationMs, cues });
  return {
    durationMs,
    at: (t: number) => {
      const frame = Math.round((t - start) * 30);
      if (frame < 0 || frame > (durationMs / 1000) * 30 + 6) return null;
      const w = layerWeights({
        shapeAt: (f) => (f < 0 ? "repouso" : shapeAtMs(cues, (f * 1000) / 30)),
        acting,
        frame,
        fps: 30,
        hasMouth: () => true,
        hasUpper: () => true,
        hasBlink: true,
      });
      return { mouth: w.mouth, upper: w.upper, blink: Math.max(w.blinkSemi * 0.5, w.blinkClosed) };
    },
  };
}

export default function CharacterCreator({ business }: { business: Doc<"businesses"> }) {
  const rows = useQuery(api.characters.list, { businessId: business._id }) as Row[] | undefined;
  const save = useMutation(api.characters.save);
  const setActive = useMutation(api.characters.setActive);
  const remove = useMutation(api.characters.remove);
  const uploadUrl = useMutation(api.characters.generateUploadUrl);
  const analyzeSelfie = useAction(api.characters.analyzeSelfie);
  const sample = useAction(api.tts.sample);

  const [editingId, setEditingId] = useState<Id<"characters"> | null>(null);
  // Histórico de edição (desfazer/refazer) e o "antes" (como abriu ou foi salvo por último).
  const [history, setHistory] = useState<History<CharacterConfig> | null>(null);
  const [baseline, setBaseline] = useState<CharacterConfig | null>(null);
  const config = history?.present ?? null;
  const [localModelUrl, setLocalModelUrl] = useState<string | null>(null);
  const [step, setStep] = useState<StepId>("tipo");
  const [expression, setExpression] = useState<Expression>("neutro");
  const [focusOverride, setFocusOverride] = useState<StageFocus | null>(null);
  const [comparing, setComparing] = useState(false);
  const [talk, setTalk] = useState<{ at: (t: number) => ReturnType<ReturnType<typeof speechFace>["at"]>; start: number | null } | null>(null);
  const [mouthRig, setMouthRig] = useState<CharacterModel["mouthRig"] | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "salvar" | "selfie" | "voz" | "avatar">(null);
  const [avaturnOpen, setAvaturnOpen] = useState(false);
  const seed = useRef(0);
  // Retrato montado só na hora de salvar (fundo transparente, plano médio, pose fixa): vira a miniatura.
  const [portrait, setPortrait] = useState<{ config: CharacterConfig; modelUrl: string | null; done: (b: Blob | null) => void } | null>(null);
  const level = useRef(0);
  const talkTimer = useRef<number | undefined>(undefined);
  const selfieInput = useRef<HTMLInputElement>(null);

  // Primeira leitura: abre o ativo (ou o exemplo). Decidido uma vez, como a aba padrão do Estúdio.
  if (history === null && rows !== undefined) {
    const first = rows.find((r) => r.active) ?? rows[0];
    const c = first ? first.config : initialFor(business);
    setHistory(createHistory(c));
    setBaseline(first ? c : null);
    setEditingId(first?._id ?? null);
  }

  const editingRow = rows?.find((r) => r._id === editingId) ?? null;
  const kind: BaseModelKind = config ? baseModelOf(config.baseModel).kind : "boneco";
  const noMouth = kind === "proprio" && (mouthRig === "queixo" || mouthRig === "nenhuma");
  const steps = stepsFor(kind);
  const activeStep = steps.some((s) => s.id === step) ? step : "tipo";
  const stepInfo = steps.find((s) => s.id === activeStep)!;
  const focus: StageFocus = focusOverride ?? stepInfo.focus;
  const modelUrl = kind === "proprio" ? (localModelUrl ?? editingRow?.modelUrl ?? null) : null;
  // Sem salvar ainda (personagem novo) conta como mudança: nada se perde ao trocar de personagem.
  const dirty = config !== null && (!editingId || !same(config, baseline));
  const shown = comparing && baseline ? baseline : config;
  // O palco recebe a versão adiada: arrastar slider não trava a interface reconstruindo a cena a cada pixel.
  const stageConfig = useDeferredValue(shown);

  // Sem normalizar a cada tecla (o trim comeria o espaço do nome); o servidor normaliza ao salvar.
  const update = useCallback((fn: (c: CharacterConfig) => CharacterConfig, gesture?: string) => {
    setHistory((h) => (h ? pushHistory(h, fn(h.present), gesture) : h));
  }, []);
  const settle = useCallback(() => setHistory((h) => (h ? endGesture(h) : h)), []);
  const setMorph = (key: string, value: number) => update((c) => ({ ...c, morphs: { ...c.morphs, [key]: value } }), `morph:${key}`);
  const setPart = (slot: PartSlot, id: string) => update((c) => ({ ...c, parts: { ...c.parts, [slot]: id } }));
  const setColor = (slot: ColorSlot | "sobrancelha", hex: string | undefined) =>
    update((c) => {
      const colors = { ...c.colors } as Record<string, string>;
      if (hex) colors[slot] = hex;
      else delete colors[slot];
      return { ...c, colors };
    });
  const doUndo = useCallback(() => setHistory((h) => (h ? undo(h) : h)), []);
  const doRedo = useCallback(() => setHistory((h) => (h ? redo(h) : h)), []);

  // Atalhos: Ctrl/Cmd+Z desfaz, Ctrl/Cmd+Shift+Z (ou Ctrl+Y) refaz. Fora de campos de texto.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        doUndo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        doRedo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [doUndo, doRedo]);

  // Salvar sem perder nada: fechar ou recarregar a aba com mudança pendente pede confirmação.
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  function goStep(id: StepId) {
    setStep(id);
    setFocusOverride(null);
    setComparing(false);
  }

  function open(row: Row | null) {
    if (dirty && !window.confirm("Descartar as mudanças que ainda não foram salvas?")) return;
    const c = row ? row.config : initialFor(business);
    setHistory(createHistory(c));
    setBaseline(row ? c : null);
    setEditingId(row?._id ?? null);
    setLocalModelUrl(null);
    goStep("tipo");
  }

  function startNew() {
    if (dirty && !window.confirm("Descartar as mudanças que ainda não foram salvas?")) return;
    // L10: "Novo personagem" salvo se confundia com o botão "+ Novo personagem": o padrão é "Personagem N".
    const c = defaultConfig(nextCharacterName((rows ?? []).map((r) => r.config.name)));
    c.logoText = config?.logoText;
    setHistory(createHistory(c));
    setBaseline(null);
    setEditingId(null);
    setLocalModelUrl(null);
    goStep("tipo");
  }

  function surprise() {
    if (!config) return;
    seed.current = seed.current ? (seed.current * 9301 + 49297) % 233280 : Date.now() % 233280;
    update((c) => randomConfig(normalizeConfig(c), seed.current));
  }

  function sayTest(text?: string) {
    const line = text || config?.personality.bordoes.find((b) => b.trim()) || `Oi! Eu sou ${config?.name ?? "o personagem"}. Bora?`;
    const sp = speechFace(line, 0);
    setCaption(line);
    // O relógio do palco começa na 1ª chamada (o rosto segue as formas de boca de cada letra).
    const holder: { start: number | null } = { start: null };
    setTalk({
      start: null,
      at: (t: number) => {
        if (holder.start === null) holder.start = t;
        return sp.at(t - holder.start);
      },
    });
    setFocusOverride("rosto");
    window.clearTimeout(talkTimer.current);
    talkTimer.current = window.setTimeout(() => {
      setTalk(null);
      setCaption(null);
    }, sp.durationMs + 300);
  }

  async function playSample() {
    if (!config || config.voice.kind !== "gemini") return;
    const line = config.personality.bordoes.find((b) => b.trim()) || `Oi! Eu sou ${config.name}. Bora?`;
    setBusy("voz");
    try {
      const { url } = await sample({
        businessId: business._id,
        text: line,
        voiceName: config.voice.voiceName,
        stylePrompt: config.voice.stylePrompt,
      });
      setCaption(line);
      setFocusOverride("rosto");
      await playWithLipSync(url, level, () => setCaption(null));
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para gerar a amostra agora."));
    } finally {
      setBusy(null);
    }
  }

  async function onSelfie(file: File | undefined) {
    if (!file || !config) return;
    if (!file.type.startsWith("image/")) return toast.error("Envie uma foto.");
    if (file.size > 6 * 1024 * 1024) return toast.error("Foto grande demais (até 6 MB).");
    setBusy("selfie");
    try {
      const url = await uploadUrl({ businessId: business._id, purpose: "selfie" });
      const storageId = await uploadBlob(url, file, file.type);
      const { config: next } = await analyzeSelfie({ businessId: business._id, storageId, current: { ...config, baseModel: "boneco" } });
      update(() => normalizeConfig(next));
      goStep("rosto");
      setExpression("feliz");
      toast.success("Pronto! Montei o boneco pela sua foto. Ajuste o que quiser. A foto já foi apagada.");
    } catch (error) {
      toast.error(errorMessage(error, "Não consegui ler a foto agora."));
    } finally {
      setBusy(null);
      if (selfieInput.current) selfieInput.current.value = "";
    }
  }

  async function onAvatarExport(glb: Blob) {
    setBusy("avatar");
    try {
      const url = await uploadUrl({ businessId: business._id, purpose: "modelo" });
      const storageId = await uploadBlob(url, glb, "model/gltf-binary");
      setLocalModelUrl(URL.createObjectURL(glb));
      update((c) => ({ ...c, baseModel: storageId }));
      setAvaturnOpen(false);
      toast.success("Avatar realista pronto! Salve para usar nos Reels.");
    } finally {
      setBusy(null);
    }
  }

  /** Renderiza o retrato fora da tela e devolve o PNG (null se o 3D não carregar: ~15 s; avatar Avaturn, ~40 s). */
  function capturePortrait(c: CharacterConfig): Promise<Blob | null> {
    const wait = baseModelOf(c.baseModel).kind === "proprio" ? 40_000 : 15_000;
    return new Promise((resolve) => {
      let settled = false;
      const done = (b: Blob | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        setPortrait(null);
        resolve(b);
      };
      const timer = window.setTimeout(() => done(null), wait);
      setPortrait({ config: c, modelUrl, done });
    });
  }

  async function onSave(makeActive: boolean): Promise<Id<"characters"> | null> {
    if (!config) return null;
    setBusy("salvar");
    setComparing(false);
    try {
      let thumbnailStorageId: Id<"_storage"> | undefined;
      const png = await capturePortrait(config);
      if (png) thumbnailStorageId = await uploadBlob(await uploadUrl({ businessId: business._id, purpose: "miniatura" }), png, "image/png");
      const id = await save({
        businessId: business._id,
        characterId: editingId ?? undefined,
        config,
        thumbnailStorageId,
        makeActive,
      });
      setEditingId(id);
      setBaseline(config);
      toast.success(makeActive ? `${config.name} é o rosto da marca agora.` : "Personagem salvo.");
      return id;
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para salvar agora."));
      return null;
    } finally {
      setBusy(null);
    }
  }

  /**
   * Antes do retrato: tira a foto 3D do personagem QUE ESTÁ NO PALCO, agora (mesmo sem mudança: a foto salva pode
   * ser velha), e salva junto. Sem foto, para com erro claro: o retrato nunca sai de outro personagem.
   */
  async function saveForPortrait(): Promise<{ characterId: Id<"characters">; shot: Blob }> {
    if (!config) throw new UserError("Abra um personagem primeiro.");
    const name = config.name.trim() || "o personagem";
    if (kind === "proprio" && !modelUrl) throw new UserError(`Não achei o avatar de ${name}. Crie o avatar realista de novo.`);
    setBusy("salvar");
    setComparing(false);
    try {
      const shot = await capturePortrait(config);
      if (!shot)
        throw new UserError(
          kind === "proprio"
            ? `Não consegui fotografar o avatar de ${name}: ele não carregou a tempo. Espere ele aparecer no palco e tente de novo.`
            : `Não consegui fotografar ${name}. Tente de novo.`,
        );
      const thumbnailStorageId = await uploadBlob(await uploadUrl({ businessId: business._id, purpose: "miniatura" }), shot, "image/png");
      const id = await save({
        businessId: business._id,
        characterId: editingId ?? undefined,
        config,
        thumbnailStorageId,
        makeActive: Boolean(editingRow?.active),
      });
      setEditingId(id);
      setBaseline(config);
      return { characterId: id, shot };
    } finally {
      setBusy(null);
    }
  }

  const faceAt = useMemo(() => (talk ? talk.at : undefined), [talk]);

  if (!config || rows === undefined) {
    return (
      <div className="bg-muted h-[60dvh] animate-pulse rounded-3xl" aria-busy="true" aria-label="Carregando o criador de personagem" />
    );
  }

  const stepIndex = steps.findIndex((s) => s.id === activeStep);
  const last = stepIndex === steps.length - 1;

  return (
    <div className="space-y-4">
      {portrait && (
        // Fora da tela e invisível para leitores de tela: só existe para gerar o PNG da miniatura.
        // Sem transform no pai: o canvas mede o próprio tamanho na tela (escala encolheria o PNG).
        <div aria-hidden className="pointer-events-none fixed top-0" style={{ left: -PORTRAIT_SIZE * 2, width: PORTRAIT_SIZE, height: PORTRAIT_SIZE }}>
          <CharacterPortrait
            config={portrait.config}
            modelUrl={portrait.modelUrl}
            size={PORTRAIT_SIZE}
            onShot={(c) => c.toBlob((b) => portrait.done(b), "image/png")}
            onStatus={(st) => st === "error" && portrait.done(null)}
          />
        </div>
      )}
      <SavedStrip rows={rows} editingId={editingId} dirty={dirty} onOpen={open} onNew={startNew} />

      <div className="grid items-start gap-0 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-4">
        {/* Palco: no celular fica grudado no topo e o painel sobe por baixo como uma gaveta (nunca cobre o rosto). */}
        <div className="bg-card relative overflow-hidden border max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:rounded-t-3xl max-lg:border-b-0 lg:sticky lg:top-4 lg:rounded-3xl">
          <div className="h-[40dvh] min-h-[260px] lg:h-[min(700px,calc(100dvh-180px))]">
            <CharacterStage
              config={stageConfig ?? config}
              modelUrl={modelUrl}
              expression={expression}
              talking={false}
              mouthSource={() => level.current}
              faceAt={faceAt}
              focus={focus}
              interactive
              size="fill"
              onModel={(m) => setMouthRig(m.kind === "proprio" ? (m.mouthRig ?? "nenhuma") : null)}
              // Barra de cima (~56px) e expressões embaixo (~56px, mais o aviso do avatar sem boca): o personagem
              // fica na faixa livre do meio, com a cabeça inteira à vista.
              safeArea={{ top: 56, bottom: noMouth ? 100 : 56 }}
            />
          </div>
          {/* Barra do palco: desfazer, refazer, sortear, comparar e o enquadramento. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-2 sm:p-3">
            <div className="bg-background/85 pointer-events-auto flex items-center gap-0.5 rounded-full p-1 shadow-sm backdrop-blur">
              <IconButton label="Desfazer" onClick={doUndo} disabled={!history?.past.length}>
                <Undo2 />
              </IconButton>
              <IconButton label="Refazer" onClick={doRedo} disabled={!history?.future.length}>
                <Redo2 />
              </IconButton>
              <IconButton label="Aleatório" onClick={surprise} disabled={kind === "proprio"}>
                <Dices />
              </IconButton>
              <button
                type="button"
                aria-pressed={comparing}
                disabled={!baseline || same(baseline, config)}
                onClick={() => setComparing((v) => !v)}
                className={cn(
                  "flex min-h-9 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition disabled:opacity-40",
                  comparing ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted",
                )}
              >
                <Eye className="size-4" /> {comparing ? "Vendo o antes" : "Antes"}
              </button>
            </div>
            <div className="bg-background/85 pointer-events-auto flex rounded-full p-1 shadow-sm backdrop-blur">
              {(["rosto", "corpo"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFocusOverride(f)}
                  className={cn(
                    "min-h-9 rounded-full px-3 text-xs font-medium transition",
                    focus === f ? "bg-foreground text-background" : "text-muted-foreground",
                  )}
                  aria-pressed={focus === f}
                >
                  {f === "rosto" ? "Rosto" : "Corpo"}
                </button>
              ))}
            </div>
          </div>
          {comparing && (
            <Badge className="bg-foreground/85 text-background pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 shadow">
              Como estava antes
            </Badge>
          )}
          {/* Embaixo, logo acima das expressões: em cima ele cobria a cabeça do avatar. */}
          {noMouth && (
            <p className="bg-background/85 text-muted-foreground pointer-events-none absolute inset-x-3 bottom-14 mx-auto max-w-md rounded-xl px-3 py-1.5 text-center text-xs leading-snug shadow-sm backdrop-blur">
              Este avatar veio sem boca animável: aqui o queixo acompanha a fala. No Reel ele fala pelo retrato de estúdio (lá embaixo).
            </p>
          )}
          {caption && (
            <div className={cn("pointer-events-none absolute inset-x-6 text-center", noMouth ? "bottom-28" : "bottom-16")}>
              <span className="bg-foreground/85 text-background inline-block rounded-2xl px-4 py-2 text-sm font-semibold shadow-lg">{caption}</span>
            </div>
          )}
          {/* Expressões: uma linha só; no celular vira carrossel horizontal (não cobre o personagem). */}
          <div
            className="absolute inset-x-0 bottom-0 flex snap-x snap-mandatory items-center gap-1.5 overflow-x-auto p-2 [scrollbar-width:none] max-sm:[mask-image:linear-gradient(to_right,black_88%,transparent)] sm:justify-center sm:p-3 [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label="Expressões do personagem"
          >
            {EXPRESSIONS.map((e) => (
              <Button
                key={e.id}
                type="button"
                size="sm"
                aria-pressed={expression === e.id}
                variant={expression === e.id ? "default" : "secondary"}
                aria-label={e.label}
                title={e.label}
                className="bg-background/85 text-foreground data-[on=true]:bg-foreground data-[on=true]:text-background min-h-9 shrink-0 snap-start rounded-full shadow-sm backdrop-blur max-sm:px-2.5"
                data-on={expression === e.id}
                onClick={() => setExpression(e.id)}
              >
                {e.id === "feliz" ? <Laugh /> : e.id === "surpreso" ? <Zap /> : e.id === "piscadinha" ? <Star /> : <Smile />}
                {/* No celular, só o ícone (a expressão escolhida mostra o nome): cabe tudo numa linha. */}
                <span className={cn(expression !== e.id && "max-sm:hidden")}>{e.label}</span>
              </Button>
            ))}
            <Button
              type="button"
              size="sm"
              className="bg-ember hover:bg-ember/90 min-h-9 shrink-0 snap-start rounded-full text-white shadow-sm"
              onClick={() => sayTest()}
            >
              <MessageCircle /> Fala teste
            </Button>
          </div>
        </div>

        {/* Painel em passos (no celular é a gaveta de baixo, com alça). */}
        <div className="bg-card relative z-10 flex min-w-0 flex-col border max-lg:-mt-5 max-lg:rounded-t-3xl max-lg:shadow-[0_-8px_24px_rgba(0,0,0,0.08)] lg:rounded-3xl">
          <div className="bg-muted-foreground/30 mx-auto mt-2 h-1.5 w-10 rounded-full lg:hidden" aria-hidden />
          <nav className="grid gap-1 border-b p-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Passos do personagem">
            {steps.map((s, i) => {
              const Icon = STEP_ICONS[s.id];
              const on = s.id === activeStep;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-current={on ? "step" : undefined}
                  onClick={() => goStep(s.id)}
                  aria-label={`Passo ${i + 1}: ${s.label}`}
                  className={cn(
                    "flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[11px] font-medium transition",
                    on ? "bg-ember text-white" : i < stepIndex ? "text-foreground hover:bg-muted" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  <span className={cn("grid size-7 place-items-center rounded-full", on ? "bg-white/20" : "bg-muted")}>
                    <Icon className="size-4" />
                  </span>
                  <span className="max-w-full truncate">{s.short}</span>
                </button>
              );
            })}
          </nav>
          <div className="space-y-1 px-4 pt-4">
            <p className="text-muted-foreground text-xs font-medium">
              Passo {stepIndex + 1} de {steps.length}
            </p>
            <h3 className="text-lg font-semibold">{stepInfo.label}</h3>
            <p className="text-muted-foreground text-sm">{stepInfo.hint}</p>
          </div>
          <div className="space-y-6 p-4 pb-8">
            {activeStep === "tipo" && (
              <TypeStep
                config={config}
                busy={busy}
                onBase={(id) =>
                  update((c) => {
                    if (id === "mascote") return applySpecies(c, c.parts.especie ?? "gato");
                    const next = { ...c, baseModel: id };
                    if (baseModelOf(c.baseModel).kind === "mascote")
                      next.colors = { ...c.colors, pele: defaultConfig().colors.pele, detalhe: defaultConfig().colors.detalhe };
                    return next;
                  })
                }
                onSpecies={(id) => update((c) => (baseModelOf(c.baseModel).kind === "mascote" ? withSpecies(c, id) : applySpecies(c, id)))}
                onFacePreset={(id) => update((c) => applyFacePreset(c, FACE_PRESETS.find((p) => p.id === id)!))}
                onSelfie={() => selfieInput.current?.click()}
                onRealistic={() => setAvaturnOpen(true)}
              />
            )}
            {activeStep === "rosto" && (
              <>
                {kind === "mascote" && (
                  <>
                    <Swatches label="Cor principal" value={config.colors.pele} palette={MASCOT_MAIN} onPick={(h) => setColor("pele", h)} />
                    <Swatches label="Cor do detalhe" value={config.colors.detalhe} palette={MASCOT_DETAIL} onPick={(h) => setColor("detalhe", h)} />
                  </>
                )}
                {kind === "boneco" && (
                  <Swatches label="Tom de pele" value={config.colors.pele} palette={SKIN_TONES} onPick={(h) => setColor("pele", h)} />
                )}
                {kind === "boneco" && <Options slot="formato" value={config.parts.formato} onPick={setPart} />}
                <Options slot="olhosFormato" value={config.parts.olhosFormato} onPick={setPart} />
                {kind === "boneco" && <Swatches label="Cor dos olhos" value={config.colors.olhos} palette={EYE_COLORS} onPick={(h) => setColor("olhos", h)} />}
                <Options slot="sobrancelhaFormato" value={config.parts.sobrancelhaFormato} onPick={setPart} />
                <BrowColor config={config} kind={kind} onPick={(h) => setColor("sobrancelha", h)} />
                {kind === "boneco" && <Options slot="marcas" value={config.parts.marcas} onPick={setPart} />}
                <Sliders defs={slidersFor("rosto", kind)} values={config.morphs} onChange={setMorph} onCommit={settle} />
              </>
            )}
            {activeStep === "cabelo" && (
              <>
                {kind === "boneco" && (
                  <>
                    <Options slot="cabelo" value={config.parts.cabelo} onPick={setPart} />
                    <Swatches label="Cor do cabelo" value={config.colors.cabelo} palette={HAIR_COLORS} onPick={(h) => setColor("cabelo", h)} />
                    <Options slot="barba" value={config.parts.barba} onPick={setPart} />
                  </>
                )}
                <Options slot="oculos" value={config.parts.oculos} onPick={setPart} />
                <Options slot="chapeu" value={config.parts.chapeu} onPick={setPart} />
                {config.parts.chapeu !== "nenhum" && (
                  <Swatches label="Cor do chapéu" value={config.colors.chapeu} palette={PALETTE.chapeu} onPick={(h) => setColor("chapeu", h)} />
                )}
                <Options slot="acessorio" value={config.parts.acessorio} onPick={setPart} kind={kind === "mascote" ? "mascote" : "boneco"} />
              </>
            )}
            {activeStep === "roupa" && (
              <>
                <Options slot="roupa" value={config.parts.roupa} onPick={setPart} kind={kind === "mascote" ? "mascote" : "boneco"} />
                <Swatches label="Cor da marca (avental, lenço)" value={config.colors.avental} palette={CLOTH_COLORS} onPick={(h) => setColor("avental", h)} />
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Nome bordado</span>
                  <Input
                    value={config.logoText ?? ""}
                    maxLength={18}
                    placeholder="Ex.: BORA"
                    onChange={(e) => update((c) => ({ ...c, logoText: e.target.value }), "logo")}
                    onBlur={settle}
                  />
                  <span className="text-muted-foreground text-xs">Aparece no peito do avental, da camisa e no chapéu de chef.</span>
                </label>
                {kind === "boneco" && (
                  <>
                    <Swatches label="Camisa" value={config.colors.roupa} palette={CLOTH_COLORS} onPick={(h) => setColor("roupa", h)} />
                    <Swatches label="Detalhe e bordado" value={config.colors.detalhe} palette={CLOTH_COLORS} onPick={(h) => setColor("detalhe", h)} />
                    <Swatches label="Calça" value={config.colors.calca} palette={PALETTE.calca} onPick={(h) => setColor("calca", h)} />
                    <Swatches label="Sapato" value={config.colors.sapato} palette={PALETTE.sapato} onPick={(h) => setColor("sapato", h)} />
                  </>
                )}
                <Swatches label="Fundo" value={config.colors.fundo} palette={PALETTE.fundo} onPick={(h) => setColor("fundo", h)} />
                {kind !== "proprio" && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold">Corpo</p>
                    <Sliders defs={slidersFor("corpo", kind)} values={config.morphs} onChange={setMorph} onCommit={settle} />
                  </div>
                )}
              </>
            )}
            {activeStep === "voz" && (
              <>
                <PersonalityPanel key={editingId ?? "novo"} config={config} update={update} onTry={sayTest} />
                <VoicePanel config={config} update={update} busy={busy === "voz"} onSample={playSample} />
              </>
            )}
            {activeStep === "pronto" && (
              <div className="space-y-3">
                <p className="text-muted-foreground text-sm">Onde o personagem entra nos Reels. Ele nunca ocupa mais de um terço da tela.</p>
                {APPEARANCES.map((a) => (
                  <label key={a.key} className="hover:bg-muted/60 flex min-h-11 items-start justify-between gap-3 rounded-xl border p-3">
                    <span>
                      <span className="block text-sm font-medium">{a.label}</span>
                      <span className="text-muted-foreground block text-xs">{a.hint}</span>
                    </span>
                    <Switch
                      checked={config.appearances[a.key]}
                      onCheckedChange={(v) => update((c) => ({ ...c, appearances: { ...c.appearances, [a.key]: v } }))}
                    />
                  </label>
                ))}
                <p className="text-muted-foreground text-xs">
                  Depois de salvar, gere o retrato em &quot;Retrato para os Reels&quot;, logo abaixo: é o que aparece nos vídeos.
                </p>
              </div>
            )}
          </div>
          {/* Rodapé fixo com fundo sólido (nada do conteúdo vaza por trás). */}
          <div className="bg-card sticky bottom-0 z-10 mt-auto border-t p-2.5 shadow-[0_-6px_16px_rgba(0,0,0,0.06)] max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] sm:p-3 lg:rounded-b-3xl">
            {/* L32: no celular a barra de expressões do palco cobria esta linha: lá o status vai para a fileira dos botões. */}
            <p className="text-muted-foreground mb-2 text-center text-xs max-sm:hidden" aria-live="polite">
              {dirty ? "Mudanças não salvas" : editingRow?.active ? "Salvo. É o rosto da marca" : "Tudo salvo"}
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                className="min-h-11 px-3 sm:min-h-9"
                aria-label="Voltar um passo"
                disabled={stepIndex === 0}
                onClick={() => goStep(nextStep(kind, activeStep, -1))}
              >
                <ArrowLeft /> <span className="max-sm:hidden">Voltar</span>
              </Button>
              {!last && (
                <Button variant="secondary" className="min-h-11 sm:min-h-9" onClick={() => goStep(nextStep(kind, activeStep, 1))}>
                  Próximo <ArrowRight />
                </Button>
              )}
              <span className="text-muted-foreground min-w-0 flex-1 text-center text-[11px] leading-tight sm:hidden" aria-live="polite">
                {dirty ? "Não salvo" : editingRow?.active ? "Salvo · rosto da marca" : "Tudo salvo"}
              </span>
              <span className="flex-1 max-sm:hidden" />
              {/* Já é o rosto da marca: um "Salvar" só. */}
              {!editingRow?.active && last && (
                <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={busy !== null} onClick={() => onSave(false)}>
                  {busy === "salvar" ? <Loader2 className="animate-spin" /> : <Check />} Só salvar
                </Button>
              )}
              <Button className="bg-ember hover:bg-ember/90 min-h-11 text-white sm:min-h-9" disabled={busy !== null} onClick={() => onSave(last || Boolean(editingRow?.active))}>
                {busy === "salvar" ? <Loader2 className="animate-spin" /> : <Sparkles />}
                {/* No meio dos passos, salvar não troca quem aparece nos Reels; no fim, o botão diz que troca. */}
                {editingRow?.active || !last ? "Salvar" : "Salvar e usar nos Reels"}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Sem `key`: salvar um personagem novo no meio da geração não pode remontar o painel ocupado. */}
      <PortraitPanel
        businessId={business._id}
        config={config}
        portraitUrls={editingRow && !lookChanged(editingRow.config, config) ? editingRow.portraitUrls : null}
        faceKit={editingRow && !lookChanged(editingRow.config, config) ? editingRow.faceKit : null}
        disabled={busy !== null}
        ownAvatar={kind === "proprio"}
        savedThumb={editingRow && !lookChanged(editingRow.config, config) ? editingRow.thumbnailUrl : null}
        // Gera a partir do personagem do palco: foto 3D nova e salvo antes, sempre.
        prepare={saveForPortrait}
        characterId={editingId}
        savedNeutro={editingRow?.portraitUrls?.neutro ?? null}
        savedKit={Boolean(editingRow?.faceKit)}
      />

      {editingRow && (
        <div className="flex flex-wrap gap-2">
          {!editingRow.active && (
            <Button variant="outline" size="sm" onClick={() => setActive({ characterId: editingRow._id }).catch((e) => toast.error(errorMessage(e)))}>
              <Star /> Usar este nos Reels
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={async () => {
              if (!window.confirm(`Apagar ${editingRow.config.name}?`)) return;
              try {
                await remove({ characterId: editingRow._id });
                setHistory(null);
                setBaseline(null);
                setEditingId(null);
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            <Trash2 /> Apagar personagem
          </Button>
        </div>
      )}

      <input ref={selfieInput} type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => onSelfie(e.target.files?.[0])} />
      <AvaturnDialog
        open={avaturnOpen}
        onOpenChange={setAvaturnOpen}
        onExport={async (glb) => {
          try {
            await onAvatarExport(glb);
          } catch (error) {
            toast.error(errorMessage(error, "Não deu para guardar o avatar."));
            throw error;
          }
        }}
      />
    </div>
  );
}

// ---------- passos ----------

const MASCOT_MAIN = [...new Set(SPECIES.map((s) => s.pele))].slice(0, 14);
const MASCOT_DETAIL = [...new Set(SPECIES.map((s) => s.detalhe))].slice(0, 14);

function IconButton({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="text-foreground hover:bg-muted grid size-9 place-items-center rounded-full transition disabled:opacity-35 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

function TypeStep({
  config,
  busy,
  onBase,
  onSpecies,
  onFacePreset,
  onSelfie,
  onRealistic,
}: {
  config: CharacterConfig;
  busy: string | null;
  onBase: (id: string) => void;
  onSpecies: (id: string) => void;
  onFacePreset: (id: string) => void;
  onSelfie: () => void;
  onRealistic: () => void;
}) {
  const current = baseModelOf(config.baseModel);
  const sp = speciesOf(config.parts.especie);
  const types: Array<{ id: string; label: string; hint: string; icon: string; on: boolean; go: () => void }> = [
    { id: "boneco", label: "Gente", hint: "Um boneco com a sua cara", icon: "🙂", on: current.kind === "boneco", go: () => onBase("boneco") },
    {
      id: "bicho",
      label: "Bicho",
      hint: "Cachorro, papagaio, capivara...",
      icon: "🐶",
      on: current.kind === "mascote" && sp.group === "bicho",
      go: () => (current.kind === "mascote" && sp.group === "bicho" ? undefined : onSpecies("cachorro")),
    },
    {
      id: "comida",
      label: "Comida",
      hint: "Coxinha, pizza, açaí...",
      icon: "🍕",
      on: current.kind === "mascote" && sp.group === "comida",
      go: () => (current.kind === "mascote" && sp.group === "comida" ? undefined : onSpecies("coxinha")),
    },
  ];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-2">
        {types.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={t.on}
            onClick={t.go}
            className={cn(
              "flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border p-2 text-center transition",
              t.on ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
            )}
          >
            <span className="text-3xl leading-none" aria-hidden>
              {t.icon}
            </span>
            <span className="text-sm font-semibold">{t.label}</span>
            <span className="text-muted-foreground text-[11px] leading-tight max-sm:hidden">{t.hint}</span>
          </button>
        ))}
      </div>

      {current.kind !== "mascote" && (
        <section className="space-y-2">
          <h4 className="text-sm font-semibold">Comece por um rosto</h4>
          <div className="grid grid-cols-4 gap-2">
            {FACE_PRESETS.map((p) => {
              const colors = (p.patch.colors ?? {}) as Record<string, string>;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onFacePreset(p.id)}
                  className="hover:bg-muted flex min-h-20 flex-col items-center justify-center gap-1 rounded-2xl border p-1.5 transition"
                >
                  {/* Ícone: rosto no tom de pele com o cabelo por cima. */}
                  <span
                    aria-hidden
                    className="relative size-10 overflow-hidden rounded-full border-4"
                    style={{ background: colors.pele ?? "#c68863", borderColor: colors.cabelo ?? "#2b1d16", borderBottomColor: "transparent" }}
                  />
                  <span className="text-xs font-medium">{p.label}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h4 className="text-sm font-semibold">{current.kind === "mascote" ? "Escolha o mascote" : "Comece por um bicho"}</h4>
        {(["bicho", "comida"] as const).map((g) => (
          <div key={g} className="space-y-1.5">
            <p className="text-muted-foreground text-xs font-medium">{g === "bicho" ? "Bichos" : "Comidas"}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
              {SPECIES.filter((s) => s.group === g).map((s) => {
                const on = current.kind === "mascote" && sp.id === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => onSpecies(s.id)}
                    className={cn(
                      "flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-xl border p-1 transition",
                      on ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
                    )}
                  >
                    <span className="grid size-8 place-items-center rounded-full text-xl leading-none" style={{ background: `${s.pele}33` }} aria-hidden>
                      {s.icon}
                    </span>
                    <span className="text-[11px] leading-tight font-medium">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <div className="bg-muted/50 space-y-2 rounded-2xl p-4">
        <p className="text-sm font-semibold">Faça o personagem com o seu rosto</p>
        <p className="text-muted-foreground text-xs">
          A IA lê tom de pele, cabelo, barba, óculos e formato do rosto e monta o boneco. A foto é apagada logo depois.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="min-h-10" onClick={onSelfie} disabled={busy !== null}>
            {busy === "selfie" ? <Loader2 className="animate-spin" /> : <ScanFace />} Escanear meu rosto
          </Button>
          <Button
            size="sm"
            variant={current.kind === "proprio" ? "default" : "outline"}
            className="min-h-10"
            onClick={onRealistic}
            disabled={busy !== null}
          >
            {busy === "avatar" ? <Loader2 className="animate-spin" /> : <Camera />} Avatar realista
          </Button>
        </div>
      </div>
    </div>
  );
}

function BrowColor({ config, kind, onPick }: { config: CharacterConfig; kind: BaseModelKind; onPick: (hex: string | undefined) => void }) {
  const own = config.colors.sobrancelha;
  const follows = kind === "mascote" ? "Igual ao pelo" : "Igual ao cabelo";
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Cor da sobrancelha</span>
        <button
          type="button"
          aria-pressed={!own}
          onClick={() => onPick(undefined)}
          className={cn("min-h-9 rounded-xl border px-2.5 text-xs", !own ? "border-ember bg-ember text-white" : "hover:bg-muted")}
        >
          {follows}
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {BROW_COLORS.map((hex, i) => (
          <button
            key={hex}
            type="button"
            aria-label={`Cor da sobrancelha: opção ${i + 1} de ${BROW_COLORS.length}`}
            aria-pressed={own === hex}
            onClick={() => onPick(hex)}
            className={cn("size-11 rounded-full border shadow-inner transition sm:size-9", own === hex ? "ring-ember ring-2 ring-offset-2" : "hover:scale-105")}
            style={{ background: hex }}
          />
        ))}
        <span className="text-muted-foreground self-center text-xs">Agora: {own ? "própria" : follows.toLowerCase()}</span>
        <span className="size-5 self-center rounded-full border" style={{ background: kind === "mascote" && !own ? undefined : browColorOf(config.colors) }} aria-hidden />
      </div>
    </div>
  );
}

function Sliders({
  defs,
  values,
  onChange,
  onCommit,
}: {
  defs: ReturnType<typeof slidersFor>;
  values: Record<string, number>;
  onChange: (key: string, v: number) => void;
  onCommit: () => void;
}) {
  return (
    <div className="space-y-5">
      {defs.map((d) => {
        const v = values[d.key] ?? d.def;
        const txt = sliderText(d, v);
        return (
          <div key={d.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-medium">{d.label}</span>
              <span className="text-muted-foreground text-xs tabular-nums">
                {txt.word} · {txt.value}
              </span>
            </div>
            <Slider
              value={[Math.round(v * 100)]}
              min={0}
              max={100}
              step={1}
              aria-label={d.label}
              aria-valuetext={`${txt.word}, ${txt.value}`}
              className="py-2 [&_[data-slot=slider-thumb]]:size-6"
              onValueChange={([x]) => onChange(d.key, x / 100)}
              onValueCommit={onCommit}
            />
            <div className="text-muted-foreground flex justify-between text-[11px]">
              <span>{d.min}</span>
              <span>{d.max}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ---------- partes do painel ----------

function SavedStrip({
  rows,
  editingId,
  dirty,
  onOpen,
  onNew,
}: {
  rows: Row[];
  editingId: Id<"characters"> | null;
  dirty: boolean;
  onOpen: (r: Row) => void;
  onNew: () => void;
}) {
  return (
    // L10: o "+" fica fora da rolagem (nunca cortado no celular) e tem visual de ação, não de card salvo.
    <div className="flex items-center gap-2">
      <div className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto pb-1 [mask-image:linear-gradient(to_right,black_calc(100%-24px),transparent)] [scrollbar-width:thin]">
      {rows.map((r) => (
        <button
          key={r._id}
          type="button"
          onClick={() => onOpen(r)}
          className={cn(
            "bg-card flex min-h-14 shrink-0 items-center gap-2 rounded-2xl border py-1.5 pr-3 pl-1.5 text-left transition",
            r._id === editingId ? "border-ember ring-ember/30 ring-2" : "hover:bg-muted",
          )}
        >
          <span className="grid size-11 place-items-center overflow-hidden rounded-xl" style={{ background: r.config.colors.fundo }}>
            {(r.portraitUrls?.neutro ?? r.thumbnailUrl) ? (
              // eslint-disable-next-line @next/next/no-img-element -- retrato/miniatura do storage do Convex
              <img src={imageSrc((r.portraitUrls?.neutro ?? r.thumbnailUrl)!)} alt="" className="size-full object-cover object-top" />
            ) : (
              <User className="size-5 opacity-60" />
            )}
          </span>
          <span className="min-w-0">
            <span className="block max-w-36 truncate text-sm font-medium">
              {r.config.name}
              {r._id === editingId && dirty ? " •" : ""}
            </span>
            {r.active ? (
              <span className="text-ember text-xs font-semibold">Nos Reels</span>
            ) : (
              <span className="text-muted-foreground text-xs">Guardado</span>
            )}
          </span>
        </button>
      ))}
      </div>
      <button
        type="button"
        onClick={onNew}
        className="bg-ember-soft text-ember hover:bg-ember/15 focus-visible:ring-ember/50 mb-1 flex min-h-14 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold outline-none focus-visible:ring-2 max-sm:min-w-14 max-sm:justify-center max-sm:px-0"
      >
        <Plus className="size-5" aria-hidden="true" /> <span className="max-sm:sr-only">Criar outro</span>
        <span className="sr-only"> personagem</span>
      </button>
    </div>
  );
}

function Options({
  slot,
  value,
  onPick,
  kind,
}: {
  slot: PartSlot;
  value: string;
  onPick: (slot: PartSlot, id: string) => void;
  /** Esconde peças que não existem neste modelo (ex.: lápis na orelha no mascote). */
  kind?: BaseModelKind;
}) {
  const options = PARTS[slot].options.filter((o) => !kind || partAllowed(slot, o.id, kind));
  // Valor salvo que não vale neste modelo aparece como o padrão (é o que o palco desenha).
  const shown = options.some((o) => o.id === value) ? value : PARTS[slot].options[0].id;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-sm font-medium">{PARTS[slot].label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={shown === o.id}
            onClick={() => onPick(slot, o.id)}
            className={cn(
              "min-h-10 rounded-xl border px-3 text-sm transition",
              shown === o.id ? "border-ember bg-ember text-white" : "hover:bg-muted",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Swatches({ label, value, palette, onPick }: { label: string; value: string; palette: string[]; onPick: (hex: string) => void }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{label}</span>
        <label className="text-muted-foreground flex cursor-pointer items-center gap-1.5 text-xs">
          Cor livre
          <input
            type="color"
            value={value}
            onChange={(e) => onPick(e.target.value)}
            className="size-7 cursor-pointer rounded-md border-0 bg-transparent p-0"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {palette.map((hex, i) => (
          <button
            key={hex}
            type="button"
            // Leitor de tela não diz nada útil com "#e2aa84": vai a posição na paleta.
            aria-label={`${label}: opção ${i + 1} de ${palette.length}`}
            aria-pressed={value === hex}
            onClick={() => onPick(hex)}
            className={cn(
              "size-11 rounded-full border shadow-inner transition sm:size-9",
              value === hex ? "ring-ember ring-2 ring-offset-2" : "hover:scale-105",
            )}
            style={{ background: hex }}
          />
        ))}
      </div>
    </div>
  );
}

function PersonalityPanel({
  config,
  update,
  onTry,
}: {
  config: CharacterConfig;
  update: (fn: (c: CharacterConfig) => CharacterConfig, gesture?: string) => void;
  onTry: (text?: string) => void;
}) {
  const [bordoes, setBordoes] = useState(config.personality.bordoes.join("\n"));
  return (
    <div className="space-y-5">
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Nome</span>
        <Input
          value={config.name}
          maxLength={40}
          onChange={(e) => update((c) => ({ ...c, name: e.target.value }), "nome")}
          placeholder="Ex.: Seu Zé, Bora, Dona Cida"
        />
      </label>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Tom</legend>
        <div className="flex flex-wrap gap-1.5">
          {TONES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={config.personality.tom === t}
              onClick={() => update((c) => ({ ...c, personality: { ...c.personality, tom: t } }))}
              className={cn(
                "min-h-10 rounded-xl border px-3 text-sm capitalize",
                config.personality.tom === t ? "border-ember bg-ember text-white" : "hover:bg-muted",
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block space-y-1.5">
        <span className="text-sm font-medium">Bordões (um por linha)</span>
        <Textarea
          rows={4}
          value={bordoes}
          placeholder={"Ex.: Bora?\nFeito com carinho pra você!"}
          onChange={(e) => {
            setBordoes(e.target.value);
            const list = e.target.value.split("\n");
            update((c) => ({ ...c, personality: { ...c.personality, bordoes: list } }), "bordoes");
          }}
        />
        <span className="text-muted-foreground text-xs">A Nina usa os bordões nos ganchos e nas chamadas dos Reels.</span>
      </label>
      {config.personality.bordoes.some((b) => b.trim()) && (
        <div className="flex flex-wrap gap-1.5">
          {[...new Set(config.personality.bordoes.map((b) => b.trim()).filter(Boolean))].map((b) => (
            <Button key={b} size="sm" variant="secondary" className="min-h-9" onClick={() => onTry(b)}>
              <Wand2 /> {b}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function VoicePanel({
  config,
  update,
  busy,
  onSample,
}: {
  config: CharacterConfig;
  update: (fn: (c: CharacterConfig) => CharacterConfig, gesture?: string) => void;
  busy: boolean;
  onSample: () => void;
}) {
  const v = config.voice;
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => update((c) => ({ ...c, voice: { kind: "nenhuma" } }))}
          className={cn(
            "rounded-2xl border p-3 text-left",
            v.kind === "nenhuma" ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
          )}
        >
          <span className="block text-sm font-semibold">Sem voz (legenda)</span>
          <span className="text-muted-foreground block text-xs">A fala aparece escrita, palavra por palavra.</span>
        </button>
        <button
          type="button"
          onClick={() =>
            update((c) => ({ ...c, voice: c.voice.kind === "gemini" ? c.voice : { kind: "gemini", voiceName: TTS_VOICES[0].name } }))
          }
          className={cn(
            "rounded-2xl border p-3 text-left",
            v.kind === "gemini" ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
          )}
        >
          <span className="block text-sm font-semibold">Voz com IA</span>
          <span className="text-muted-foreground block text-xs">Gemini fala em português, com o jeito que você descrever.</span>
        </button>
      </div>
      {v.kind === "gemini" && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {TTS_VOICES.map((tv) => (
              <button
                key={tv.name}
                type="button"
                aria-pressed={v.voiceName === tv.name}
                onClick={() => update((c) => ({ ...c, voice: { kind: "gemini", voiceName: tv.name, stylePrompt: v.stylePrompt } }))}
                className={cn(
                  "rounded-xl border p-2.5 text-left",
                  v.voiceName === tv.name ? "border-ember bg-ember text-white" : "hover:bg-muted",
                )}
              >
                <span className="block text-sm font-semibold">{tv.label}</span>
                <span className={cn("block text-xs", v.voiceName === tv.name ? "text-white/85" : "text-muted-foreground")}>{tv.hint}</span>
              </button>
            ))}
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Jeito de falar</span>
            <Input
              value={v.stylePrompt ?? ""}
              maxLength={120}
              placeholder="animado e caloroso, como quem chama no balcão"
              onChange={(e) => update((c) => ({ ...c, voice: { kind: "gemini", voiceName: v.voiceName, stylePrompt: e.target.value } }), "jeito")}
            />
          </label>
          <Button onClick={onSample} disabled={busy} className="min-h-11 sm:min-h-9">
            {busy ? <Loader2 className="animate-spin" /> : <Volume2 />} Ouvir amostra
          </Button>
          <p className="text-muted-foreground text-xs">Cada amostra usa 1 unidade do limite diário.</p>
        </>
      )}
    </div>
  );
}

// ---------- áudio com a boca acompanhando ----------

/** Toca o WAV e escreve o volume (0..1) em `level` a cada frame; sem CORS/WebAudio, toca e a boca "fala" sozinha. */
async function playWithLipSync(url: string, level: { current: number }, onEnd: () => void) {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  try {
    if (!Ctx) throw new Error("sem WebAudio");
    const data = await (await fetch(url)).arrayBuffer();
    const ctx = new Ctx();
    const buffer = await ctx.decodeAudioData(data);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    analyser.connect(ctx.destination);
    const samples = new Uint8Array(analyser.fftSize);
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      level.current = Math.min(1, Math.sqrt(sum / samples.length) * 5);
      raf = requestAnimationFrame(tick);
    };
    await new Promise<void>((resolve) => {
      src.onended = () => resolve();
      src.start();
      tick();
    });
    cancelAnimationFrame(raf);
    level.current = 0;
    await ctx.close();
  } catch {
    const audio = new Audio(url);
    let raf = 0;
    const start = performance.now();
    const tick = () => {
      const t = (performance.now() - start) / 1000;
      level.current = Math.abs(Math.sin(t * 10.5)) * 0.8;
      raf = requestAnimationFrame(tick);
    };
    tick();
    await audio.play().catch(() => undefined);
    await new Promise<void>((resolve) => {
      audio.onended = () => resolve();
      audio.onerror = () => resolve();
    });
    cancelAnimationFrame(raf);
    level.current = 0;
  } finally {
    onEnd();
  }
}
