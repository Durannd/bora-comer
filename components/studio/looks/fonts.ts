// Famílias extras dos estilos (todas SIL Open Font License, servidas pelo Google Fonts via
// @remotion/google-fonts): Bricolage Grotesque (impacto), Courier Prime (comanda) e Caveat (giz e rabisco).
// Carregadas no módulo, como reel/fonts.ts: o editor (Konva), a exportação, o render no servidor e o Reel
// usam a mesma fonte. Nomes reais (sem var()), porque o canvas não entende variáveis CSS.
import { loadFont as loadBricolage } from "@remotion/google-fonts/BricolageGrotesque";
import { loadFont as loadCaveat } from "@remotion/google-fonts/Caveat";
import { loadFont as loadCourier } from "@remotion/google-fonts/CourierPrime";
import type { Face } from "../../../convex/lib/looks";

const families = { impact: '"Bricolage Grotesque"', mono: '"Courier Prime"', hand: '"Caveat"' };
const pending: Array<Promise<unknown>> = [];

if (typeof document !== "undefined") {
  const subsets: Array<"latin" | "latin-ext"> = ["latin", "latin-ext"];
  const b = loadBricolage("normal", { weights: ["700", "800"], subsets });
  const c = loadCourier("normal", { weights: ["400", "700"], subsets });
  const h = loadCaveat("normal", { weights: ["500", "700"], subsets });
  families.impact = `"${b.fontFamily}"`;
  families.mono = `"${c.fontFamily}"`;
  families.hand = `"${h.fontFamily}"`;
  pending.push(b.waitUntilDone(), c.waitUntilDone(), h.waitUntilDone());
}

export const LOOK_FAMILIES: Record<Exclude<Face, "sans" | "display">, string> = {
  impact: `${families.impact}, system-ui, sans-serif`,
  mono: `${families.mono}, "Courier New", monospace`,
  hand: `${families.hand}, "Comic Sans MS", cursive`,
};

/** Espera as famílias dos estilos (nunca rejeita). */
export const lookFontsReady = () => Promise.all(pending.map((p) => p.catch(() => undefined)));
