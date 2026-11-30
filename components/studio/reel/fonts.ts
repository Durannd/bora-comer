// Fontes do Reel. A de impacto (gancho e legenda) vem do @remotion/google-fonts carregada AQUI, no
// módulo da composição: assim o preview (Player), o MP4 no navegador e o render no servidor usam a mesma
// fonte sem depender do layout do app. Inter/Fraunces seguem pelas variáveis do next/font (ou do
// server/index.ts no render do servidor).
import { loadFont } from "@remotion/google-fonts/BricolageGrotesque";
import { createContext, useContext } from "react";
import { brandFamily } from "../brand/fonts";

let impact = '"Bricolage Grotesque"';
if (typeof document !== "undefined") {
  impact = `"${loadFont("normal", { weights: ["700", "800"], subsets: ["latin", "latin-ext"] }).fontFamily}"`;
}

/** Gancho e legenda karaokê: grotesca larga e pesada (lê bem em tela de celular). */
export const IMPACT = `${impact}, var(--font-inter), system-ui, sans-serif`;
export const DISPLAY = "var(--font-fraunces), Georgia, serif";
export const SANS = "var(--font-inter), system-ui, sans-serif";

export type ReelFonts = { impact: string; display: string; sans: string };
const BASE: ReelFonts = { impact: IMPACT, display: DISPLAY, sans: SANS };

/** (S2) Fontes da Identidade da Casa no Reel: título da casa no gancho, legenda e cartão final. */
export function reelFontsOf(brand?: { heading: string; body: string }): ReelFonts {
  if (!brand) return BASE;
  const fam = (name: string) => (name === "Fraunces" ? DISPLAY : name === "Inter" ? SANS : brandFamily(name, "heading"));
  const heading = fam(brand.heading);
  return { impact: heading, display: heading, sans: fam(brand.body) };
}

export const ReelFontsContext = createContext<ReelFonts>(BASE);
export const useReelFonts = () => useContext(ReelFontsContext);
