// Fontes da marca para o canvas. O next/font gera nomes com hash ("__Inter_abc123"); lemos o valor real
// das variáveis CSS (--font-inter / --font-fraunces) no <html> e garantimos que os pesos usados carregaram.
import type { Slide, TextLayer } from "@/convex/lib/slides";

export const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

export type BrandFonts = { sans: string; display: string };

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

export const familyOf = (fonts: BrandFonts, layer: Pick<TextLayer, "font">) => (layer.font === "display" ? fonts.display : fonts.sans);

/** Espera as fontes (e os pesos) que os textos dos slides usam. Nunca rejeita: na pior hipótese usa o fallback. */
export async function loadSlideFonts(slides: Slide[], fonts = brandFonts()): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const wanted = new Set<string>();
  for (const s of slides)
    for (const l of s.layers) if (l.kind === "texto" && l.text.trim()) wanted.add(`${l.weight} 40px ${familyOf(fonts, l)}`);
  await Promise.all([...wanted].map((font) => document.fonts.load(font).catch(() => undefined)));
  await document.fonts.ready;
}
