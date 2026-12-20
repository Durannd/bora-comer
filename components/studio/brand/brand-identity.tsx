"use client";

// Estúdio → Identidade da Casa: logo (com paleta extraída), cores com contraste checado, par de fontes,
// estilo de foto, tom, faça/não faça, elementos, referências e os temas de carrossel. Prévia ao vivo com
// fotos reais da biblioteca. "Sugerir pelo meu Instagram" monta uma sugestão; sem Instagram (ou com perfil
// fraco) a tela vai perguntando. Sugestão só vale nos posts depois de "Usar nos posts" (confirmada).
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Check, CircleAlert, Eye, ImagePlus, AtSign, Link2, Loader2, Plus, RotateCcw, RotateCw, Sparkles, Trash2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import {
  applyThemeToSlides,
  colorsFromPalette,
  contrastLevel,
  contrastRatio,
  extractPalette,
  FONT_PAIRS,
  fontPairOf,
  fullColors,
  isHex,
  kitMissing,
  logoAverageColor,
  logoHidesOn,
  PHOTO_STYLE_HINTS,
  themesFromKit,
  type Swatch,
} from "@/convex/lib/brandKit";
import type { BrandColors, BrandKit, CarouselTheme } from "@/convex/lib/contracts/brand";
import { LOGO_MIN_SIDE } from "@/convex/lib/imageSniff";
import { deriveStyledSlides } from "@/convex/lib/looks";
import { useCan } from "@/hooks/use-business";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { SlideThumb } from "../slide-canvas";
import { brandFamily, ensureBrandFonts } from "./fonts";

type Draft = {
  colors: Required<BrandColors>;
  fonts: { heading: string; body: string };
  photoStyle: string;
  voice: string;
  dos: string[];
  donts: string[];
  motifs: string[];
  defaultThemeId?: string;
};

const COLOR_FIELDS: Array<{ key: keyof BrandColors; label: string; hint: string }> = [
  { key: "primary", label: "Principal", hint: "A cor que mais lembra a casa" },
  { key: "secondary", label: "Secundária", hint: "Combina com a principal" },
  { key: "accent", label: "Destaque", hint: "Selos, setas e detalhes" },
  { key: "background", label: "Fundo", hint: "Papel dos slides claros" },
  { key: "text", label: "Texto", hint: "Letras sobre o fundo" },
];
const MOTIF_HINTS = ["Selo de feito à mão", "Padrão de azulejo", "Ícone da casa", "Textura de papel kraft", "Carimbo com a data"];
const TAP = "max-sm:min-h-11";

function draftOf(kit: BrandKit | null | undefined): Draft {
  return {
    colors: fullColors(kit?.colors),
    fonts: { heading: fontPairOf(kit?.fonts).heading, body: fontPairOf(kit?.fonts).body },
    photoStyle: kit?.photoStyle ?? "",
    voice: kit?.voice ?? "",
    dos: kit?.dos ?? [],
    donts: kit?.donts ?? [],
    motifs: kit?.motifs ?? [],
    defaultThemeId: kit?.defaultThemeId,
  };
}

/** Sugestão (demo: só na tela) por cima do rascunho, campo a campo. */
function mergeSuggestion(d: Draft, s: Partial<BrandKit>): Draft {
  return {
    ...d,
    ...(s.colors && { colors: fullColors(s.colors) }),
    ...(s.fonts && { fonts: { heading: fontPairOf(s.fonts).heading, body: fontPairOf(s.fonts).body } }),
    ...(s.photoStyle && { photoStyle: s.photoStyle }),
    ...(s.voice && { voice: s.voice }),
    ...(s.dos?.length && { dos: s.dos }),
    ...(s.donts?.length && { donts: s.donts }),
    ...(s.motifs?.length && { motifs: s.motifs }),
  };
}

/** Paleta da imagem (64 px de lado, no navegador) e o tamanho real (aviso de logo pequena). */
async function paletteOf(file: Blob): Promise<{ swatches: Swatch[]; width: number; height: number; average?: string | null }> {
  const bitmap = await createImageBitmap(file);
  const side = 64;
  const canvas = document.createElement("canvas");
  canvas.width = side;
  canvas.height = side;
  const g = canvas.getContext("2d");
  const size = { width: bitmap.width, height: bitmap.height };
  if (!g) return { swatches: [], ...size };
  g.drawImage(bitmap, 0, 0, side, side);
  bitmap.close();
  const data = g.getImageData(0, 0, side, side).data;
  return { swatches: extractPalette(data), average: logoAverageColor(data), ...size };
}

/** Fundos dos temas escuros (Noite e afins): logo escura some neles (QA N-07). */
const DARK_BACKGROUNDS = ["#15131B", "#1F1A17", "#0E0C12"];
const DARK_LOGO_WARNING =
  "Sua logo é escura e sumiria nos temas de fundo escuro. Nesses temas ela vai numa plaquinha clara automática. Se tiver uma versão clara ou um PNG sem fundo, fica ainda melhor.";

const withoutKey = <T,>(o: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));

const smallLogoWarning = (w: number, h: number) =>
  `A logo é pequena (${Math.min(w, h)} px) e pode sair borrada na capa e no Reel. Se tiver, mande uma com pelo menos ${LOGO_MIN_SIDE} px.`;

export function BrandIdentity({ business }: { business: Doc<"businesses"> }) {
  const data = useQuery(api.brand.get, { businessId: business._id });
  if (data === undefined)
    return (
      <div className="grid gap-4 lg:grid-cols-[1fr_380px]" aria-busy="true">
        <Skeleton className="h-96 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  if (data === null) return null;
  return <Editor business={business} data={data} />;
}

type BrandData = NonNullable<FunctionReturnType<typeof api.brand.get>>;

function Editor({ business, data }: { business: Doc<"businesses">; data: BrandData }) {
  const kit = data.kit;
  const canEdit = useCan("negocio_editar");
  const save = useMutation(api.brand.save);
  const [draft, setDraft] = useState<Draft>(() => draftOf(kit));
  // Identidade salva em outro lugar (logo, sugestão, Assistente): o que o dono não mexeu acompanha.
  const [base, setBase] = useState<Draft>(() => draftOf(kit));
  const [seen, setSeen] = useState(kit?.updatedAt ?? 0);
  // Depois de salvar: o servidor normaliza (espaços, contraste): o rascunho vira o que ficou salvo.
  const [savedByMe, setSavedByMe] = useState(false);
  if ((kit?.updatedAt ?? 0) !== seen) {
    const next = draftOf(kit);
    if (savedByMe) {
      setSavedByMe(false);
      setSeen(kit?.updatedAt ?? 0);
      setBase(next);
      setDraft(next);
    } else {
    const merged = { ...draft } as Record<keyof Draft, unknown>;
    for (const k of Object.keys(next) as Array<keyof Draft>) if (JSON.stringify(draft[k]) === JSON.stringify(base[k])) merged[k] = next[k];
    setSeen(kit?.updatedAt ?? 0);
    setBase(next);
    setDraft(merged as Draft);
    }
  }
  const [busy, setBusy] = useState<null | "save" | "ig" | "reset">(null);
  const [igNote, setIgNote] = useState<{ text: string; weak: boolean; failed?: boolean } | null>(null);
  const suggest = useAction(api.brand.suggestFromInstagram);
  const resetKit = useMutation(api.brand.reset);
  // S-11: na demo (casa compartilhada por todos os visitantes) tudo é prévia nesta tela; nada é salvo.
  const previewOnly = Boolean(business.isDemo);
  const [localThemes, setLocalThemes] = useState<CarouselTheme[]>([]);
  const [localLogo, setLocalLogo] = useState<string | null>(null);
  // Remonta o editor de cores (limpa o que foi digitado à mão) ao descartar.
  const [colorsKey, setColorsKey] = useState(0);
  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const patch = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  useEffect(() => {
    // Prévia dos 4 pares de fontes (só nesta aba).
    for (const p of FONT_PAIRS) void ensureBrandFonts({ heading: p.heading, body: p.body });
  }, []);

  async function persist(confirmed: boolean) {
    if (previewOnly) return;
    setBusy("save");
    setSavedByMe(true);
    try {
      await save({ businessId: business._id, ...draft, confirmed });
      toast.success(confirmed ? "Identidade confirmada. Os próximos posts saem com ela." : "Rascunho salvo.");
    } catch (error) {
      setSavedByMe(false);
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function fromInstagram() {
    if (dirty && !confirm("Você tem mudanças não salvas. A sugestão do Instagram vai por cima delas. Continuar?")) return;
    setBusy("ig");
    try {
      const r = await suggest({ businessId: business._id });
      setIgNote({ text: r.message, weak: r.weak || !r.ok, failed: r.failed });
      // Demo: a sugestão volta só para a tela e entra no rascunho (nada é gravado).
      if (r.preview) setDraft((d) => mergeSuggestion(d, r.preview!));
      if (r.ok) toast.success("Sugestão pronta. Revise abaixo.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  async function backToDefault() {
    if (!confirm("Voltar ao padrão? A identidade inteira sai (logo, cores, fontes, regras, referências e temas gerados) e os próximos posts usam as cores do app.")) return;
    if (previewOnly) {
      setDraft(draftOf(null));
      setLocalThemes([]);
      setLocalLogo(null);
      return;
    }
    setBusy("reset");
    setSavedByMe(true);
    try {
      await resetKit({ businessId: business._id });
      setDraft(draftOf(null));
      setBase(draftOf(null));
      setIgNote(null);
      toast.success("Pronto: voltou ao padrão do app.");
    } catch (error) {
      setSavedByMe(false);
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  }

  const draftKit: BrandKit = useMemo(
    () => ({
      ...(kit ?? {}),
      ...draft,
      ...(localThemes.length && { carouselThemes: [...(kit?.carouselThemes ?? []), ...localThemes] }),
      updatedAt: kit?.updatedAt ?? 0,
      confirmed: true,
    }),
    [kit, draft, localThemes],
  );
  const missing = kitMissing({ ...draftKit, colors: kit?.colors || dirty ? draft.colors : undefined });
  const status: "vazia" | "sugestao" | "confirmada" = !kit ? "vazia" : kit.confirmed ? "confirmada" : "sugestao";

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        {previewOnly && canEdit && (
          <p className="bg-mustard/15 flex items-start gap-2 rounded-2xl border p-3 text-sm" role="note">
            <Eye className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Modo prévia da demonstração.</strong> Mexa à vontade: cores, fontes, logo, sugestão pelo Instagram e temas aparecem na prévia, mas nada é salvo para
              os outros visitantes.
            </span>
          </p>
        )}

        <StatusCard
          status={status}
          source={kit?.source}
          instagram={data.instagram}
          canEdit={canEdit}
          busy={busy}
          missing={missing}
          note={igNote}
          onInstagram={fromInstagram}
        />

        <div className="lg:hidden">
          <Preview business={business} kit={draftKit} themeId={draft.defaultThemeId} />
        </div>

        <LogoSection
          business={business}
          kit={kit}
          canEdit={canEdit}
          previewOnly={previewOnly}
          localLogo={localLogo}
          onLocalLogo={setLocalLogo}
          onColors={(colors) => patch({ colors })}
        />

        <Section id="cores" title="Cores da casa" hint="Toque na cor para trocar. Conferimos se o texto fica fácil de ler.">
          <ColorsEditor key={colorsKey} colors={draft.colors} disabled={!canEdit} onChange={(colors) => patch({ colors })} />
        </Section>

        <Section id="fontes" title="Fontes" hint="Uma para títulos e outra para o texto. Valem no carrossel e no Reel.">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Par de fontes">
            {FONT_PAIRS.map((p) => {
              const on = draft.fonts.heading === p.heading && draft.fonts.body === p.body;
              return (
                <button
                  key={p.id}
                  role="radio"
                  aria-checked={on}
                  disabled={!canEdit}
                  onClick={() => patch({ fonts: { heading: p.heading, body: p.body } })}
                  className={cn(
                    "rounded-xl border p-3 text-left transition-colors",
                    on ? "border-foreground bg-foreground/5 ring-foreground ring-1" : "hover:bg-muted",
                  )}
                >
                  <span className="block text-2xl leading-tight" style={{ fontFamily: brandFamily(p.heading, "heading"), fontWeight: 700 }}>
                    {business.name}
                  </span>
                  <span className="text-muted-foreground mt-1 block text-sm" style={{ fontFamily: brandFamily(p.body, "body") }}>
                    {p.label}: {p.hint.toLowerCase()}.
                  </span>
                </button>
              );
            })}
          </div>
        </Section>

        <Section id="foto" title="Estilo das fotos" hint="Como são as fotos da casa? A Nina escolhe as mídias que combinam com isso.">
          <Textarea
            value={draft.photoStyle}
            disabled={!canEdit}
            maxLength={300}
            placeholder="Ex.: luz natural de janela, close no prato, fundo de madeira"
            onChange={(e) => patch({ photoStyle: e.target.value })}
          />
          <Chips
            options={PHOTO_STYLE_HINTS.filter((h) => !draft.photoStyle.toLowerCase().includes(h.toLowerCase()))}
            disabled={!canEdit}
            onPick={(h) => patch({ photoStyle: draft.photoStyle.trim() ? `${draft.photoStyle.trim().replace(/[.;,]$/, "")}; ${h.toLowerCase()}` : h })}
          />
        </Section>

        <Section id="voz" title="Tom e regras" hint="Como a casa fala e o que nunca pode aparecer.">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">Tom de voz</span>
            <Textarea
              value={draft.voice}
              disabled={!canEdit}
              maxLength={300}
              placeholder="Ex.: fala como vizinho, com bom humor, sem gíria demais"
              onChange={(e) => patch({ voice: e.target.value })}
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <ListEditor label="Faça" placeholder="Ex.: mostrar o prato de perto" items={draft.dos} disabled={!canEdit} onChange={(dos) => patch({ dos })} tone="faca" />
            <ListEditor label="Não faça" placeholder="Ex.: fundo bagunçado" items={draft.donts} disabled={!canEdit} onChange={(donts) => patch({ donts })} tone="nao" />
          </div>
        </Section>

        <Section id="elementos" title="Elementos da casa" hint="Selos, padrões e ícones que se repetem nos posts.">
          <ListEditor label="Elementos" placeholder="Ex.: selo de feito à mão" items={draft.motifs} disabled={!canEdit} onChange={(motifs) => patch({ motifs })} />
          <Chips options={MOTIF_HINTS.filter((m) => !draft.motifs.includes(m))} disabled={!canEdit} onPick={(m) => patch({ motifs: [...draft.motifs, m].slice(0, 6) })} />
        </Section>

        <ReferencesSection business={business} data={data} canEdit={canEdit && !previewOnly} />

        <ThemesSection
          business={business}
          kit={draftKit}
          saved={draftKit.carouselThemes ?? []}
          canEdit={canEdit}
          value={draft.defaultThemeId}
          onPick={(defaultThemeId) => patch({ defaultThemeId })}
          draft={{ colors: draft.colors, fonts: draft.fonts }}
          previewOnly={previewOnly}
          onLocalTheme={(t) => setLocalThemes((list) => [...list, t])}
          onLocalRemove={(id) => setLocalThemes((list) => list.filter((t) => t.id !== id))}
        />

        {canEdit && (
          <div className="bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t px-1 py-3 backdrop-blur max-md:bottom-16">
            <p className="text-muted-foreground mr-auto text-sm">
              {previewOnly
                ? "Prévia da demonstração: nada é salvo."
                : dirty
                  ? "Você tem mudanças não salvas."
                  : status === "confirmada"
                    ? "Tudo salvo e em uso nos posts."
                    : "Revise e confirme para usar nos posts."}
            </p>
            {(kit || dirty || localThemes.length > 0) && (
              <Button variant="ghost" className={TAP} disabled={busy !== null} onClick={backToDefault}>
                {busy === "reset" ? <Loader2 className="animate-spin" /> : <RotateCcw />} Voltar ao padrão
              </Button>
            )}
            {dirty && (
              <Button
                variant="outline"
                className={TAP}
                disabled={busy !== null}
                onClick={() => {
                  setDraft(draftOf(kit));
                  setColorsKey((n) => n + 1);
                }}
              >
                Descartar
              </Button>
            )}
            {!previewOnly && (dirty || status !== "confirmada") && (
              <Button className={cn("bg-basil hover:bg-basil/90 text-white", TAP)} disabled={busy !== null} onClick={() => persist(true)}>
                {busy === "save" ? <Loader2 className="animate-spin" /> : <Check />} Usar nos posts
              </Button>
            )}
          </div>
        )}
      </div>

      <aside className="sticky top-4 hidden lg:block">
        <Preview business={business} kit={draftKit} themeId={draft.defaultThemeId} />
      </aside>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={`identidade-${id}`} aria-labelledby={`identidade-${id}-t`} className="bg-card scroll-mt-24 space-y-3 rounded-2xl border p-4 sm:p-5">
      <div>
        <h2 id={`identidade-${id}-t`} className="font-display text-lg leading-tight">
          {title}
        </h2>
        {hint && <p className="text-muted-foreground mt-0.5 text-sm">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const STEP_LABEL: Record<ReturnType<typeof kitMissing>[number], { label: string; anchor: string }> = {
  logo: { label: "Envie a logo", anchor: "logo" },
  cores: { label: "Confirme as cores", anchor: "cores" },
  fontes: { label: "Escolha as fontes", anchor: "fontes" },
  foto: { label: "Conte como são as fotos", anchor: "foto" },
  voz: { label: "Diga o tom da casa", anchor: "voz" },
};

const SOURCE_LABEL: Partial<Record<NonNullable<BrandKit["source"]>, string>> = { instagram: "pelo Instagram", logo: "pela logo", site: "pelo site", material: "pela foto" };

function StatusCard({
  status,
  source,
  instagram,
  canEdit,
  busy,
  missing,
  note,
  onInstagram,
}: {
  status: "vazia" | "sugestao" | "confirmada";
  source?: BrandKit["source"];
  instagram: boolean;
  canEdit: boolean;
  busy: null | "save" | "ig" | "reset";
  missing: ReturnType<typeof kitMissing>;
  note: { text: string; weak: boolean; failed?: boolean } | null;
  onInstagram: () => void;
}) {
  const go = (anchor: string) => document.getElementById(`identidade-${anchor}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  return (
    <div className="bg-card space-y-3 rounded-2xl border p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        {status === "confirmada" ? (
          <Badge className="bg-basil text-white">
            <Check /> Confirmada
          </Badge>
        ) : status === "sugestao" ? (
          <Badge className="bg-mustard text-stone-900">
            <Sparkles /> Sugestão {SOURCE_LABEL[source ?? "manual"] ?? ""}
          </Badge>
        ) : (
          <Badge variant="outline">Ainda não montada</Badge>
        )}
        <p className="text-sm">
          {status === "confirmada"
            ? "Todo post novo sai com estas cores, fontes e logo. A Nina e o Assistente seguem o tom e as regras."
            : status === "sugestao"
              ? "Revise o que achamos e toque em Usar nos posts. Até lá, nada muda nos posts."
              : "Sem identidade, os posts usam as cores padrão do app. Vamos montar a da sua casa?"}
        </p>
      </div>
      {canEdit && instagram && (
        <Button variant={status === "vazia" ? "default" : "outline"} className={cn(status === "vazia" && "bg-ember hover:bg-ember/90 text-white", TAP)} disabled={busy !== null} onClick={onInstagram}>
          {busy === "ig" ? <Loader2 className="animate-spin" /> : <AtSign />} {busy === "ig" ? "Olhando seu Instagram…" : "Sugerir pelo meu Instagram"}
        </Button>
      )}
      {note && (
        <div className={cn("space-y-2 rounded-lg p-2.5 text-sm", note.weak ? "bg-mustard/15" : "bg-basil/10")} role="status">
          <p className="flex items-start gap-2">
            {note.weak ? <CircleAlert className="mt-0.5 size-4 shrink-0" /> : <Check className="mt-0.5 size-4 shrink-0" />}
            {note.text}
          </p>
          {/* S-08: falhou? Caminho guiado: tentar de novo ou montar pela logo (sempre funciona, sem IA). */}
          {note.failed && canEdit && (
            <div className="flex flex-wrap gap-2 pl-6">
              <Button size="sm" variant="outline" className={TAP} disabled={busy !== null} onClick={onInstagram}>
                <RotateCw /> Tentar de novo
              </Button>
              <Button size="sm" variant="ghost" className={TAP} onClick={() => go("logo")}>
                <Upload /> Montar pela logo
              </Button>
            </div>
          )}
        </div>
      )}
      {missing.length > 0 && (status !== "confirmada" || note?.weak) && (
        <div className="space-y-1.5">
          <p className="text-muted-foreground text-xs font-medium">
            {instagram && status === "vazia" ? "Ou monte você mesmo, em poucos passos:" : "Falta pouco. Me conte:"}
          </p>
          <ol className="flex flex-wrap gap-1.5">
            {missing.map((m, i) => (
              <li key={m}>
                <button onClick={() => go(STEP_LABEL[m].anchor)} className={cn("hover:bg-muted rounded-full border px-3 py-1 text-sm", TAP)}>
                  {i + 1}. {STEP_LABEL[m].label}
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

function LogoSection({
  business,
  kit,
  canEdit,
  previewOnly,
  localLogo,
  onLocalLogo,
  onColors,
}: {
  business: Doc<"businesses">;
  kit: BrandKit | null;
  canEdit: boolean;
  previewOnly: boolean;
  localLogo: string | null;
  onLocalLogo: (url: string | null) => void;
  onColors: (colors: Required<BrandColors>) => void;
}) {
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const setLogo = useAction(api.brand.setLogo);
  const removeLogo = useMutation(api.brand.removeLogo);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [palette, setPalette] = useState<Swatch[] | null>(null);
  const [darkLogo, setDarkLogo] = useState(false);
  const shownLogo = previewOnly ? localLogo : kit?.logoUrl;

  async function onFile(file: File) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return toast.error("Envie uma imagem PNG, JPG ou WebP.");
    if (file.size > 5 * 1024 * 1024) return toast.error("A logo pode ter até 5 MB.");
    setBusy(true);
    try {
      // O navegador não abre o arquivo (ex.: .txt renomeado para .png)? Nem sobe. O servidor confere de novo pelos bytes.
      const read = await paletteOf(file).catch(() => null);
      if (!read) throw new Error("Esse arquivo não é uma imagem PNG, JPG ou WebP. Exporte a logo de novo e envie.");
      const { swatches, width, height, average } = read;
      setPalette(swatches);
      const dark = logoHidesOn(average, DARK_BACKGROUNDS);
      setDarkLogo(dark);
      if (dark) toast.warning(DARK_LOGO_WARNING);
      const small = Math.min(width, height) < LOGO_MIN_SIDE;
      if (previewOnly) {
        // Demo: a logo fica só nesta tela (nada sobe para a casa compartilhada).
        if (localLogo) URL.revokeObjectURL(localLogo);
        onLocalLogo(URL.createObjectURL(file));
        toast.success(swatches.length ? "Logo na prévia. Tiramos as cores dela, veja abaixo." : "Logo na prévia.");
        if (small) toast.warning(smallLogoWarning(width, height));
        return;
      }
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error("Não consegui enviar a logo. Tente de novo.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      const saved = await setLogo({ businessId: business._id, storageId, ...(swatches.length && { colors: colorsFromPalette(swatches) }) });
      toast.success(swatches.length ? "Logo salva. Tiramos as cores dela, veja abaixo." : "Logo salva.");
      // S-27: logo pequena borra na capa e no Reel. Salva, mas avisa.
      if (small || saved.small) toast.warning(smallLogoWarning(saved.width ?? width, saved.height ?? height));
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="logo" title="Logo" hint="Vai na capa e no último slide do carrossel e no fim do Reel. PNG com fundo transparente fica melhor (PNG, JPG ou WebP).">
      <div className="flex flex-wrap items-center gap-4">
        <div className="bg-muted/50 grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border">
          {shownLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shownLogo} alt={`Logo de ${business.name}`} className="size-full object-contain p-2" />
          ) : (
            <ImagePlus className="text-muted-foreground size-8" aria-hidden="true" />
          )}
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void onFile(f);
              }}
            />
            <Button variant="outline" className={TAP} disabled={busy} onClick={() => input.current?.click()}>
              {busy ? <Loader2 className="animate-spin" /> : <Upload />} {shownLogo ? "Trocar logo" : "Enviar logo"}
            </Button>
            {shownLogo && (
              <Button
                variant="ghost"
                className={TAP}
                disabled={busy}
                onClick={() => {
                  if (previewOnly) {
                    if (localLogo) URL.revokeObjectURL(localLogo);
                    return onLocalLogo(null);
                  }
                  removeLogo({ businessId: business._id }).catch((e) => toast.error(errorMessage(e)));
                }}
              >
                <Trash2 /> Tirar
              </Button>
            )}
          </div>
        )}
      </div>
      {darkLogo && shownLogo && <p className="text-muted-foreground text-sm">{DARK_LOGO_WARNING}</p>}
      {palette && palette.length > 0 && (
        <div className="space-y-2 rounded-xl border border-dashed p-3">
          <p className="text-sm">Cores da logo:</p>
          <div className="flex flex-wrap gap-1.5">
            {palette.map((s) => (
              <span key={s.hex} className="size-9 rounded-lg border" style={{ background: s.hex }} title={s.hex} />
            ))}
          </div>
          {canEdit && (
            <Button size="sm" variant="outline" className={TAP} onClick={() => onColors(colorsFromPalette(palette) as Required<BrandColors>)}>
              <Sparkles /> Usar estas cores
            </Button>
          )}
        </div>
      )}
    </Section>
  );
}

function ColorsEditor({ colors, disabled, onChange }: { colors: Required<BrandColors>; disabled: boolean; onChange: (c: Required<BrandColors>) => void }) {
  // S-09: o texto digitado só aparece enquanto a cor for a mesma de quando ele foi digitado; se a cor
  // mudar por fora (Usar estas cores, Descartar, correção do servidor ao salvar), o campo mostra a real.
  const [texts, setTexts] = useState<Record<string, { raw: string; forValue: string }>>({});
  const readText = contrastRatio(colors.text, colors.background);
  const onPrimary = Math.max(contrastRatio("#FFFFFF", colors.primary), contrastRatio("#1F1A17", colors.primary));
  const checks = [
    { label: "Texto sobre o fundo", ratio: readText, sample: { bg: colors.background, fg: colors.text } },
    { label: "Título sobre a principal", ratio: onPrimary, sample: { bg: colors.primary, fg: contrastRatio("#FFFFFF", colors.primary) >= contrastRatio("#1F1A17", colors.primary) ? "#FFFFFF" : "#1F1A17" } },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2">
        {COLOR_FIELDS.map((f) => {
          const value = colors[f.key] ?? "#000000";
          const typed = texts[f.key];
          const shown = typed && typed.forValue === value ? typed.raw : value;
          return (
            <div key={f.key} className="flex items-center gap-3 rounded-xl border p-2">
              <label className="relative size-11 shrink-0 cursor-pointer overflow-hidden rounded-lg border" style={{ background: value }}>
                <span className="sr-only">Escolher a cor {f.label.toLowerCase()}</span>
                <input
                  type="color"
                  disabled={disabled}
                  value={value.toLowerCase()}
                  onChange={(e) => {
                    setTexts((t) => withoutKey(t, f.key));
                    onChange({ ...colors, [f.key]: e.target.value.toUpperCase() });
                  }}
                  className="absolute inset-0 size-full cursor-pointer opacity-0"
                />
              </label>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{f.label}</p>
                <p className="text-muted-foreground truncate text-xs">{f.hint}</p>
              </div>
              <Input
                aria-label={`Código da cor ${f.label.toLowerCase()}`}
                value={shown}
                disabled={disabled}
                maxLength={7}
                className={cn("h-11 w-[5.6rem] font-mono text-xs uppercase sm:h-9", !isHex(shown) && "border-destructive")}
                onChange={(e) => {
                  const raw = (e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`).toUpperCase();
                  const valid = isHex(raw);
                  setTexts((t) => ({ ...t, [f.key]: { raw, forValue: valid ? raw : value } }));
                  if (valid) onChange({ ...colors, [f.key]: raw });
                }}
                // Saiu do campo com código inválido: volta a mostrar a cor que vale.
                onBlur={() => {
                  if (!isHex(shown)) setTexts((t) => withoutKey(t, f.key));
                }}
              />
            </div>
          );
        })}
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {checks.map((c) => {
          const lv = contrastLevel(c.ratio);
          return (
            <li key={c.label} className="flex items-center gap-3 rounded-xl border p-2">
              <span className="grid h-11 w-14 shrink-0 place-items-center rounded-lg text-lg font-bold" style={{ background: c.sample.bg, color: c.sample.fg }} aria-hidden="true">
                Aa
              </span>
              <div className="min-w-0">
                <p className="text-sm">{c.label}</p>
                <p className={cn("text-xs font-medium", lv.level === "otimo" ? "text-basil" : lv.level === "titulo" ? "text-amber-700 dark:text-amber-400" : "text-destructive")}>
                  {lv.label} ({c.ratio.toFixed(1).replace(".", ",")}:1)
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      {readText < 4.5 && <p className="text-muted-foreground text-xs">Com contraste baixo, os posts usam preto ou branco no texto para continuar legível.</p>}
    </div>
  );
}

function Chips({ options, disabled, onPick }: { options: string[]; disabled?: boolean; onPick: (v: string) => void }) {
  if (!options.length || disabled) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} onClick={() => onPick(o)} className={cn("hover:bg-muted flex items-center gap-1 rounded-full border border-dashed px-3 py-1 text-xs", TAP)}>
          <Plus className="size-3" aria-hidden="true" /> {o}
        </button>
      ))}
    </div>
  );
}

function ListEditor({
  label,
  placeholder,
  items,
  disabled,
  onChange,
  tone,
}: {
  label: string;
  placeholder: string;
  items: string[];
  disabled?: boolean;
  onChange: (items: string[]) => void;
  tone?: "faca" | "nao";
}) {
  const [text, setText] = useState("");
  const add = () => {
    const t = text.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!t || items.includes(t)) return;
    onChange([...items, t].slice(0, 6));
    setText("");
  };
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{label}</span>
      {items.length > 0 && (
        <ul className="space-y-1">
          {items.map((it) => (
            <li key={it} className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm">
              {tone === "faca" ? <Check className="text-basil size-4 shrink-0" /> : tone === "nao" ? <X className="text-destructive size-4 shrink-0" /> : null}
              <span className="min-w-0 flex-1">{it}</span>
              {!disabled && (
                <button aria-label={`Tirar ${it}`} onClick={() => onChange(items.filter((x) => x !== it))} className="text-muted-foreground hover:text-foreground grid size-8 place-items-center rounded-md max-sm:size-11">
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && items.length < 6 && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input value={text} placeholder={placeholder} maxLength={120} onChange={(e) => setText(e.target.value)}  />
          <Button type="submit" variant="outline" size="icon" className="size-11 shrink-0 sm:size-9" aria-label={`Adicionar em ${label}`} disabled={!text.trim()}>
            <Plus />
          </Button>
        </form>
      )}
    </div>
  );
}

function ReferencesSection({ business, data, canEdit }: { business: Doc<"businesses">; data: BrandData; canEdit: boolean }) {
  const save = useMutation(api.brand.save);
  const generateUploadUrl = useMutation(api.media.generateUploadUrl);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const refs: Array<{ url?: string; storageId?: Id<"_storage">; note?: string }> = (data.kit?.references ?? []).map((r) => ({ url: r.url, storageId: r.storageId, note: r.note }));

  async function update(next: typeof refs) {
    setBusy(true);
    try {
      await save({ businessId: business._id, references: next });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function onFile(file: File) {
    if (!file.type.startsWith("image/")) return toast.error("Envie uma imagem.");
    setBusy(true);
    try {
      const url = await generateUploadUrl();
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": file.type }, body: file });
      if (!res.ok) throw new Error("Não consegui enviar a imagem.");
      const { storageId } = (await res.json()) as { storageId: Id<"_storage"> };
      await save({ businessId: business._id, references: [...refs, { storageId }] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="referencias" title="Referências" hint="Posts e imagens de que você gosta, para a gente seguir o mesmo clima.">
      {data.references.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {data.references.map((r, i) => (
            <li key={`${r.storageId ?? r.url}-${i}`} className="group relative aspect-square overflow-hidden rounded-xl border">
              {r.storageId && r.src ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={r.src} alt={r.note ?? "Referência"} className="size-full object-cover" />
              ) : (
                <a href={r.url} target="_blank" rel="noreferrer" className="bg-muted/50 flex size-full flex-col items-center justify-center gap-1 p-2 text-center text-xs break-all">
                  <Link2 className="size-4 shrink-0" aria-hidden="true" />
                  {r.url?.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}
                </a>
              )}
              {canEdit && (
                <button
                  aria-label="Tirar referência"
                  disabled={busy}
                  onClick={() => update(refs.filter((_, j) => j !== i))}
                  className="bg-background/90 absolute top-1 right-1 grid size-9 place-items-center rounded-full border"
                >
                  <X className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && refs.length < 8 && (
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void onFile(f);
            }}
          />
          <Button variant="outline" className={TAP} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="animate-spin" /> : <ImagePlus />} Enviar imagem
          </Button>
          <form
            className="flex min-w-0 flex-1 gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const url = link.trim();
              if (!/^https?:\/\/\S+$/i.test(url)) return toast.error("Cole um link começando com https://");
              setLink("");
              void update([...refs, { url }]);
            }}
          >
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Ou cole o link de um post" className="min-w-0" />
            <Button type="submit" variant="outline" className={cn("shrink-0", TAP)} disabled={busy || !link.trim()}>
              Adicionar
            </Button>
          </form>
        </div>
      )}
    </Section>
  );
}

function ThemesSection({
  business,
  kit,
  saved,
  canEdit,
  value,
  onPick,
  draft,
  previewOnly,
  onLocalTheme,
  onLocalRemove,
}: {
  business: Doc<"businesses">;
  kit: BrandKit;
  saved: CarouselTheme[];
  canEdit: boolean;
  value?: string;
  onPick: (id: string) => void;
  /** Cores e fontes que o dono está vendo (S-15: o tema novo segue o rascunho, não só o salvo). */
  draft: { colors: Required<BrandColors>; fonts: { heading: string; body: string } };
  previewOnly: boolean;
  onLocalTheme: (t: CarouselTheme) => void;
  onLocalRemove: (id: string) => void;
}) {
  const generate = useAction(api.brand.generateTheme);
  const removeTheme = useMutation(api.brand.removeTheme);
  const [busy, setBusy] = useState(false);
  const ready = themesFromKit(kit);
  const all = [...ready, ...saved.filter((t) => !ready.some((r) => r.id === t.id))];
  const current = value && all.some((t) => t.id === value) ? value : all[0]?.id;

  function remove(t: CarouselTheme) {
    const isDefault = current === t.id;
    if (!confirm(`Apagar o tema “${t.name}”?${isDefault ? " Ele é o padrão agora: os posts novos voltam para o primeiro tema." : ""}`)) return;
    if (previewOnly) return onLocalRemove(t.id);
    removeTheme({ businessId: business._id, themeId: t.id }).catch((e) => toast.error(errorMessage(e)));
  }

  async function another() {
    setBusy(true);
    try {
      const t = await generate({ businessId: business._id, colors: draft.colors, fonts: draft.fonts });
      if (previewOnly) onLocalTheme(t);
      toast.success(`Tema “${t.name}” criado.`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section id="temas" title="Temas do carrossel" hint="Os 4 primeiros saem da sua identidade. Os posts novos usam as cores, as fontes e a logo do tema marcado; o estilo de cada post a Nina escolhe, e no editor você troca o tema inteiro.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Tema padrão">
        {all.map((t) => (
          <div key={t.id} className="relative">
            <button
              role="radio"
              aria-checked={current === t.id}
              disabled={!canEdit}
              onClick={() => onPick(t.id)}
              className={cn("w-full rounded-xl border p-2 text-left", current === t.id ? "border-foreground ring-foreground ring-1" : "hover:bg-muted")}
            >
              <ThemeSwatch theme={t} name={business.name} />
              <span className="mt-1.5 flex items-center gap-1 text-sm font-medium">
                {current === t.id && <Check className="size-3.5" aria-hidden="true" />}
                {t.name}
                {t.generated && <Sparkles className="text-ember size-3" aria-label="gerado" />}
              </span>
            </button>
            {canEdit && t.generated && (
              <button
                aria-label={`Apagar o tema ${t.name}`}
                onClick={() => remove(t)}
                className="bg-background/90 absolute top-3 right-3 grid size-9 place-items-center rounded-full border"
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </div>
        ))}
        {canEdit && (
          <button
            onClick={another}
            disabled={busy}
            className="hover:bg-muted flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-3 text-sm"
          >
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Sparkles className="text-ember size-5" />}
            {busy ? "Criando um tema…" : "Gerar outro tema"}
          </button>
        )}
      </div>
    </Section>
  );
}

/** Miniatura do tema só com CSS (rápida): fundo, faixa da principal e o nome na fonte de título. */
function ThemeSwatch({ theme, name }: { theme: CarouselTheme; name: string }) {
  const c = theme.colors;
  return (
    <div className="relative aspect-[4/5] overflow-hidden rounded-lg" style={{ background: c.background }}>
      <div className="absolute inset-x-0 top-0 h-[46%]" style={{ background: c.primary }} />
      <div className="absolute top-[40%] left-3 size-6 rounded-full" style={{ background: c.accent }} />
      <p
        className="absolute inset-x-3 bottom-3 line-clamp-2 text-base leading-tight"
        style={{ color: c.text, fontFamily: brandFamily(theme.fonts?.heading, "heading"), fontWeight: 700 }}
      >
        {name}
      </p>
    </div>
  );
}

/** Prévia ao vivo: carrossel de exemplo com fotos reais da biblioteca e a identidade aplicada. */
function Preview({ business, kit, themeId }: { business: Doc<"businesses">; kit: BrandKit; themeId?: string }) {
  const media = useQuery(api.media.list, { businessId: business._id });
  const themes = useMemo(() => [...themesFromKit(kit), ...(kit.carouselThemes ?? [])], [kit]);
  const theme = themes.find((t) => t.id === themeId) ?? themes[0];
  const photos = useMemo(
    () =>
      (media ?? [])
        .filter((m) => m.kind === "image" && m.url && m.status === "pronto")
        .sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))
        .slice(0, 3),
    [media],
  );
  const slides = useMemo(() => {
    const overlays = ["Feito aqui, todo dia", "Do jeito da casa", ""];
    const derived = deriveStyledSlides({
      format: "carrossel",
      hook: `${business.name}: o post com a cara da casa`,
      takes: photos.map((p, i) => ({ mediaId: p._id, start: 0, overlay: overlays[i] ?? "", kind: "image" as const })),
      cta: { text: "Peça pelo WhatsApp" },
    });
    return applyThemeToSlides(derived.slides, theme, { logoUrl: kit.logoUrl, brand: business.name, aspect: "4:5" });
  }, [photos, theme, kit.logoUrl, business.name]);
  const resolve = useMemo(() => {
    const map = new Map(photos.map((p) => [p._id as string, { url: p.url, kind: "image" as const }]));
    return (id: string) => map.get(id);
  }, [photos]);
  const [i, setI] = useState(0);
  const at = Math.min(i, slides.length - 1);

  return (
    <div className="bg-card space-y-3 rounded-2xl border p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg leading-tight">Prévia</h2>
        <span className="text-muted-foreground text-xs">Tema {theme.name}</span>
      </div>
      <SlideThumb key={`${theme.id}-${at}`} slide={slides[at]} aspect="4:5" resolve={resolve} className="w-full rounded-xl" />
      {slides.length > 1 && (
        <div className="flex justify-center gap-1.5" role="tablist" aria-label="Slides da prévia">
          {slides.map((_, j) => (
            <button
              key={j}
              role="tab"
              aria-selected={j === at}
              aria-label={`Slide ${j + 1}`}
              onClick={() => setI(j)}
              className="grid size-11 place-items-center sm:size-7"
            >
              <span className={cn("size-2 rounded-full", j === at ? "bg-foreground" : "bg-muted-foreground/40")} />
            </button>
          ))}
        </div>
      )}
      {!photos.length && <p className="text-muted-foreground text-xs">Suba fotos em Fotos e vídeos para ver a prévia com o material da casa.</p>}
      <div className="flex gap-1" aria-label="Paleta">
        {(["primary", "secondary", "accent", "background", "text"] as const).map((k) => (
          <span key={k} className="h-6 flex-1 rounded border" style={{ background: kit.colors?.[k] }} />
        ))}
      </div>
    </div>
  );
}
