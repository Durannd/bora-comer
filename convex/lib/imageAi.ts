// Imagem com IA (frente I2), lógica pura. Política "produto sempre real": a IA MELHORA a foto real (luz,
// nitidez, fundo, enquadramento, com o produto idêntico) e GERA só arte de contexto (fundo, textura, cartão
// de texto, ilustração do ambiente), nunca o prato/produto do zero (propaganda enganosa, CDC).
// Usado por convex/imageAi.ts (ações), convex/media.ts (nota técnica), Nina e copiloto.
import type { BrandKit } from "./contracts/brand";
import { isFoodNiche } from "./niche";
import { normalizeTag } from "./text";

// ---------- Nota técnica da foto ----------

export const QUALITY_ISSUES = ["borrada", "escura", "baixa_resolucao", "torta", "estourada"] as const;
export type QualityIssue = (typeof QUALITY_ISSUES)[number];

export const QUALITY_ISSUE_LABEL: Record<QualityIssue, string> = {
  borrada: "borrada",
  escura: "escura",
  baixa_resolucao: "com pouca resolução",
  torta: "torta",
  estourada: "com luz estourada",
};

/** Só os problemas conhecidos, sem repetição (o modelo às vezes inventa rótulos). */
export function cleanQualityIssues(raw: unknown): QualityIssue[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<QualityIssue>();
  for (const r of raw) {
    const k = normalizeTag(String(r ?? "")).replace(/\s+/g, "_");
    if ((QUALITY_ISSUES as readonly string[]).includes(k)) out.add(k as QualityIssue);
  }
  return [...out];
}

type QualityView = { kind?: string; quality?: number; qualityIssues?: string[]; derivation?: string };

/** Foto ruim o bastante para a Nina evitar e sugerir melhorar (vídeo e arte ficam de fora). */
export function isPoorPhoto(m: QualityView): boolean {
  if (m.kind === "video" || m.derivation === "arte_ia" || m.derivation === "melhorada_ia") return false;
  const issues = m.qualityIssues ?? [];
  return (m.quality !== undefined && m.quality < 5) || issues.includes("borrada") || issues.includes("baixa_resolucao") || issues.length >= 2;
}

/** "escura e borrada" (para o selo, o "por quê" da Nina e o chat). */
export function qualityIssuesText(issues: string[] | undefined): string {
  const words = (issues ?? []).filter((i): i is QualityIssue => (QUALITY_ISSUES as readonly string[]).includes(i)).map((i) => QUALITY_ISSUE_LABEL[i]);
  if (!words.length) return "";
  return words.length === 1 ? words[0] : `${words.slice(0, -1).join(", ")} e ${words[words.length - 1]}`;
}

// ---------- Derivação, selo, custo e limite ----------

export type Derivation = "original" | "melhorada_ia" | "arte_ia";

export const DERIVATION_LABEL: Record<Exclude<Derivation, "original">, string> = {
  melhorada_ia: "Melhorada por IA",
  arte_ia: "Arte gerada por IA",
};

/** Unidades do orçamento diário por imagem gerada (a análise de uma foto custa 1). */
export const IMAGE_AI_UNITS = 3;

/** Teto de imagens geradas por dia, por negócio: a demo é pública, então é bem menor. */
export function dailyImageLimit(isDemo: boolean): number {
  const raw = isDemo ? process.env.DEMO_DAILY_IMAGE_AI : process.env.DAILY_IMAGE_AI;
  const n = Number(raw ?? (isDemo ? 6 : 20));
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : isDemo ? 6 : 20;
}

export function imageLimitMessage(isDemo: boolean, limit: number): string {
  return isDemo
    ? `A demo já gerou ${limit} imagens com IA hoje. Volte amanhã ou crie sua conta.`
    : `Você já gerou ${limit} imagens com IA hoje, o limite do dia. Amanhã libera de novo.`;
}

export const costText = () => `custa ${IMAGE_AI_UNITS} unidades do orçamento do dia`;

// ---------- Proporção da foto (para a versão melhorada não cortar nem inventar borda) ----------

/** Largura e altura pelo cabeçalho do arquivo (JPEG, PNG, WebP); null se não reconhecer. */
export function imageSize(bytes: Uint8Array): { w: number; h: number } | null {
  const b = bytes;
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)
    return { w: (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h: (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23] };
  if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8 ") return { w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (chunk === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = b[i + 1];
      const len = (b[i + 2] << 8) | b[i + 3];
      // SOF0..SOF15 (menos DHT 0xC4, JPG 0xC8 e DAC 0xCC) trazem altura e largura.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
      i += 2 + len;
    }
  }
  return null;
}

const ASPECTS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9"] as const;
export type ImageAspect = (typeof ASPECTS)[number];

/** Proporção aceita pelo gerador mais perto da foto (sem tamanho: 4:5, a do feed). */
export function nearestAspect(size: { w: number; h: number } | null): ImageAspect {
  if (!size || size.w <= 0 || size.h <= 0) return "4:5";
  const r = Math.log(size.w / size.h);
  let best: ImageAspect = "1:1";
  let diff = Infinity;
  for (const a of ASPECTS) {
    const [w, h] = a.split(":").map(Number);
    const d = Math.abs(Math.log(w / h) - r);
    if (d < diff) {
      diff = d;
      best = a;
    }
  }
  return best;
}

// ---------- Política: produto nunca inventado ----------

/** Palavras de produto comuns (além do cardápio e dos pratos já vistos na biblioteca). */
const PRODUCT_WORDS =
  "burgers?|hamb[uú]rguer(?:es)?|lanches?|sandu[ií]ches?|pizzas?|pratos?|comidas?|bolos?|doces?|tortas?|sorvetes?|a[çc]a[ií]|past[eé]is|pastel|salgados?|coxinhas?|batatas?|fritas|milk ?shakes?|bebidas?|drinks?|cervejas?|sucos?|caf[eé]s?|p[aã]es|p[aã]o|produtos?|pe[çc]as?|roupas?|camisetas?|vestidos?|t[eê]nis|sapatos?|bolsas?|perfumes?|cosm[eé]ticos?|joias?|brigadeiros?|esfihas?|marmitas?|sushis?|temakis?|espetos?|carnes?|picanha|costela|frango";
const GENERIC_PRODUCTS = new RegExp(`(?<![\\p{L}])(?:${PRODUCT_WORDS})(?![\\p{L}])`, "iu");

/** O pedido é de arte de contexto (fundo, cartão, ambiente), não do produto. */
const CONTEXT_REQUEST =
  /\b(fundo|cen[áa]rio|textura|padr[ãa]o|cart[ãa]o|capa de texto|ambiente|ilustra[çc][ãa]o do (bairro|ambiente|lugar)|sem (o |a |os |as )?(produto|prato|comida|lanche|burger|hamb[uú]rguer))\b/i;

const GENERATE_VERB = /\b(gera|gere|gerar|cria|crie|criar|faz|fa[çc]a|fazer|desenha|desenhe|inventa|monta|monte|imagina)\b/i;

export type PolicyVerdict = { ok: true } | { ok: false; reason: "produto_inventado" | "sem_foto"; message: string };

/** Termos de produto deste negócio (cardápio + pratos vistos nas fotos), normalizados. */
export function productTermsOf(names: string[]): string[] {
  return [...new Set(names.map((n) => normalizeTag(n)).filter((n) => n.length >= 3))];
}

function mentionedProduct(text: string, terms: string[]): string | null {
  const norm = normalizeTag(text);
  for (const t of terms) if (t && new RegExp(`(^|\\s)${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(norm)) return t;
  const m = GENERIC_PRODUCTS.exec(text);
  return m ? m[0].toLowerCase() : null;
}

/** As três saídas quando pedem para gerar o produto do zero. */
export function productAlternatives(product: string, hasRealPhoto: boolean): string {
  const p = product.trim() || "o produto";
  return [
    `Não crio ${p} do zero com IA: no post ele precisa ser o de verdade, senão vira propaganda enganosa.`,
    `Posso: 1. ${hasRealPhoto ? `melhorar uma foto real de ${p} que já está na biblioteca (luz, nitidez e fundo, com ${p} igualzinho)` : `melhorar uma foto real de ${p} assim que você mandar`};`,
    `2. você me manda uma foto nova de ${p}, mesmo simples, que eu deixo bonita;`,
    `3. faço uma arte de fundo com as cores da casa, sem ${p}, para usar com texto.`,
  ].join(" ");
}

/**
 * Pedido de "arte" que na verdade é o produto ("gera uma foto do burger") vira as alternativas;
 * fundo/cartão/ambiente passa. `realPhotoOf` diz se há foto real do produto citado na biblioteca.
 */
export function artRequestPolicy(pedido: string, terms: string[], realPhotoOf: (product: string) => boolean): PolicyVerdict {
  const text = pedido.trim();
  if (!text) return { ok: true };
  const product = mentionedProduct(text, terms);
  if (!product) return { ok: true };
  if (CONTEXT_REQUEST.test(text)) return { ok: true };
  // "foto/imagem do X" ou "gera o X": é o produto, não o contexto.
  const asksPicture = /\b(fotos?|imagens?|retratos?|arte|desenho|ilustra[çc][ãa]o)\b/i.test(text) || GENERATE_VERB.test(text);
  if (!asksPicture) return { ok: true };
  return { ok: false, reason: "produto_inventado", message: productAlternatives(product, realPhotoOf(product)) };
}

/** Melhorar exige foto real: vídeo e imagem já gerada não entram (a melhoria parte sempre do original). */
export function enhancePolicy(m: { kind: string; derivation?: string } | null): PolicyVerdict {
  if (!m) return { ok: false, reason: "sem_foto", message: "Não achei essa foto na biblioteca. Mande a foto aqui que eu melhoro." };
  if (m.kind !== "image") return { ok: false, reason: "sem_foto", message: "Só dá para melhorar foto (vídeo não). Escolha uma foto da biblioteca." };
  if (m.derivation === "arte_ia") return { ok: false, reason: "sem_foto", message: "Essa imagem já é uma arte gerada por IA. Melhorar vale para foto real." };
  return { ok: true };
}

// ---------- Prompts ----------

const clip = (s: string | undefined, n: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Melhoria da foto real: o produto fica idêntico; muda só luz, nitidez, fundo e enquadramento. */
export function enhancePrompt(opts: {
  description?: string;
  dishes?: string[];
  issues?: string[];
  niche: string;
  brandKit?: Pick<BrandKit, "photoStyle"> | null;
}): string {
  const subject = opts.dishes?.length ? opts.dishes.join(", ") : isFoodNiche(opts.niche) ? "the food" : "the product";
  const fix = qualityIssuesText(opts.issues);
  return [
    "Edit the attached REAL photo. It is a real product photo of a small local business and must stay truthful for advertising.",
    `Keep ${subject} EXACTLY as it is: same shape, size, portion, ingredients, toppings, colors, textures, quantity of items, packaging and any text or logo on it. Do not add, remove, replace or beautify any part of the product. Do not add food, garnish, props or people that are not in the photo.`,
    `Only improve the photography: exposure and white balance, sharpness and noise, straighten the horizon, clean distracting clutter in the background, gentle natural depth of field. Keep the same camera angle and framing.${fix ? ` The photo is currently ${fix}; fix that.` : ""}`,
    opts.brandKit?.photoStyle ? `Match this house photo style for light and background only: ${clip(opts.brandKit.photoStyle, 200)}.` : "",
    `Context: ${clip(opts.description, 240) || "product photo"}. Output a single realistic photo, no text, no watermark, no borders.`,
  ]
    .filter(Boolean)
    .join("\n");
}

export type ArtContext = {
  businessName: string;
  niche: string;
  city: string;
  neighborhood: string;
  brandKit: Pick<BrandKit, "photoStyle" | "motifs" | "voice" | "donts"> & { colors: { primary: string; secondary?: string; accent?: string; background?: string } };
  theme?: string;
  trend?: string;
  weather?: string;
  purpose?: "fundo" | "cartao" | "ilustracao";
  productTerms?: string[];
};

/** Tira os nomes de produto do tema (a arte é de contexto; o produto entra pela foto real). */
export function stripProducts(text: string, terms: string[]): string {
  let out = text;
  for (const t of terms) if (t.length >= 3) out = out.replace(new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "gi"), "");
  return out.replace(new RegExp(GENERIC_PRODUCTS.source, "giu"), "").replace(/\s{2,}/g, " ").trim();
}

/** Arte de contexto com os DADOS da casa (cores, estilo, elementos, bairro, tema, clima); nunca o produto. */
export function artPrompt(c: ArtContext): string {
  const k = c.brandKit;
  const colors = [k.colors.primary, k.colors.secondary, k.colors.accent, k.colors.background].filter(Boolean).join(", ");
  // Normalizado (sem acento) para casar com os termos do cardápio, que já vêm assim.
  const theme = c.theme ? stripProducts(normalizeTag(clip(c.theme, 200)), c.productTerms ?? []) : "";
  const kind =
    c.purpose === "cartao"
      ? "a clean background card with generous empty space in the center for a headline that will be added later"
      : c.purpose === "ilustracao"
        ? "an editorial illustration of the neighborhood atmosphere"
        : "a background image for an Instagram post, with calm empty space where text will be placed later";
  return [
    `Create ${kind} for "${clip(c.businessName, 80)}", a ${clip(c.niche, 60)} in ${clip(c.neighborhood, 60)}, ${clip(c.city, 60)}, Brazil.`,
    `Brand colors (use as the dominant palette): ${colors}.`,
    k.photoStyle ? `Visual style of the house: ${clip(k.photoStyle, 200)}.` : "",
    k.motifs?.length ? `Recurring brand elements to echo subtly: ${k.motifs.slice(0, 5).map((m) => clip(m, 60)).join(", ")}.` : "",
    k.voice ? `Mood: ${clip(k.voice, 120)}.` : "",
    theme ? `Post theme: ${theme}.` : "",
    c.trend ? `Current moment it relates to: ${clip(c.trend, 120)}.` : "",
    c.weather ? `Today's weather in the area: ${clip(c.weather, 60)}; reflect it in light and mood.` : "",
    k.donts?.length ? `Avoid: ${k.donts.slice(0, 5).map((d) => clip(d, 60)).join(", ")}.` : "",
    "STRICT RULE: do not depict any food, dish, drink, product, packaging, menu item or anything the business sells, not even blurred or in the distance. Only environment, textures, light, patterns, abstract shapes or local scenery.",
    "No text, no letters, no logos, no watermark, no people's faces.",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Descrição curta da arte para a biblioteca. Sem nome de produto: a trava "fala de X, mas nenhuma imagem
 * mostra" lê a descrição, e a arte não mostra produto nenhum.
 */
export function artDescription(theme: string | undefined, neighborhood: string, terms: string[] = []): string {
  const t = clip(stripProducts(theme ?? "", terms), 120);
  return t.length >= 4
    ? `Arte de fundo gerada por IA (tema: ${t}), com as cores da casa e sem produto.`
    : `Arte de fundo gerada por IA com as cores da casa e o clima de ${neighborhood}, sem produto.`;
}

// ---------- Nina: qual versão usar ----------

type LibraryRow = { _id: string; kind: string; derivation?: string; sourceMediaId?: string };

/**
 * Candidatas da Nina: a versão melhorada entra no lugar da original (nunca as duas no mesmo post) e a arte
 * de fundo só quando o dono escolheu a dedo (nunca vira foto do produto sozinha).
 */
export function preferEnhanced<T extends LibraryRow>(rows: T[], chosenIds: readonly string[] = []): T[] {
  const enhanced = new Set(rows.filter((m) => m.derivation === "melhorada_ia" && m.sourceMediaId).map((m) => m.sourceMediaId!));
  // Original escolhida a dedo fica (o dono quis aquela).
  return rows.filter((m) => (m.derivation === "arte_ia" || enhanced.has(m._id) ? chosenIds.includes(m._id) : true));
}

/** Rótulo da origem no que a Nina lê (undefined = foto original). */
export function originForNina(m: { derivation?: string }): string | undefined {
  if (m.derivation === "melhorada_ia") return "foto real melhorada por IA (produto igual, só luz e nitidez)";
  if (m.derivation === "arte_ia") return "arte de fundo gerada por IA, sem produto: use só como fundo de texto, nunca como foto do produto";
  return undefined;
}

/** Aviso do "por quê" quando a Nina usa foto fraca (e já pediu a versão melhorada) ou usou uma melhorada. */
export function photoChoiceNote(
  takes: Array<{ kind: string; quality?: number; qualityIssues?: string[]; derivation?: string } | undefined>,
  autoEnhancing: boolean,
): { note: string; poorIndex: number | null } {
  const poorIndex = takes.findIndex((m) => m !== undefined && isPoorPhoto(m));
  if (poorIndex >= 0) {
    const what = qualityIssuesText(takes[poorIndex]!.qualityIssues) || "com qualidade baixa";
    const scene = `A foto da cena ${poorIndex + 1} está ${what}`;
    return {
      poorIndex,
      note: autoEnhancing
        ? `${scene}: pedi uma versão melhorada por IA (mesmo produto, só luz e nitidez), que entra no lugar sozinha quando ficar pronta.`
        : `${scene}: em Posts, toque em Melhorar foto (a IA melhora a luz e mantém o produto igual) ou mande outra.`,
    };
  }
  if (takes.some((m) => m?.derivation === "melhorada_ia"))
    return { poorIndex: null, note: "Usei a versão melhorada por IA de uma foto sua (produto igual, só luz e nitidez)." };
  return { poorIndex: null, note: "" };
}
