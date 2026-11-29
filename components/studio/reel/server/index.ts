// Entry do bundle Remotion para o render NO SERVIDOR (Vercel Sandbox): `scripts/render-snapshot.mjs`
// empacota este arquivo com @remotion/bundler. Não é importado pelo app Next.
import { loadFont as loadFraunces } from "@remotion/google-fonts/Fraunces";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { registerRoot } from "remotion";
import { RenderRoot } from "./root";

// No app, o next/font define --font-inter/--font-fraunces no <html>; a composição do Reel e o desenho
// dos slides (konva/fonts.ts) leem essas variáveis. Aqui elas apontam para as mesmas famílias do Google.
const inter = loadInter("normal", { weights: ["500", "600", "700", "800"], subsets: ["latin", "latin-ext"] });
const fraunces = loadFraunces("normal", { weights: ["500", "700", "800"], subsets: ["latin", "latin-ext"] });
document.documentElement.style.setProperty("--font-inter", `"${inter.fontFamily}"`);
document.documentElement.style.setProperty("--font-fraunces", `"${fraunces.fontFamily}"`);

registerRoot(RenderRoot);
