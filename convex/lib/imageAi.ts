// Imagem com IA (frente I2), lógica pura. Política "produto sempre real": "Melhorar foto" ajusta luz, cor e
// nitidez nos pixels da foto real (sem IA generativa, convex/lib/photoFix); trocar o fundo com IA só quando o
// dono pede, e o resultado é conferido contra a original; a IA GERA só arte de contexto (fundo, textura,
// cartão de texto, ilustração do ambiente), nunca o prato/produto do zero (propaganda enganosa, CDC).
// Usado por convex/imageAi.ts (ações), convex/media.ts (nota técnica), Nina e copiloto.
import type { BrandKit } from "./contracts/brand";
import { isFoodNiche } from "./niche";
import { normalizeTag, corta } from "./text";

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

/** O que foi feito na versão melhorada (QA-C2 G1): ajuste de luz/cor (sem IA) ou fundo trocado por IA. */
export type Enhancement = "luz_cor" | "fundo_ia";

type Derived = { derivation?: string; enhancement?: string };

/** Selo honesto, conforme o que foi feito de fato. */
export function derivationLabel(m: Derived): string | null {
  if (m.derivation === "arte_ia") return DERIVATION_LABEL.arte_ia;
  if (m.derivation !== "melhorada_ia") return null;
  if (m.enhancement === "luz_cor") return "Luz e cor ajustadas";
  if (m.enhancement === "fundo_ia") return "Fundo trocado por IA";
  return DERIVATION_LABEL.melhorada_ia;
}

/** Conta no teto diário de imagens com IA (o ajuste de luz e cor não usa IA e é de graça). */
export function countsAsAiImage(m: Derived): boolean {
  return m.derivation === "arte_ia" || (m.derivation === "melhorada_ia" && m.enhancement !== "luz_cor");
}

/** Foto com gente (descrição, etiquetas ou tipo de cena): pede aviso de rosto e autorização. */
export function hasPeople(m: { description?: string; tags?: string[]; shots?: string[] }): boolean {
  const text = normalizeTag(`${m.description ?? ""} ${(m.tags ?? []).join(" ")} ${(m.shots ?? []).join(" ")}`);
  return /\b(pessoas?|gente|clientes?|amig[oa]s?|mulher(es)?|homem|homens|rostos?|crianca|criancas|familia|casal|equipe|garcom|garconete|atendente|cozinheir[oa]s?|dono|dona|selfie|sorrindo|pessoa)\b/.test(text);
}

export const FACE_NOTICE = "Tem gente nessa foto: o rosto não muda, mas confira se a pessoa autorizou aparecer no post.";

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
  "burgers?|burguers?|hamb[uú]rguer(?:es|s)?|hamb[uú]rgueres|lanches?|sandu[ií]ches?|x[- ](?:salada|bacon|tudo|egg|burguer|burger|frango|calabresa|picanha)|cheese ?(?:burgers?|burguers?|salada|bacon)?|smash(?:es)?|pizzas?|pratos?|comidas?|bolos?|doces?|tortas?|sorvetes?|a[çc]a[ií]|past[eé]is|pastel|salgados?|coxinhas?|batatas?|fritas|milk ?shakes?|bebidas?|drinks?|cervejas?|chopps?|refrigerantes?|refris?|sucos?|caf[eé]s?|p[aã]es|p[aã]o|produtos?|pe[çc]as?|roupas?|camisetas?|vestidos?|t[eê]nis|sapatos?|bolsas?|perfumes?|cosm[eé]ticos?|joias?|brigadeiros?|esfihas?|marmitas?|sushis?|temakis?|espetos?|carnes?|picanha|costela|frango|por[çc][ãa]o|por[çc][õo]es|onion ?rings?|an[ée]is de cebola|nuggets?|hot ?dogs?|cachorro[- ]quentes?|fries|french fries|wings?|asinhas?|burritos?|nachos?|waffles?|pancakes?|panquecas?|cupcakes?|cookies?|brownies?|donuts?|rosquinhas?|croissants?|sandwich(?:es)?|smoothies?|shakes?|cocktails?|coquet[ée]is|trufas?|pudins?|pudim|bombons?|bombom|calzones?|ra[çc][ãa]o|ra[çc][õo]es|petiscos?|coleiras?|queijos?|sobremesas?|empadas?|empadinhas?|quiches?|lasanhas?|macarr[ãa]o|risotos?|saladas?|mousses?|pav[êe]s?|gelatos?|picol[ée]s?|salgadinhos?|esmaltes?|batons?|shampoos?|xampus?|maquiagens?|hidratantes?|s[ée]runs?|perfumaria";
const GENERIC_PRODUCTS = new RegExp(`(?<![\\p{L}])(?:${PRODUCT_WORDS})(?![\\p{L}])`, "iu");

/** As mesmas palavras, sem acento e sem hífen (para o texto normalizado). */
const PRODUCT_WORDS_NORM =
  "burgers?|burguers?|hamburguer(?:es|s)?|lanches?|sanduiches?|x (?:salada|bacon|tudo|egg|burguer|burger|frango|calabresa|picanha)|cheese ?(?:burgers?|burguers?|salada|bacon)?|smash(?:es)?|pizzas?|pratos?|comidas?|bolos?|doces?|tortas?|sorvetes?|acai|pasteis|pastel|salgados?|coxinhas?|batatas?|fritas|milk ?shakes?|bebidas?|drinks?|cervejas?|chopps?|refrigerantes?|refris?|sucos?|cafes?|paes|pao|produtos?|pecas?|roupas?|camisetas?|vestidos?|tenis|sapatos?|bolsas?|perfumes?|cosmeticos?|joias?|brigadeiros?|esfihas?|marmitas?|sushis?|temakis?|espetos?|carnes?|picanha|costela|frango|porcao|porcoes|onion ?rings?|aneis de cebola|nuggets?|hot ?dogs?|cachorro quentes?|fries|french fries|wings?|asinhas?|burritos?|nachos?|waffles?|pancakes?|panquecas?|cupcakes?|cookies?|brownies?|donuts?|rosquinhas?|croissants?|sandwich(?:es)?|smoothies?|shakes?|cocktails?|coqueteis|trufas?|pudins?|pudim|bombons?|bombom|calzones?|racao|racoes|petiscos?|coleiras?|queijos?|sobremesas?|empadas?|empadinhas?|quiches?|lasanhas?|macarrao|risotos?|saladas?|mousses?|paves?|gelatos?|picoles?|salgadinhos?|esmaltes?|batons?|shampoos?|xampus?|maquiagens?|hidratantes?|seruns?|perfumaria";

/**
 * Citação do produto que NÃO pede o produto na imagem: "fundo pro post do burger", "promoção de batata",
 * "fundo sem o lanche". Vale só para as palavras logo antes do produto (texto normalizado, sem acento).
 */
const CONTEXT_BEFORE =
  /\b(post|posts|postagem|promocao|promo|campanha|anuncio|anunciar|divulgar|divulgacao|lancamento|sem|sobre|vender|vendendo|combinar|combina|combine|acompanhar|usar com|junto com)\b/;

/**
 * QA2-L M4: produto citado como contexto mas descrito como imagem ("promoção da pizza com queijo
 * derretendo", "post do brigadeiro brilhando") é pedido do produto, não contexto.
 */
const VISUAL_AFTER =
  /\b(derretend\w*|escorrend\w*|recheado\w*|recheada\w*|mostrando|suculent\w*|crocante\w*|brilhando|brilhante\w*|empilhad\w*|fumegante\w*|gratinad\w*|cortad[oa]s?|mordid[oa]s?|close|de perto|em destaque|caprichad\w*|apetitos\w*)\b/;

export type PolicyVerdict = { ok: true } | { ok: false; reason: "produto_inventado" | "sem_foto"; message: string };

/** Termos de produto deste negócio (cardápio + pratos vistos nas fotos), normalizados. */
export function productTermsOf(names: string[]): string[] {
  return [...new Set(names.map((n) => normalizeTag(n)).filter((n) => n.length >= 3))];
}

const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * O produto que a imagem pediria (o "assunto"), ou null. Cada citação conta, menos as de contexto
 * ("post do X", "sem X"): "smash burger com fundo de tijolo" é o produto; "fundo pro post do burger" não.
 * Plural, acento e hífen não escapam (texto normalizado: "x-salada" → "x salada").
 */
export function productSubject(text: string, terms: string[]): string | null {
  const norm = normalizeTag(text);
  if (!norm) return null;
  const generic = new RegExp(`(?<![a-z0-9])(?:${PRODUCT_WORDS_NORM})(?![a-z0-9])`, "g");
  const hits: Array<{ index: number; term: string }> = [];
  for (const t of terms) {
    if (!t) continue;
    const re = new RegExp(`(?<![a-z0-9])${escapeRe(t)}(?![a-z0-9])`, "g");
    for (let m = re.exec(norm); m; m = re.exec(norm)) hits.push({ index: m.index, term: t });
  }
  for (let m = generic.exec(norm); m; m = generic.exec(norm)) hits.push({ index: m.index, term: m[0] });
  hits.sort((a, b) => a.index - b.index);
  for (const h of hits) {
    const before = norm.slice(0, h.index).trim().split(" ").slice(-4).join(" ");
    if (!CONTEXT_BEFORE.test(before)) return h.term;
    const after = norm.slice(h.index + h.term.length).trim().split(" ").slice(0, 6).join(" ");
    if (VISUAL_AFTER.test(after)) return h.term;
  }
  return null;
}

/** Cita algum produto (do cardápio ou genérico), em qualquer posição, mesmo como contexto. */
export function mentionsProduct(text: string, terms: string[]): boolean {
  const norm = normalizeTag(text);
  if (!norm) return false;
  if (new RegExp(`(?<![a-z0-9])(?:${PRODUCT_WORDS_NORM})(?![a-z0-9])`).test(norm)) return true;
  return terms.some((t) => t && new RegExp(`(?<![a-z0-9])${escapeRe(t)}(?![a-z0-9])`).test(norm));
}

/** As três saídas quando pedem para gerar o produto do zero. */
export function productAlternatives(product: string, hasRealPhoto: boolean): string {
  const p = product.trim() || "o produto";
  return [
    `Não crio ${p} do zero com IA: no post ele precisa ser o de verdade, senão vira propaganda enganosa.`,
    `Posso: 1. ${hasRealPhoto ? `melhorar uma foto real de ${p} que já está na biblioteca (luz, cor e nitidez, com ${p} igualzinho)` : `melhorar uma foto real de ${p} assim que você mandar`};`,
    `2. você me manda uma foto nova de ${p}, mesmo simples, que eu deixo bonita;`,
    `3. faço uma arte de fundo com as cores da casa, sem ${p}, para usar com texto.`,
  ].join(" ");
}

/**
 * Pedido de arte que na verdade é o produto ("gera uma foto do burger", "smash com fundo de tijolo") vira as
 * alternativas; fundo/cartão/ambiente passa, mesmo citando o produto como contexto ("fundo pro post do
 * burger"). `realPhotoOf` diz se há foto real do produto citado na biblioteca.
 */
export function artRequestPolicy(pedido: string, terms: string[], realPhotoOf: (product: string) => boolean): PolicyVerdict {
  const product = productSubject(pedido.trim(), terms);
  if (!product) return { ok: true };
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

const clip = (s: string | undefined, n: number) => corta((s ?? "").replace(/\s+/g, " ").trim(), n);

/**
 * Troca de fundo com IA (só quando o dono pede): o produto e as pessoas ficam idênticos, no mesmo lugar e
 * tamanho; muda só o que está atrás. O resultado ainda passa pela conferência (fidelityPrompt).
 */
export function backgroundPrompt(opts: { fundo: string; description?: string; dishes?: string[]; niche: string }): string {
  const subject = opts.dishes?.length ? opts.dishes.join(", ") : isFoodNiche(opts.niche) ? "the food" : "the product";
  return [
    "Edit the attached REAL photo of a small local business. It must stay truthful for advertising.",
    `Replace ONLY the background behind ${subject} with: ${clip(opts.fundo, 160) || "a clean, simple surface that matches the scene"}.`,
    `Keep ${subject} pixel-faithful: same shape, size, position in the frame, portion, ingredients, toppings, colors, textures and packaging. Do not redraw, add, remove or beautify any part of it.`,
    "Keep the same camera angle, the same framing and the same crop. If there are people, keep their faces, bodies and expressions exactly as they are.",
    // QA N-04: com "mesa rústica com forno a lenha" o gerador afastou a câmera para caber o forno.
    "Do not zoom out or in and do not move the camera to fit the new background: the product, its plate and its packaging stay at exactly the same pixels and size. Only pixels that are background in the original may change; show just the part of the new background that fits there.",
    `Context: ${clip(opts.description, 200) || "product photo"}. Output a single realistic photo, no text, no watermark, no borders.`,
  ].join("\n");
}

/** Conferência da troca de fundo (Gemini visão): mesmo produto e mesmo enquadramento? */
export const FIDELITY_SYSTEM =
  "Você confere edições de foto de produto para propaganda honesta. Compare a FOTO 1 (original) com a FOTO 2 (editada). Responda se o produto é o MESMO (mesmo formato, tamanho, recheio, ingredientes, quantidade e cor) e se o enquadramento e o ângulo são os mesmos. Mudança só no fundo é aceitável. Na dúvida, responda false.";

export const FIDELITY_SCHEMA = {
  type: "OBJECT",
  properties: {
    mesmo_produto: { type: "BOOLEAN" },
    mesmo_enquadramento: { type: "BOOLEAN" },
    motivo: { type: "STRING" },
  },
  required: ["mesmo_produto", "mesmo_enquadramento", "motivo"],
};

/**
 * Lê a resposta da conferência. Fora do formato = null (a conferência não rodou: erro técnico, QA2-C N5, que
 * descarta e devolve o orçamento); a falha continua fechada (nada é salvo sem conferência).
 */
export function fidelityVerdict(raw: unknown): { ok: boolean; motivo: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.mesmo_produto !== "boolean" || typeof r.mesmo_enquadramento !== "boolean") return null;
  const motivo = typeof r.motivo === "string" ? clip(r.motivo, 160) : "";
  return { ok: r.mesmo_produto === true && r.mesmo_enquadramento === true, motivo };
}

/** Aviso ao dono quando a conferência reprova a troca de fundo (a imagem gerada é descartada). */
export function fidelityRejectMessage(motivo: string): string {
  const why = clip(motivo, 140).replace(/[.!]+$/, "");
  return `A IA mexeu no produto ou no enquadramento ao trocar o fundo${why ? ` (${why})` : ""}, então descartei e não cobrei nada. Sua foto original continua igual. Dá para tentar de novo com um fundo mais simples (uma mesa, uma parede lisa); Melhorar foto ajusta só a luz e a cor.`;
}

/** A conferência em si falhou (erro, cota, tempo): descartada sem cobrar, e o motivo é honesto (QA N5). */
export function fidelityUncheckedMessage(): string {
  return "Não consegui conferir a foto nova com a original agora, então descartei e não cobrei nada. Sua foto original continua igual; tente de novo em instantes.";
}

/** QA2-C N5: a conferência não rodou (erro técnico): nada a ver com o produto, e o orçamento volta. */
export const FIDELITY_CHECK_FAILED =
  "Não deu para conferir a foto nova com a original agora, então descartei (não cobrei nada). Sua foto original continua igual; tente de novo em instantes.";

/** Prompt antigo da melhoria generativa (não é mais usado no "Melhorar foto"; ver backgroundPrompt). */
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
  // QA2-L N-08: tema que cita produto (mesmo como contexto) não vai para a descrição: a Nina e a trava leem
  // a descrição e tratariam a arte como foto daquele produto.
  const t = mentionsProduct(theme ?? "", terms) ? "" : clip(stripProducts(theme ?? "", terms), 120);
  return t.length >= 4
    ? `Arte de fundo gerada por IA (tema: ${t}), com as cores da casa e sem produto.`
    : `Arte de fundo gerada por IA com as cores da casa e o clima de ${neighborhood}, sem produto.`;
}

// ---------- Busca na biblioteca pelo que o dono descreveu (QA-C2 M3) ----------

const SEARCH_STOP = new Set(
  "a o as os um uma uns umas de do da dos das no na nos nas em com sem para pra pro por que e ou foto fotos imagem imagem video essa esse esta este aquela aquele minha meu".split(" "),
);

/** Raiz curta da palavra (plural e gênero: "amigos" ~ "amiga", "burgers" ~ "burger"). */
const stem = (w: string) => (w.length > 4 ? w.replace(/(es|s|a|o)$/, "") : w);

/**
 * As mídias cuja descrição combina com o que o dono disse ("amigos dividindo burger e batata, vista de
 * cima"), da que mais combina para a que menos; as que não combinam em nada ficam de fora.
 */
export function searchMedia<T extends { description?: string; filename: string; tags?: string[]; dishes?: string[]; shots?: string[] }>(
  rows: T[],
  query: string,
): T[] {
  const words = [...new Set(normalizeTag(query).split(" ").filter((w) => w.length >= 3 && !SEARCH_STOP.has(w)).map(stem))];
  if (!words.length) return [];
  const scored = rows.map((m, i) => {
    const text = normalizeTag(`${m.description ?? ""} ${m.filename} ${(m.tags ?? []).join(" ")} ${(m.dishes ?? []).join(" ")} ${(m.shots ?? []).join(" ")}`);
    const have = new Set(text.split(" ").map(stem));
    const score = words.filter((w) => have.has(w) || [...have].some((h) => h.length >= 4 && w.length >= 4 && (h.startsWith(w) || w.startsWith(h)))).length;
    return { m, i, score };
  });
  return scored
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.m);
}

// ---------- Troca na cena certa (QA-S S-01/S-02) ----------

/**
 * Índice da cena que tem a foto `from` AGORA: a posição pedida, se ainda for ela; senão, a primeira cena com
 * ela; nenhuma: null. Carrossel com slides gravados usa os slides (é o que o editor e o render mostram).
 */
export function sceneOfMedia(
  post: { format: string; takes: Array<{ mediaId: string }>; slides?: Array<{ mediaId?: string }> },
  take: number,
  from: string,
): number | null {
  const list: Array<{ mediaId?: string }> = post.format !== "reel" && post.slides?.length ? post.slides : post.takes;
  if (list[take]?.mediaId === from) return take;
  const i = list.findIndex((x) => x.mediaId === from);
  return i >= 0 ? i : null;
}

/** Etiqueta da versão derivada de foto de banco de imagens (o selo e a Nina continuam sabendo). QA-S S-04. */
export const STOCK_TAG = "banco de imagens";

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
export function originForNina(m: { derivation?: string; enhancement?: string; tags?: string[] }): string | undefined {
  if (m.derivation === "melhorada_ia" && m.tags?.includes(STOCK_TAG))
    return "foto de banco de imagens (exemplo, não é do negócio) com luz e cor ajustadas";
  if (m.derivation === "melhorada_ia" && m.enhancement === "luz_cor") return "foto real com luz e cor ajustadas (mesma foto, sem IA)";
  if (m.derivation === "melhorada_ia" && m.enhancement === "fundo_ia") return "foto real com o fundo trocado por IA (produto conferido igual à original)";
  if (m.derivation === "melhorada_ia") return "foto real editada por IA";
  if (m.derivation === "arte_ia") return "arte de fundo gerada por IA, sem produto: use só como fundo de texto, nunca como foto do produto";
  return undefined;
}

/** O que a melhoria de luz e cor NÃO resolve (não inventa detalhe que a foto não tem). */
const UNFIXABLE: QualityIssue[] = ["borrada", "baixa_resolucao"];

/**
 * Aviso do "por quê" quando a Nina usa foto fraca. `fixed`: o ajuste de luz e cor JÁ foi feito e entrou na
 * cena (nunca promete o que ainda não aconteceu); false = não deu, o dono melhora na mão ou manda outra.
 */
export function photoChoiceNote(
  takes: Array<{ kind: string; quality?: number; qualityIssues?: string[]; derivation?: string; enhancement?: string } | undefined>,
  fixed: boolean,
): { note: string; poorIndex: number | null } {
  const poorIndex = takes.findIndex((m) => m !== undefined && isPoorPhoto(m));
  if (poorIndex >= 0) {
    const issues = takes[poorIndex]!.qualityIssues ?? [];
    const what = qualityIssuesText(issues) || "com qualidade baixa";
    const scene = `A foto da cena ${poorIndex + 1} ${fixed ? "estava" : "está"} ${what}`;
    const stuck = issues.filter((i): i is QualityIssue => (UNFIXABLE as string[]).includes(i));
    return {
      poorIndex,
      note: fixed
        ? `${scene}: ajustei a luz e a cor (mesma foto, sem IA).${stuck.length ? ` Continua ${qualityIssuesText(stuck)}: se puder, mande outra.` : ""}`
        : `${scene}: em Posts, toque em Melhorar foto (ajusta luz e cor, mesma foto) ou mande outra.`,
    };
  }
  if (takes.some((m) => m?.derivation === "melhorada_ia" && m.enhancement === "fundo_ia"))
    return { poorIndex: null, note: "Usei uma foto sua com o fundo trocado por IA (o produto foi conferido igual à original)." };
  if (takes.some((m) => m?.derivation === "melhorada_ia"))
    return { poorIndex: null, note: "Usei a versão de uma foto sua com luz e cor ajustadas (mesma foto)." };
  return { poorIndex: null, note: "" };
}
