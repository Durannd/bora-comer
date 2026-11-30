"use client";

// Criador de personagem/influencer da marca (aba Personagem do Estúdio), estilo "The Sims": palco 3D ao vivo
// + painel por categorias. Grava CharacterConfig + miniatura no Convex (convex/characters.ts); um ativo por
// negócio, que a Nina usa nos Reels (gancho, PiP, CTA). Carregado sob demanda (next/dynamic, ssr:false).
import { useAction, useMutation, useQuery } from "convex/react";
import {
  Camera,
  Check,
  Laugh,
  Loader2,
  MessageCircle,
  Plus,
  ScanFace,
  Smile,
  Sparkles,
  Star,
  Trash2,
  User,
  Volume2,
  Wand2,
  Zap,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useDeferredValue, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  BASE_MODELS,
  baseModelOf,
  CLOTH_COLORS,
  COLOR_SLOTS,
  defaultConfig,
  demoConfig,
  EXPRESSIONS,
  EYE_COLORS,
  HAIR_COLORS,
  lookChanged,
  MORPHS,
  normalizeConfig,
  PARTS,
  partAllowed,
  SKIN_TONES,
  TONES,
  TTS_VOICES,
  type BaseModelKind,
  type ColorSlot,
  type Expression,
  type PartSlot,
} from "@/convex/lib/characterCatalog";
import type { CharacterAppearances, CharacterConfig, FaceKit, PortraitKey } from "@/convex/lib/contracts/character";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { AvaturnDialog } from "./avaturn-dialog";
import { PortraitPanel } from "./portrait-panel";
import type { StageFocus } from "./stage";
import type { CharacterModel } from "./rig";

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

type Category = "estilo" | "corpo" | "rosto" | "cabelo" | "roupa" | "acessorios" | "cores" | "personalidade" | "voz" | "aparicoes";
const CATEGORIES: Array<{ id: Category; label: string }> = [
  { id: "estilo", label: "Estilo" },
  { id: "corpo", label: "Corpo" },
  { id: "rosto", label: "Rosto" },
  { id: "cabelo", label: "Cabelo" },
  { id: "roupa", label: "Roupa" },
  { id: "acessorios", label: "Acessórios" },
  { id: "cores", label: "Cores" },
  { id: "personalidade", label: "Personalidade" },
  { id: "voz", label: "Voz" },
  { id: "aparicoes", label: "Aparições" },
];

function categoriesFor(kind: ReturnType<typeof baseModelOf>["kind"]): Category[] {
  if (kind === "proprio") return ["estilo", "personalidade", "voz", "aparicoes"];
  if (kind === "mascote") return ["estilo", "corpo", "rosto", "roupa", "acessorios", "cores", "personalidade", "voz", "aparicoes"];
  return CATEGORIES.map((c) => c.id);
}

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

const MASCOT_COLORS: Record<string, { pele: string; detalhe: string }> = {
  gato: { pele: "#f2a65a", detalhe: "#fff3e3" },
  cachorro: { pele: "#c99a6b", detalhe: "#f5e6d3" },
  urso: { pele: "#8a5a3b", detalhe: "#e9c9a6" },
  passaro: { pele: "#facc15", detalhe: "#fb923c" },
  coxinha: { pele: "#d98b2b", detalhe: "#fff7e6" },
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

export default function CharacterCreator({ business }: { business: Doc<"businesses"> }) {
  const rows = useQuery(api.characters.list, { businessId: business._id }) as Row[] | undefined;
  const save = useMutation(api.characters.save);
  const setActive = useMutation(api.characters.setActive);
  const remove = useMutation(api.characters.remove);
  const uploadUrl = useMutation(api.characters.generateUploadUrl);
  const analyzeSelfie = useAction(api.characters.analyzeSelfie);
  const sample = useAction(api.tts.sample);

  const [editingId, setEditingId] = useState<Id<"characters"> | null>(null);
  const [config, setConfig] = useState<CharacterConfig | null>(null);
  const [localModelUrl, setLocalModelUrl] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [category, setCategory] = useState<Category>("estilo");
  const [expression, setExpression] = useState<Expression>("neutro");
  const [focus, setFocus] = useState<StageFocus>("corpo");
  const [talking, setTalking] = useState(false);
  const [mouthRig, setMouthRig] = useState<CharacterModel["mouthRig"] | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "salvar" | "selfie" | "voz" | "avatar">(null);
  const [avaturnOpen, setAvaturnOpen] = useState(false);
  // O palco recebe a versão adiada: arrastar slider não trava a interface reconstruindo a cena a cada pixel.
  const stageConfig = useDeferredValue(config);
  // Retrato montado só na hora de salvar (fundo transparente, plano médio, pose fixa): vira a miniatura.
  const [portrait, setPortrait] = useState<{ config: CharacterConfig; modelUrl: string | null; done: (b: Blob | null) => void } | null>(null);
  const level = useRef(0);
  const talkTimer = useRef<number | undefined>(undefined);
  const selfieInput = useRef<HTMLInputElement>(null);

  // Primeira leitura: abre o ativo (ou o exemplo). Decidido uma vez, como a aba padrão do Estúdio.
  if (config === null && rows !== undefined) {
    const first = rows.find((r) => r.active) ?? rows[0];
    setConfig(first ? first.config : initialFor(business));
    setEditingId(first?._id ?? null);
  }

  const editingRow = rows?.find((r) => r._id === editingId) ?? null;
  const kind = config ? baseModelOf(config.baseModel).kind : "boneco";
  const modelUrl = kind === "proprio" ? (localModelUrl ?? editingRow?.modelUrl ?? null) : null;
  const visible = categoriesFor(kind);
  const activeCategory = visible.includes(category) ? category : "estilo";

  // Sem normalizar a cada tecla (o trim comeria o espaço do nome); o servidor normaliza ao salvar.
  const update = useCallback((fn: (c: CharacterConfig) => CharacterConfig) => {
    setConfig((c) => (c ? fn(c) : c));
    setDirty(true);
  }, []);
  const setMorph = (key: string, value: number) => update((c) => ({ ...c, morphs: { ...c.morphs, [key]: value } }));
  const setPart = (slot: PartSlot, id: string) => update((c) => ({ ...c, parts: { ...c.parts, [slot]: id } }));
  const setColor = (slot: ColorSlot, hex: string) => update((c) => ({ ...c, colors: { ...c.colors, [slot]: hex } }));

  function open(row: Row | null) {
    if (dirty && !window.confirm("Descartar as mudanças que ainda não foram salvas?")) return;
    setConfig(row ? row.config : initialFor(business));
    setEditingId(row?._id ?? null);
    setLocalModelUrl(null);
    setDirty(false);
  }

  function startNew() {
    if (dirty && !window.confirm("Descartar as mudanças que ainda não foram salvas?")) return;
    const c = defaultConfig("Novo personagem");
    c.logoText = config?.logoText;
    setConfig(c);
    setEditingId(null);
    setLocalModelUrl(null);
    setDirty(true);
    setCategory("estilo");
  }

  function sayTest(text?: string) {
    const line = text || config?.personality.bordoes.find((b) => b.trim()) || `Oi! Eu sou ${config?.name ?? "o personagem"}. Bora?`;
    setCaption(line);
    setTalking(true);
    setFocus("rosto");
    window.clearTimeout(talkTimer.current);
    talkTimer.current = window.setTimeout(
      () => {
        setTalking(false);
        setCaption(null);
      },
      Math.min(6000, 900 + line.split(/\s+/).length * 380),
    );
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
      setFocus("rosto");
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
      setConfig(normalizeConfig(next));
      setDirty(true);
      setFocus("rosto");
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

  /** Renderiza o retrato fora da tela e devolve o PNG (null se o 3D não carregar em ~15 s). */
  function capturePortrait(c: CharacterConfig): Promise<Blob | null> {
    return new Promise((resolve) => {
      let settled = false;
      const done = (b: Blob | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        setPortrait(null);
        resolve(b);
      };
      const timer = window.setTimeout(() => done(null), 15_000);
      setPortrait({ config: c, modelUrl, done });
    });
  }

  async function onSave(makeActive: boolean): Promise<Id<"characters"> | null> {
    if (!config) return null;
    setBusy("salvar");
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
      setDirty(false);
      toast.success(makeActive ? `${config.name} é o rosto da marca agora.` : "Personagem salvo.");
      return id;
    } catch (error) {
      toast.error(errorMessage(error, "Não deu para salvar agora."));
      return null;
    } finally {
      setBusy(null);
    }
  }

  if (!config || rows === undefined) {
    return (
      <div className="bg-muted h-[60dvh] animate-pulse rounded-3xl" aria-busy="true" aria-label="Carregando o criador de personagem" />
    );
  }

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

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Palco: no celular fica grudado no topo enquanto o painel rola embaixo (bottom sheet). */}
        <div className="bg-card relative overflow-hidden rounded-3xl border max-lg:sticky max-lg:top-0 max-lg:z-20 lg:sticky lg:top-4">
          <div className="h-[44dvh] min-h-[280px] lg:h-[min(680px,calc(100dvh-180px))]">
            <CharacterStage
              config={stageConfig ?? config}
              modelUrl={modelUrl}
              expression={expression}
              talking={talking}
              mouthSource={() => level.current}
              focus={focus}
              interactive
              size="fill"
              onModel={(m) => setMouthRig(m.kind === "proprio" ? (m.mouthRig ?? "nenhuma") : null)}
            />
          </div>
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
            <div className="bg-background/80 pointer-events-auto flex rounded-full p-1 shadow-sm backdrop-blur">
              {(["rosto", "corpo"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFocus(f)}
                  className={cn(
                    "min-h-9 rounded-full px-3 text-xs font-medium transition",
                    focus === f ? "bg-foreground text-background" : "text-muted-foreground",
                  )}
                  aria-pressed={focus === f}
                >
                  {f === "rosto" ? "Rosto" : "Corpo inteiro"}
                </button>
              ))}
            </div>
            <Badge variant="secondary" className="bg-background/80 pointer-events-auto backdrop-blur">
              {config.name}
            </Badge>
          </div>
          {kind === "proprio" && (mouthRig === "queixo" || mouthRig === "nenhuma") && (
            <p className="bg-background/85 text-muted-foreground pointer-events-none absolute inset-x-3 top-14 mx-auto max-w-sm rounded-xl px-3 py-2 text-center text-xs shadow-sm backdrop-blur">
              Este avatar não tem boca animável. Aqui o queixo acompanha a fala; no Reel ele fala pelos retratos de estúdio (gere em Retratos).
            </p>
          )}
          {caption && (
            <div className="pointer-events-none absolute inset-x-6 bottom-20 text-center">
              <span className="bg-foreground/85 text-background inline-block rounded-2xl px-4 py-2 text-sm font-semibold shadow-lg">
                {caption}
              </span>
            </div>
          )}
          {/* Expressões: uma linha só; no celular vira carrossel horizontal (não cobre o personagem). */}
          <div
            className="absolute inset-x-0 bottom-0 flex snap-x snap-mandatory items-center gap-1.5 overflow-x-auto p-3 [scrollbar-width:none] sm:justify-center [&::-webkit-scrollbar]:hidden"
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
                className="bg-background/85 text-foreground data-[on=true]:bg-foreground data-[on=true]:text-background min-h-9 shrink-0 snap-start rounded-full shadow-sm backdrop-blur"
                data-on={expression === e.id}
                onClick={() => setExpression(e.id)}
              >
                {e.id === "feliz" ? <Laugh /> : e.id === "surpreso" ? <Zap /> : e.id === "piscadinha" ? <Star /> : <Smile />}
                {e.label}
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

        {/* Painel */}
        <div className="bg-card flex min-w-0 flex-col rounded-3xl border">
          <div
            className="flex gap-1.5 overflow-x-auto border-b p-2 [scrollbar-width:none]"
            role="tablist"
            aria-label="Categorias do personagem"
          >
            {CATEGORIES.filter((c) => visible.includes(c.id)).map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={activeCategory === c.id}
                onClick={() => setCategory(c.id)}
                className={cn(
                  "min-h-9 shrink-0 rounded-full px-3 text-sm font-medium transition",
                  activeCategory === c.id ? "bg-ember text-white" : "text-muted-foreground hover:bg-muted",
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
          <div className="space-y-5 p-4">
            {activeCategory === "estilo" && (
              <StylePanel
                config={config}
                busy={busy}
                onBase={(id) =>
                  update((c) => {
                    const next = { ...c, baseModel: id };
                    if (id === "mascote" && baseModelOf(c.baseModel).kind !== "mascote") {
                      const mc = MASCOT_COLORS[c.parts.especie] ?? MASCOT_COLORS.gato;
                      next.colors = { ...c.colors, ...mc };
                    }
                    if (id === "boneco" && baseModelOf(c.baseModel).kind === "mascote")
                      next.colors = { ...c.colors, pele: defaultConfig().colors.pele, detalhe: defaultConfig().colors.detalhe };
                    return next;
                  })
                }
                onSpecies={(id) =>
                  update((c) => ({ ...c, parts: { ...c.parts, especie: id }, colors: { ...c.colors, ...(MASCOT_COLORS[id] ?? {}) } }))
                }
                onSelfie={() => selfieInput.current?.click()}
                onRealistic={() => setAvaturnOpen(true)}
              />
            )}
            {activeCategory === "corpo" && (
              <Sliders
                defs={MORPHS.filter((m) => m.group === "corpo")}
                values={config.morphs}
                onChange={setMorph}
              />
            )}
            {activeCategory === "rosto" && (
              <>
                {kind === "boneco" && <Options slot="formato" value={config.parts.formato} onPick={setPart} />}
                <Options slot="olhosFormato" value={config.parts.olhosFormato} onPick={setPart} />
                <Swatches label="Cor dos olhos" value={config.colors.olhos} palette={EYE_COLORS} onPick={(h) => setColor("olhos", h)} />
                {kind === "boneco" && <Options slot="sobrancelhaFormato" value={config.parts.sobrancelhaFormato} onPick={setPart} />}
                <Options slot="marcas" value={config.parts.marcas} onPick={setPart} />
                <Sliders defs={MORPHS.filter((m) => m.group === "rosto")} values={config.morphs} onChange={setMorph} />
              </>
            )}
            {activeCategory === "cabelo" && (
              <>
                <Options slot="cabelo" value={config.parts.cabelo} onPick={setPart} />
                <Swatches label="Cor do cabelo" value={config.colors.cabelo} palette={HAIR_COLORS} onPick={(h) => setColor("cabelo", h)} />
                <Options slot="barba" value={config.parts.barba} onPick={setPart} />
              </>
            )}
            {activeCategory === "roupa" && (
              <>
                <Options slot="roupa" value={config.parts.roupa} onPick={setPart} />
                <Swatches
                  label="Avental / cor da marca"
                  value={config.colors.avental}
                  palette={CLOTH_COLORS}
                  onPick={(h) => setColor("avental", h)}
                />
                <Swatches label="Camisa" value={config.colors.roupa} palette={CLOTH_COLORS} onPick={(h) => setColor("roupa", h)} />
                <label className="block space-y-1.5">
                  <span className="text-sm font-medium">Bordado da marca</span>
                  <Input
                    value={config.logoText ?? ""}
                    maxLength={18}
                    placeholder="Ex.: BORA"
                    onChange={(e) => update((c) => ({ ...c, logoText: e.target.value }))}
                  />
                  <span className="text-muted-foreground text-xs">Aparece no peito do avental, da camisa e no chapéu de chef.</span>
                </label>
              </>
            )}
            {activeCategory === "acessorios" && (
              <>
                <Options slot="chapeu" value={config.parts.chapeu} onPick={setPart} />
                <Options slot="oculos" value={config.parts.oculos} onPick={setPart} />
                <Options slot="acessorio" value={config.parts.acessorio} onPick={setPart} kind={kind === "mascote" ? "mascote" : "boneco"} />
              </>
            )}
            {activeCategory === "cores" &&
              COLOR_SLOTS.map((s) => (
                <Swatches
                  key={s.key}
                  label={s.label}
                  value={config.colors[s.key]}
                  palette={PALETTE[s.key]}
                  onPick={(h) => setColor(s.key, h)}
                />
              ))}
            {activeCategory === "personalidade" && (
              <PersonalityPanel key={editingId ?? "novo"} config={config} update={update} onTry={sayTest} />
            )}
            {activeCategory === "voz" && <VoicePanel config={config} update={update} busy={busy === "voz"} onSample={playSample} />}
            {activeCategory === "aparicoes" && (
              <div className="space-y-3">
                <p className="text-muted-foreground text-sm">
                  Onde o personagem entra nos Reels. Ele nunca ocupa mais de um terço da tela.
                </p>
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
              </div>
            )}
          </div>
          <div className="bg-card/95 sticky bottom-0 mt-auto flex max-md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))] flex-wrap items-center gap-2 rounded-b-3xl border-t p-3 backdrop-blur">
            <span className="text-muted-foreground mr-auto text-xs">
              {dirty ? "Mudanças não salvas" : editingRow?.active ? "Rosto da marca" : "Salvo"}
            </span>
            {/* No celular a barra fica acima da navegação inferior fixa (3.5rem). Já é o rosto da marca: um "Salvar" só (antes apareciam dois botões iguais). */}
            {!editingRow?.active && (
              <Button variant="outline" className="min-h-11 sm:min-h-9" disabled={busy !== null} onClick={() => onSave(false)}>
                {busy === "salvar" ? <Loader2 className="animate-spin" /> : <Check />} Salvar
              </Button>
            )}
            <Button
              className="bg-ember hover:bg-ember/90 min-h-11 text-white sm:min-h-9"
              disabled={busy !== null}
              onClick={() => onSave(true)}
            >
              {busy === "salvar" ? <Loader2 className="animate-spin" /> : <Sparkles />}{" "}
              {editingRow?.active ? "Salvar" : "Salvar e usar nos Reels"}
            </Button>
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
        // Gera a partir do que está salvo: com mudança pendente (ou personagem novo), salva antes.
        ensureSaved={async () => (!dirty && editingId ? editingId : onSave(Boolean(editingRow?.active)))}
      />

      {editingRow && (
        <div className="flex flex-wrap gap-2">
          {!editingRow.active && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActive({ characterId: editingRow._id }).catch((e) => toast.error(errorMessage(e)))}
            >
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
                setConfig(null);
                setEditingId(null);
                setDirty(false);
              } catch (e) {
                toast.error(errorMessage(e));
              }
            }}
          >
            <Trash2 /> Apagar personagem
          </Button>
        </div>
      )}

      <input
        ref={selfieInput}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => onSelfie(e.target.files?.[0])}
      />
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
    <div className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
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
              <img src={(r.portraitUrls?.neutro ?? r.thumbnailUrl)!} alt="" className="size-full object-cover object-top" />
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
      <button
        type="button"
        onClick={onNew}
        className="text-muted-foreground hover:bg-muted flex min-h-14 shrink-0 items-center gap-2 rounded-2xl border border-dashed px-4 text-sm font-medium"
      >
        <Plus className="size-4" /> Novo personagem
      </button>
    </div>
  );
}

function StylePanel({
  config,
  busy,
  onBase,
  onSpecies,
  onSelfie,
  onRealistic,
}: {
  config: CharacterConfig;
  busy: string | null;
  onBase: (id: string) => void;
  onSpecies: (id: string) => void;
  onSelfie: () => void;
  onRealistic: () => void;
}) {
  const current = baseModelOf(config.baseModel);
  return (
    <div className="space-y-5">
      <div className="grid gap-2 sm:grid-cols-2">
        {BASE_MODELS.map((b) => (
          <button
            key={b.id}
            type="button"
            onClick={() => onBase(b.id)}
            className={cn(
              "rounded-2xl border p-3 text-left transition",
              current.id === b.id ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
            )}
          >
            <span className="block text-sm font-semibold">{b.label}</span>
            <span className="text-muted-foreground block text-xs">{b.hint}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={onRealistic}
          className={cn(
            "rounded-2xl border p-3 text-left transition",
            current.kind === "proprio" ? "border-ember bg-ember/5 ring-ember/30 ring-2" : "hover:bg-muted",
          )}
        >
          <span className="block text-sm font-semibold">Avatar 3D (Avaturn)</span>
          <span className="text-muted-foreground block text-xs">Seu rosto em 3D no Avaturn (pede conta lá)</span>
        </button>
      </div>

      {current.kind === "mascote" && <Options slot="especie" value={config.parts.especie} onPick={(_, id) => onSpecies(id)} />}

      <div className="bg-muted/50 space-y-2 rounded-2xl p-4">
        <p className="text-sm font-semibold">Faça o personagem com o seu rosto</p>
        <p className="text-muted-foreground text-xs">
          A IA lê tom de pele, cabelo, barba, óculos e formato do rosto e monta o boneco estilizado. A foto é apagada logo depois.
          Quer foto realista no Reel? Em &quot;Ver como fica no Reel&quot;, escolha Foto realista e toque em Com o meu rosto.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" className="min-h-10" onClick={onSelfie} disabled={busy !== null}>
            {busy === "selfie" ? <Loader2 className="animate-spin" /> : <ScanFace />} Escanear meu rosto
          </Button>
          <Button size="sm" variant="outline" className="min-h-10" onClick={onRealistic} disabled={busy !== null}>
            {busy === "avatar" ? <Loader2 className="animate-spin" /> : <Camera />} Avatar realista
          </Button>
        </div>
      </div>
    </div>
  );
}

function Sliders({
  defs,
  values,
  onChange,
  note,
}: {
  defs: typeof MORPHS;
  values: Record<string, number>;
  onChange: (key: string, v: number) => void;
  note?: string;
}) {
  return (
    <div className="space-y-5">
      {note && <p className="text-muted-foreground text-xs">{note}</p>}
      {defs.map((d) => (
        <div key={d.key} className="space-y-2">
          <div className="flex items-baseline justify-between">
            <span className="text-sm font-medium">{d.label}</span>
            <span className="text-muted-foreground text-xs">
              {d.min} ↔ {d.max}
            </span>
          </div>
          <Slider
            value={[Math.round((values[d.key] ?? d.def) * 100)]}
            min={0}
            max={100}
            step={1}
            aria-label={d.label}
            className="py-2 [&_[data-slot=slider-thumb]]:size-5"
            onValueChange={([v]) => onChange(d.key, v / 100)}
          />
        </div>
      ))}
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
  update: (fn: (c: CharacterConfig) => CharacterConfig) => void;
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
          onChange={(e) => update((c) => ({ ...c, name: e.target.value }))}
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
          placeholder={"Bora comer?\nSaiu quentinho agora!"}
          onChange={(e) => {
            setBordoes(e.target.value);
            const list = e.target.value.split("\n");
            update((c) => ({ ...c, personality: { ...c.personality, bordoes: list } }));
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
  update: (fn: (c: CharacterConfig) => CharacterConfig) => void;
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
              onChange={(e) => update((c) => ({ ...c, voice: { kind: "gemini", voiceName: v.voiceName, stylePrompt: e.target.value } }))}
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
