// Fontes do Reel. A de impacto (gancho e legenda) vem do @remotion/google-fonts carregada AQUI, no
// módulo da composição: assim o preview (Player), o MP4 no navegador e o render no servidor usam a mesma
// fonte sem depender do layout do app. Inter/Fraunces seguem pelas variáveis do next/font (ou do
// server/index.ts no render do servidor).
import { loadFont } from "@remotion/google-fonts/BricolageGrotesque";

let impact = '"Bricolage Grotesque"';
if (typeof document !== "undefined") {
  impact = `"${loadFont("normal", { weights: ["700", "800"], subsets: ["latin", "latin-ext"] }).fontFamily}"`;
}

/** Gancho e legenda karaokê: grotesca larga e pesada (lê bem em tela de celular). */
export const IMPACT = `${impact}, var(--font-inter), system-ui, sans-serif`;
export const DISPLAY = "var(--font-fraunces), Georgia, serif";
export const SANS = "var(--font-inter), system-ui, sans-serif";
