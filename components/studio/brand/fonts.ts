// Fontes da Identidade da Casa (pares de lib/brandKit FONT_PAIRS), carregadas SOB DEMANDA pelo
// @remotion/google-fonts: o editor (Konva), a exportação, o render no servidor e o Reel usam a mesma
// família. Fraunces/Inter já vêm do app (next/font, ou server/index.ts no render): usam as variáveis CSS.
import { loadFont as loadBaloo } from "@remotion/google-fonts/Baloo2";
import { loadFont as loadLato } from "@remotion/google-fonts/Lato";
import { loadFont as loadNunito } from "@remotion/google-fonts/Nunito";
import { loadFont as loadOswald } from "@remotion/google-fonts/Oswald";
import { loadFont as loadPlayfair } from "@remotion/google-fonts/PlayfairDisplay";
import { loadFont as loadPoppins } from "@remotion/google-fonts/Poppins";

type Loaded = { fontFamily: string; waitUntilDone: () => Promise<unknown> };
const subsets: Array<"latin" | "latin-ext"> = ["latin", "latin-ext"];

/** Nome guardado na identidade → carregador (pesos que o editor usa: 500/700/800, ou o mais perto). */
const LOADERS: Record<string, { family: string; fallback: string; load: () => Loaded }> = {
  "Playfair Display": { family: "Playfair Display", fallback: "Georgia, serif", load: () => loadPlayfair("normal", { weights: ["500", "700", "800"], subsets }) },
  Poppins: { family: "Poppins", fallback: "system-ui, sans-serif", load: () => loadPoppins("normal", { weights: ["500", "700", "800"], subsets }) },
  Oswald: { family: "Oswald", fallback: "Impact, system-ui, sans-serif", load: () => loadOswald("normal", { weights: ["500", "700"], subsets }) },
  Lato: { family: "Lato", fallback: "system-ui, sans-serif", load: () => loadLato("normal", { weights: ["400", "700", "900"], subsets }) },
  "Baloo 2": { family: "Baloo Two", fallback: "system-ui, sans-serif", load: () => loadBaloo("normal", { weights: ["500", "700", "800"], subsets }) },
  Nunito: { family: "Nunito", fallback: "system-ui, sans-serif", load: () => loadNunito("normal", { weights: ["500", "700", "800"], subsets }) },
};

const started = new Map<string, Promise<unknown>>();

function cssVar(name: string): string {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Família CSS/canvas pronta para usar (com fallback). Fraunces/Inter seguem as variáveis do app. */
export function brandFamily(name: string | undefined, role: "heading" | "body"): string {
  if (name === "Fraunces" || (!name && role === "heading")) {
    const v = cssVar("--font-fraunces");
    return v ? `${v}, Georgia, serif` : "Georgia, serif";
  }
  if (name === "Inter" || !name) {
    const v = cssVar("--font-inter");
    return v ? `${v}, ui-sans-serif, system-ui, sans-serif` : "system-ui, sans-serif";
  }
  const l = LOADERS[name];
  return l ? `"${l.family}", ${l.fallback}` : "system-ui, sans-serif";
}

/** Garante as famílias do par (nunca rejeita: na pior hipótese fica o fallback). */
export function ensureBrandFonts(fonts: { heading: string; body: string } | undefined): Promise<void> {
  if (!fonts || typeof document === "undefined") return Promise.resolve();
  const waits = [fonts.heading, fonts.body].map((name) => {
    const l = LOADERS[name];
    if (!l) return Promise.resolve();
    if (!started.has(name)) {
      try {
        started.set(name, l.load().waitUntilDone().catch(() => undefined));
      } catch {
        started.set(name, Promise.resolve());
      }
    }
    return started.get(name)!;
  });
  return Promise.all(waits).then(() => undefined);
}
