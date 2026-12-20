// Contrato da Identidade da Casa (brand kit): fica em `businesses.brandKit`.
// Usado por: Estúdio → Identidade da Casa (edita), onboarding (sugere), Nina/carrossel/Reel (aplicam) e
// geração/melhoria de imagem (segue o visual). Mantém tudo opcional: negócio sem identidade usa os padrões.
import { v, type Infer } from "convex/values";

const hex = v.string(); // "#RRGGBB"

export const brandColorsValidator = v.object({
  primary: hex,
  secondary: v.optional(hex),
  accent: v.optional(hex),
  background: v.optional(hex),
  text: v.optional(hex),
});

/** Tema de carrossel: os prontos saem da identidade; "gerar outro" cria mais (generated: true). */
export const carouselThemeValidator = v.object({
  id: v.string(),
  name: v.string(),
  colors: brandColorsValidator,
  fonts: v.optional(v.object({ heading: v.string(), body: v.string() })),
  /** Dica de layout livre (ex.: "faixa inferior", "moldura polaroid", "título grande à esquerda"). */
  layout: v.optional(v.string()),
  generated: v.optional(v.boolean()),
});

export const brandKitValidator = v.object({
  logoStorageId: v.optional(v.id("_storage")),
  /** Logo em URL pública (ex.: tirado do Instagram ou do site). */
  logoUrl: v.optional(v.string()),
  colors: v.optional(brandColorsValidator),
  fonts: v.optional(v.object({ heading: v.string(), body: v.string() })),
  /** Estilo de foto da casa, em texto curto: luz, fundo, ângulo, enquadramento. */
  photoStyle: v.optional(v.string()),
  /** Tom de voz visual/verbal resumido (complementa businesses.tone). */
  voice: v.optional(v.string()),
  dos: v.optional(v.array(v.string())),
  donts: v.optional(v.array(v.string())),
  /** Elementos recorrentes: selos, padrões, ícones, texturas. */
  motifs: v.optional(v.array(v.string())),
  /** Posts/imagens de referência de que o dono gosta. */
  references: v.optional(
    v.array(v.object({ url: v.optional(v.string()), storageId: v.optional(v.id("_storage")), note: v.optional(v.string()) })),
  ),
  carouselThemes: v.optional(v.array(carouselThemeValidator)),
  /** Tema que vale por padrão nos posts novos (id de um tema pronto ou gerado). Sem ele: o primeiro pronto. */
  defaultThemeId: v.optional(v.string()),
  /** De onde veio a sugestão inicial ("material": foto ou PDF de cartão, cardápio, fachada). */
  source: v.optional(v.union(v.literal("instagram"), v.literal("logo"), v.literal("site"), v.literal("material"), v.literal("onboarding"), v.literal("manual"))),
  /** O dono revisou e confirmou (antes disso, a tela mostra como sugestão). */
  confirmed: v.optional(v.boolean()),
  updatedAt: v.number(),
});

/**
 * Tema gravado em CADA slide (o editor, a exportação e o render no servidor leem só o slide): cores,
 * par de fontes e a logo (URL pública). `showLogo` marca os slides que levam a logo (capa e chamada).
 */
export const slideThemeValidator = v.object({
  id: v.optional(v.string()),
  name: v.optional(v.string()),
  colors: brandColorsValidator,
  fonts: v.optional(v.object({ heading: v.string(), body: v.string() })),
  logoUrl: v.optional(v.string()),
  showLogo: v.optional(v.boolean()),
});

/**
 * Marca do Reel congelada na aprovação (S-03): o que foi aprovado é o que sai, mesmo que a identidade
 * mude depois. Objeto vazio = aprovado sem identidade confirmada (sai sem marca).
 */
export const reelBrandValidator = v.object({
  brandColor: v.optional(v.string()),
  brandFonts: v.optional(v.object({ heading: v.string(), body: v.string() })),
  logoUrl: v.optional(v.string()),
});

export type SlideTheme = Infer<typeof slideThemeValidator>;
export type BrandColors = Infer<typeof brandColorsValidator>;
export type CarouselTheme = Infer<typeof carouselThemeValidator>;
export type BrandKit = Infer<typeof brandKitValidator>;

/** Paleta padrão da plataforma (creme/laranja) quando o negócio ainda não tem identidade. */
export const DEFAULT_BRAND_COLORS: BrandColors = {
  primary: "#C2410C",
  secondary: "#F59E0B",
  accent: "#16A34A",
  background: "#FBF7F0",
  text: "#1F1A17",
};

/** Identidade com os padrões preenchidos (leitura segura para quem aplica o visual). */
export function brandKitOf(business: { brandKit?: BrandKit | null } | null | undefined): BrandKit & { colors: BrandColors } {
  const kit = business?.brandKit ?? undefined;
  return {
    ...(kit ?? { updatedAt: 0 }),
    colors: { ...DEFAULT_BRAND_COLORS, ...(kit?.colors ?? {}) },
  };
}
