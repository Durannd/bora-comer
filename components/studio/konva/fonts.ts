// Fontes da marca para o canvas. O next/font gera nomes com hash ("__Inter_abc123"); lemos o valor real
// das variáveis CSS (--font-inter / --font-fraunces) no <html> e garantimos que os pesos usados carregaram.
import { lookFace, type SlideLook } from "@/convex/lib/looks";
import type { Slide, TextLayer } from "@/convex/lib/slides";
import { LOOK_FAMILIES, lookFontsReady } from "../looks/fonts";
import { PAR_FONTES } from "@/convex/lib/arte";
import { loadFont as loadInstrument } from "@remotion/google-fonts/InstrumentSerif";
import { loadFont as loadYellowtail } from "@remotion/google-fonts/Yellowtail";
import { garantir } from "../reel/direcao/fontes";
import { brandFamily, ensureBrandFonts } from "../brand/fonts";

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

/** `impact`: com Identidade da Casa, os estilos de impacto usam a fonte de título da casa. */
export type BrandFonts = { sans: string; display: string; impact?: string };

export function brandFonts(): BrandFonts {
  if (typeof document === "undefined") return { sans: "sans-serif", display: "serif" };
  const css = getComputedStyle(document.documentElement);
  const sans = css.getPropertyValue("--font-inter").trim();
  const display = css.getPropertyValue("--font-fraunces").trim();
  return {
    sans: sans ? `${sans}, ui-sans-serif, system-ui, sans-serif` : getComputedStyle(document.body).fontFamily || "system-ui, sans-serif",
    display: display ? `${display}, Georgia, serif` : "Georgia, serif",
  };
}

/** Fontes do slide: as da Identidade da Casa (tema gravado no slide) ou as do app. */
export function themedFonts(fonts: BrandFonts, theme?: Slide["theme"]): BrandFonts {
  if (!theme?.fonts) return fonts;
  const display = brandFamily(theme.fonts.heading, "heading");
  return { sans: brandFamily(theme.fonts.body, "body"), display, impact: display };
}

/** Família do texto: a do estilo do slide (impacto, mono, mão) ou a da marca (Inter/Fraunces ou a da casa). */
export function familyOf(fonts: BrandFonts, layer: Pick<TextLayer, "font" | "role">, look?: SlideLook): string {
  const face = lookFace(look, layer);
  if (face === "impact" && fonts.impact) return fonts.impact;
  return face === "display" ? fonts.display : face === "sans" ? fonts.sans : LOOK_FAMILIES[face];
}

/** Letra extra da palavra em destaque: só baixa quando um slide usa. */
const LETRA_EXTRA: Record<string, () => { waitUntilDone: () => Promise<unknown> }> = {
  "Instrument Serif": () => loadInstrument("italic", { weights: ["400"], subsets: ["latin", "latin-ext"] }),
  Yellowtail: () => loadYellowtail("normal", { weights: ["400"], subsets: ["latin"] }),
};
const extraDo = (s: Slide) => {
  const familia = s.arte && PAR_FONTES[s.arte.par].realce?.familia;
  return familia && s.layers.some((l) => l.kind === "texto" && l.realces?.some((r) => r.modo === "enfase")) ? LETRA_EXTRA[familia]?.().waitUntilDone().catch(() => undefined) : undefined;
};

/** Espera as fontes (e os pesos) que os textos dos slides usam. Nunca rejeita: na pior hipótese usa o fallback. */
export async function loadSlideFonts(slides: Slide[], fonts = brandFonts()): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const wanted = new Set<string>();
  for (const s of slides)
    for (const l of s.layers) if (l.kind === "texto" && l.text.trim()) wanted.add(`${l.weight} 40px ${familyOf(themedFonts(fonts, s.theme), l, s.look)}`);
  if (slides.some((s) => s.look && !s.arte)) await lookFontsReady();
  await Promise.all(slides.map((s) => (s.arte ? garantir(s.arte.par) : undefined)));
  await Promise.all(slides.map(extraDo));
  await Promise.all(slides.map((s) => ensureBrandFonts(s.theme?.fonts)));
  await Promise.all([...wanted].map((font) => document.fonts.load(font).catch(() => undefined)));
  await document.fonts.ready;
}
