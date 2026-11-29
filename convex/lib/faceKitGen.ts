// Geração do kit de rosto (frente D5): a partir do retrato neutro já recortado (1024px, transparente), pede ao
// modelo de imagem as variações de boca e da parte de cima (edições do neutro no fundo do chroma key), recorta
// o fundo e guarda só a região que mudou (lib/faceKit). Sem Convex aqui: a ação (portraitsNode.generateKit) e
// o script local usam a mesma função. O piscar sai do retrato "piscando" que já existe (sem chamada extra).
import type { FaceKitKind, KitBox } from "./contracts/character";
import { extractPatch, flattenOver, unionBox } from "./faceKit";
import { KIT_MOUTH_KEYS, KIT_UPPER_KEYS, mouthKitPrompt, upperKitPrompt, type KitMouthKey, type KitUpperKey } from "./faceKitPrompt";
import { bytesToB64, generateImage, type ImageUsage } from "./portraitGen";
import { chromaKey, cropResize, type Rgba } from "./portraitImage";
import { decodeImage, encodePng } from "./png";

export type KitPatchOut = { png: Uint8Array; box: KitBox };
export type FaceKitOut = {
  size: number;
  kind: FaceKitKind;
  mouth: Partial<Record<KitMouthKey, KitPatchOut>>;
  upper: Partial<Record<KitUpperKey, KitPatchOut>>;
  blink?: KitPatchOut;
  failed: string[];
  usage: ImageUsage;
};

/** Até `n` promessas ao mesmo tempo (cota do gerador de imagem). */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<Array<PromiseSettledResult<R>>> {
  const out: Array<PromiseSettledResult<R>> = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        try {
          out[i] = { status: "fulfilled", value: await fn(items[i]) };
        } catch (reason) {
          out[i] = { status: "rejected", reason };
        }
      }
    }),
  );
  return out;
}

/** Variação crua (JPEG/PNG do gerador) → RGBA recortado no tamanho do neutro. */
export function keyVariant(bytes: Uint8Array, size: number, key: [number, number, number]): Rgba {
  let img = decodeImage(bytes);
  if (img.width !== size || img.height !== size) {
    // O gerador devolve quadrado (1:1); se vier em outro tamanho, escala o quadro inteiro.
    const side = Math.min(img.width, img.height);
    img = cropResize(img, { x: Math.round((img.width - side) / 2), y: Math.round((img.height - side) / 2), side }, size);
  }
  return chromaKey(img, { key });
}

/** Recortes do kit a partir das variações já recortadas (puro; testável sem o gerador). */
export function patchesFromVariants(
  neutral: Rgba,
  variants: { mouth: Partial<Record<KitMouthKey, Rgba>>; upper: Partial<Record<KitUpperKey, Rgba>>; piscando?: Rgba },
): { mouth: Partial<Record<KitMouthKey, { patch: Rgba; box: KitBox }>>; upper: Partial<Record<KitUpperKey, { patch: Rgba; box: KitBox }>>; blink?: { patch: Rgba; box: KitBox }; rejected: string[] } {
  const rejected: string[] = [];
  const size = neutral.width;
  const pad = Math.round(size / 64);
  const mouth: Partial<Record<KitMouthKey, { patch: Rgba; box: KitBox }>> = {};
  for (const [k, v] of Object.entries(variants.mouth) as Array<[KitMouthKey, Rgba]>) {
    const r = extractPatch(neutral, v, { maxFraction: 0.2 });
    if (r) mouth[k] = { patch: r.patch, box: r.box };
    else rejected.push(`boca:${k}`);
  }
  // Topo da boca = mediana dos topos (robusto: a edição da boca aberta às vezes mexe nos olhos). Boca que subiu
  // além disso é recortada de novo só da linha para baixo (senão os olhos piscariam junto com a fala).
  const tops = Object.values(mouth)
    .map((m) => m!.box[1])
    .sort((a, b) => a - b);
  const mouthTop = tops.length ? tops[tops.length >> 1] : null;
  if (mouthTop !== null)
    for (const [k, m] of Object.entries(mouth) as Array<[KitMouthKey, { patch: Rgba; box: KitBox }]>) {
      if (m.box[1] >= mouthTop - pad * 2) continue;
      const r = extractPatch(neutral, variants.mouth[k]!, { maxFraction: 0.2, exclude: [[0, 0, size, mouthTop - pad]] });
      if (r) mouth[k] = { patch: r.patch, box: r.box };
      else {
        delete mouth[k];
        rejected.push(`boca:${k}`);
      }
    }
  // A parte de cima não pega a boca (as variações às vezes mexem no sorriso): exclui da linha da boca para baixo.
  const zone = unionBox(Object.values(mouth).map((m) => m!.box), pad, size);
  // (com folga: a boca é desenhada por cima, então a faixa logo abaixo do topo dela pode ficar com a parte de cima)
  const exclude: KitBox[] = zone && mouthTop !== null ? [[zone[0], Math.min(size, mouthTop + pad * 2), zone[2], size]] : [];
  const upper: Partial<Record<KitUpperKey, { patch: Rgba; box: KitBox }>> = {};
  for (const [k, v] of Object.entries(variants.upper) as Array<[KitUpperKey, Rgba]>) {
    const r = extractPatch(neutral, v, { exclude, secondary: true, maxFraction: 0.35 });
    if (r) upper[k] = { patch: r.patch, box: r.box };
    else rejected.push(`cima:${k}`);
  }
  let blink: { patch: Rgba; box: KitBox } | undefined;
  if (variants.piscando) {
    const r = extractPatch(neutral, variants.piscando, { exclude, secondary: true, maxFraction: 0.15 });
    if (r) blink = { patch: r.patch, box: r.box };
    else rejected.push("piscar");
  }
  return { mouth, upper, blink, rejected };
}

/**
 * Kit completo: 6 bocas + 4 expressões da parte de cima pedidas ao gerador (no máximo 4 ao mesmo tempo), cada
 * uma recortada por diferença em relação ao neutro. Variação que falha ou mexe demais fica de fora (o Reel
 * usa a mais próxima); sem nenhuma boca, o kit não serve (erro).
 */
export async function generateFaceKit(opts: {
  apiKey: string;
  model?: string;
  /** Retrato neutro recortado (RGBA quadrado, o mesmo que o Reel mostra). */
  neutral: Rgba;
  /** Retrato "piscando" já alinhado ao neutro (para o recorte dos olhos fechados). */
  piscando?: Rgba;
  kind: FaceKitKind;
  /** Cor do chroma key do personagem (fundo das edições). */
  key: [number, number, number];
  concurrency?: number;
  /** Conferência (script local): cada variação recortada, antes do recorte por diferença. */
  onVariant?: (key: string, img: Rgba) => void;
}): Promise<FaceKitOut> {
  const size = opts.neutral.width;
  const ref = { mimeType: "image/png", data: bytesToB64(encodePng(flattenOver(opts.neutral, opts.key))) };
  const usage: ImageUsage = { promptTokens: 0, outputTokens: 0, thoughtTokens: 0 };
  const jobs: Array<{ part: "mouth" | "upper"; key: string; prompt: string }> = [
    ...KIT_MOUTH_KEYS.map((k) => ({ part: "mouth" as const, key: k, prompt: mouthKitPrompt(k, opts.kind) })),
    ...KIT_UPPER_KEYS.map((k) => ({ part: "upper" as const, key: k, prompt: upperKitPrompt(k, opts.kind) })),
  ];
  const raw = await pool(jobs, opts.concurrency ?? 4, (j) => generateImage({ apiKey: opts.apiKey, model: opts.model, refs: [ref], prompt: j.prompt }));
  const failed: string[] = [];
  const variants: { mouth: Partial<Record<KitMouthKey, Rgba>>; upper: Partial<Record<KitUpperKey, Rgba>> } = { mouth: {}, upper: {} };
  // Decodifica uma a uma (memória do runtime): cada variação recortada é 4 MB.
  raw.forEach((r, i) => {
    const j = jobs[i];
    if (r.status !== "fulfilled") {
      failed.push(`${j.part}:${j.key}`);
      return;
    }
    usage.promptTokens += r.value.usage.promptTokens;
    usage.outputTokens += r.value.usage.outputTokens;
    usage.thoughtTokens += r.value.usage.thoughtTokens;
    try {
      const img = keyVariant(r.value.bytes, size, opts.key);
      opts.onVariant?.(`${j.part}-${j.key}`, img);
      if (j.part === "mouth") variants.mouth[j.key as KitMouthKey] = img;
      else variants.upper[j.key as KitUpperKey] = img;
    } catch {
      failed.push(`${j.part}:${j.key}`);
    }
  });
  const p = patchesFromVariants(opts.neutral, { ...variants, piscando: opts.piscando });
  const enc = (x: { patch: Rgba; box: KitBox }): KitPatchOut => ({ png: encodePng(x.patch), box: x.box });
  const out: FaceKitOut = {
    size,
    kind: opts.kind,
    mouth: Object.fromEntries(Object.entries(p.mouth).map(([k, v]) => [k, enc(v!)])),
    upper: Object.fromEntries(Object.entries(p.upper).map(([k, v]) => [k, enc(v!)])),
    failed: [...failed, ...p.rejected],
    usage,
  };
  if (p.blink) out.blink = enc(p.blink);
  if (!Object.keys(out.mouth).length) throw new Error(`Nenhuma boca do kit aproveitável (${out.failed.join(", ")}).`);
  return out;
}
