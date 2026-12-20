// Personagem no Reel, lado da Nina: quando ele aparece (por formato e pelas chaves do dono), o roteiro
// de falas (curto, com expressão), a trava das falas e o ÚNICO ponto de ligação com o criador (frente D):
// `loadCharacter` e `synthesizeLine`. O resto é lógica pura, testável.
import { corta } from "./text";
import { direcaoDoPost } from "./direcao";
import { reelBrandOf } from "./brandKit";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { ActionCtx, QueryCtx } from "../_generated/server";
import { buildActing } from "./acting";
import { absoluteThumbUrl, baseModelOf, normalizeConfig, resolveFaceKit, thumbVariant } from "./characterCatalog";
import type {
  CharacterAppearances,
  CharacterConfig,
  CharacterLine,
  CharacterScript,
  FaceKit,
  MouthCue,
  NarrationBlock,
  PortraitKey,
  StoredVoiceScript,
} from "./contracts/character";
import { geminiJson } from "./gemini";
import { narrationVoice, type NarrationVoice } from "./narration";
import { ctaLink, type ReelCharacterInput, type ReelExtras, type ReelNarrationBlock } from "./render";
import { speechMs, wordsOf } from "./reel";
import {
  applyGrounding,
  GROUNDING_SYSTEM,
  groundingRequest,
  groundingSchema,
  postTextOf,
  sanitizeVoiceScript,
  scriptToVoice,
  spokenOf,
  voiceScriptPrompt,
  voiceScriptRequest,
  voiceScriptSchema,
  voiceSlots,
  type SpokenPart,
  type VoiceDraft,
  type VoiceScriptInput,
} from "./voiceScript";

// ---------- quando aparece ----------

/** Tipo de conteúdo para a decisão "Nina decide": o personagem combina com gente, não com vitrine. */
export type ContentKind = "bastidores" | "educativo" | "tendencia" | "vitrine";

const BACKSTAGE = /\b(bastidor|bastidores|cozinha|preparo|preparando|montagem|montando|equipe|chapa|forno|fazendo|processo|produ[çc][ãa]o|ateli[êe]|oficina)\b/i;
const EDUCATIONAL = /\b(como|dica|dicas|passo|segredo|explic|ensin|diferen[çc]a|por que|porque|sabia|ingrediente|receita|faq|d[úu]vida)\b/i;

export function contentKind(input: {
  trend?: boolean;
  sourceKind?: "contra_ataque" | "vera" | "nutricao";
  etapa?: "descoberta" | "educacao" | "prova_social" | "oferta";
  /** Brief + gancho + textos na tela. */
  text: string;
  /** Descrição/tags das mídias usadas. */
  mediaText: string;
}): ContentKind {
  if (input.sourceKind === "vera" || input.etapa === "educacao" || EDUCATIONAL.test(input.text)) return "educativo";
  if (BACKSTAGE.test(input.text) || BACKSTAGE.test(input.mediaText)) return "bastidores";
  if (input.trend || input.etapa === "descoberta") return "tendencia";
  return "vitrine";
}

const KIND_LABEL: Record<ContentKind, string> = {
  bastidores: "bastidores",
  educativo: "conteúdo educativo",
  tendencia: "tendência",
  vitrine: "vitrine de produto",
};

/**
 * Onde o personagem fala neste post. Cada aparição é uma chave do dono; com "Nina decide" ligado, a
 * Nina ainda tira o personagem da vitrine pura de produto (o produto é o protagonista ali).
 */
export function characterSlots(
  appearances: CharacterAppearances,
  format: "reel" | "carrossel" | "foto",
  kind: ContentKind,
  /** O dono pediu o personagem neste post: entra mesmo em vitrine (e abre/fecha o vídeo se tudo estiver desligado). */
  forced = false,
): { slots: Array<CharacterLine["slot"]>; reason: string } {
  if (format !== "reel") return { slots: [], reason: "O personagem só aparece em Reel (vídeo); carrossel e foto ficam com o produto." };
  const picked = (["gancho", "pip", "cta"] as const).filter((s) => appearances[s]);
  const on: Array<CharacterLine["slot"]> = picked.length ? picked : forced ? ["gancho", "cta"] : [];
  if (!on.length) return { slots: [], reason: "Todas as aparições do personagem estão desligadas." };
  if (forced) return { slots: on, reason: "Você pediu o personagem neste Reel: ele abre o vídeo e chama para a ação." };
  if (appearances.ninaDecide && kind === "vitrine")
    return { slots: [], reason: "Vitrine pura de produto: a Nina deixou o produto como protagonista, sem o personagem." };
  const where = on.map((s) => (s === "gancho" ? "abre o vídeo" : s === "pip" ? "comenta no canto" : "chama para a ação no final")).join(", ");
  return { slots: on, reason: `${KIND_LABEL[kind][0].toUpperCase()}${KIND_LABEL[kind].slice(1)}: o personagem ${where}.` };
}

/**
 * Personagem citado no pedido ("o 4", "Personagem 4", "Seu Bora"). Com um citado que existe, ele; sem
 * citação, o ativo; citado mas inexistente, o ativo com `missing` (o cartão diz qual vai).
 */
export function pickCharacter<T extends { name: string; active: boolean }>(
  chars: T[],
  text: string | undefined,
): { pick: T | undefined; named: boolean; missing?: string } {
  const active = chars.find((c) => c.active) ?? chars[0];
  const n = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  const t = ` ${n(text ?? "")} `;
  if (!t.trim()) return { pick: active, named: false };
  const byName = chars.find((c) => n(c.name) && t.includes(` ${n(c.name)} `));
  if (byName) return { pick: byName, named: true };
  // "o 4", "personagem 4", "número 4": o número do fim do nome.
  const num = /\b(?:personagem|mascote|influencer|avatar|boneco|numero|n|o|a)\s+(\d{1,2})\b/.exec(t)?.[1];
  if (num) {
    const byNum = chars.find((c) => new RegExp(`\\b${num}$`).test(n(c.name)));
    if (byNum) return { pick: byNum, named: true };
    if (/\b(?:personagem|mascote|influencer|avatar|boneco)\s+\d/.test(t)) return { pick: active, named: false, missing: `${num}` };
  }
  return { pick: active, named: false };
}

// ---------- falas ----------

export const LINE_MAX_WORDS: Record<CharacterLine["slot"], number> = { gancho: 12, pip: 8, cta: 10 };
const EXPRESSIONS = ["feliz", "surpreso", "piscadinha", "neutro"] as const;

/** Corta a fala no limite de palavras do slot (sem reticências: fala curta é o objetivo). */
export function clampLine(text: string, slot: CharacterLine["slot"]): string {
  const words = wordsOf(text.replace(/\s+/g, " ").replace(/["“”]/g, ""));
  return words.slice(0, LINE_MAX_WORDS[slot]).join(" ").replace(/[,;:–-]+$/, "");
}

export type DraftLine = { slot: string; text: string; takeIndex?: number; expression?: string };

/**
 * Normaliza o que veio da IA: só os slots permitidos, 1 gancho, até 2 PiPs (cortes 1+ válidos, sem
 * repetir corte), 1 CTA; fala no limite de palavras; expressão válida. `rejected` = falas que a trava
 * recusou (promessa, clichê, item esgotado) — entram as de reserva no lugar.
 */
export function sanitizeLines(
  drafts: DraftLine[],
  allowed: Array<CharacterLine["slot"]>,
  takes: number,
  fallback: CharacterLine[],
  rejected: (text: string) => boolean,
): CharacterLine[] {
  const out: CharacterLine[] = [];
  const usedTakes = new Set<number>();
  for (const slot of ["gancho", "pip", "cta"] as const) {
    if (!allowed.includes(slot)) continue;
    const max = slot === "pip" ? 2 : 1;
    const mine = drafts.filter((d) => d.slot === slot);
    let count = 0;
    for (const d of mine) {
      if (count >= max) break;
      const text = clampLine(d.text ?? "", slot);
      if (wordsOf(text).length < 2 || rejected(text)) continue;
      const line: CharacterLine = { slot, text };
      if (slot === "pip") {
        const ti = Number.isInteger(d.takeIndex) && d.takeIndex! >= 1 && d.takeIndex! < takes ? d.takeIndex! : undefined;
        if (ti === undefined || usedTakes.has(ti)) continue;
        usedTakes.add(ti);
        line.takeIndex = ti;
      }
      if (EXPRESSIONS.includes(d.expression as (typeof EXPRESSIONS)[number])) line.expression = d.expression as CharacterLine["expression"];
      out.push(line);
      count++;
    }
    // Nada aproveitável neste slot: usa a fala de reserva (já segura).
    if (!count) for (const f of fallback.filter((l) => l.slot === slot && !rejected(l.text)).slice(0, max)) out.push(f);
  }
  return out;
}

/** Falas de reserva (sem IA): o gancho e a chamada do próprio roteiro, na voz do personagem. */
export function fallbackLines(input: {
  hook: string;
  cta: string;
  overlays: string[];
  bordoes: string[];
  allowed: Array<CharacterLine["slot"]>;
}): CharacterLine[] {
  const lines: CharacterLine[] = [];
  const hook = clampLine(input.hook.replace(/[\p{Extended_Pictographic}️]/gu, "").trim(), "gancho");
  if (input.allowed.includes("gancho") && wordsOf(hook).length >= 2) lines.push({ slot: "gancho", text: hook, expression: "surpreso" });
  if (input.allowed.includes("pip")) {
    const i = input.overlays.findIndex((o, idx) => idx >= 1 && wordsOf(o).length >= 2);
    if (i >= 1) lines.push({ slot: "pip", takeIndex: i, text: clampLine(input.overlays[i], "pip"), expression: "feliz" });
  }
  const bordao = input.bordoes.map((b) => b.trim().replace(/[.!?]+$/, "")).find((b) => wordsOf(b).length >= 1 && wordsOf(b).length <= 4);
  const cta = clampLine(bordao ? `${input.cta.replace(/[.!]+$/, "")}, ${bordao}!` : input.cta, "cta");
  if (input.allowed.includes("cta") && wordsOf(cta).length >= 2) lines.push({ slot: "cta", text: cta, expression: "piscadinha" });
  return lines;
}

/** Schema do Gemini para as falas. */
export const characterLinesSchema = {
  type: "OBJECT",
  required: ["lines"],
  properties: {
    lines: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["slot", "text"],
        properties: {
          slot: { type: "STRING", enum: ["gancho", "pip", "cta"] },
          takeIndex: { type: "INTEGER" },
          text: { type: "STRING" },
          expression: { type: "STRING", enum: [...EXPRESSIONS] },
        },
      },
    },
  },
};

export function characterPrompt(config: CharacterConfig, business: { name: string; niche: string; tone: string }): string {
  const bordoes = config.personality.bordoes.filter(Boolean).slice(0, 5);
  return `Você escreve as falas de ${config.name}, o personagem/influencer digital do ${business.name} (${business.niche}). Tom do personagem: ${config.personality.tom || business.tone}.${bordoes.length ? ` Bordões (use no máximo 1, e só se couber natural): ${bordoes.join(" | ")}.` : ""}
Ele aparece pouco e fala curto, como gente de verdade gravando com o celular. Nada de locutor, nada de exagero.
REGRAS: gancho = até 12 palavras, abre o vídeo em até 3 segundos, puxa a atenção para o que aparece no 1º corte; pip = 1 ou 2 comentários de até 8 palavras sobre o que aparece NAQUELE corte (takeIndex ≥ 1); cta = até 10 palavras, chamada direta com o mesmo canal da chamada do post. Nunca prometa desconto, brinde, frete grátis ou prazo; nada de clichê ("venha conferir", "não perca"); não fale de nada que não esteja nos textos dos cortes. expression: feliz, surpreso, piscadinha ou neutro (uma por fala, combinando com ela).`;
}

// ---------- ligação com o criador (frente D) ----------

export type ActiveCharacter = {
  id: string;
  config: CharacterConfig;
  thumbnailUrl?: string;
  thumbnailAltUrl?: string;
  modelUrl?: string;
  portraits?: ReelCharacterInput["portraits"];
  faceKit?: FaceKit;
};

/** Retratos (URL do storage ou caminho público) → URLs que o destino alcança; sem o neutro, nada. */
export function resolvePortraits(
  urls: Partial<Record<PortraitKey, string | null | undefined>> | null | undefined,
  resolve: (u: string) => string | undefined,
): ReelCharacterInput["portraits"] {
  if (!urls?.neutro) return undefined;
  const neutro = resolve(urls.neutro);
  if (!neutro) return undefined;
  const out: NonNullable<ReelCharacterInput["portraits"]> = { neutro };
  for (const k of ["feliz", "falando", "piscando"] as const) {
    const u = urls[k] ? resolve(urls[k]!) : undefined;
    if (u) out[k] = u;
  }
  return out;
}

/** Base pública do site (de onde o render no servidor baixa as miniaturas prontas de public/). */
const siteBase = () => process.env.APP_URL || process.env.SITE_URL || undefined;

/** Personagem ativo do negócio (criador da frente D), com miniatura (URL absoluta) e modelo próprio em URL. */
export async function loadCharacter(
  ctx: Pick<ActionCtx, "runQuery">,
  businessId: Id<"businesses">,
  /** Personagem escolhido (citado pelo dono / gravado no roteiro): só vale se for deste negócio; senão, o ativo. */
  characterId?: string,
): Promise<ActiveCharacter | null> {
  try {
    const chosen = characterId ? await ctx.runQuery(internal.characters.get, { characterId: characterId as Id<"characters"> }).catch(() => null) : null;
    const row = chosen && chosen.businessId === businessId ? chosen : await ctx.runQuery(internal.characters.activeFor, { businessId });
    if (!row?.config) return null;
    const thumbnailUrl = absoluteThumbUrl(row.thumbnailUrl, siteBase());
    const thumbnailAltUrl = thumbnailUrl ? absoluteThumbUrl(row.thumbnailAltUrl, siteBase()) : undefined;
    const portraits = resolvePortraits(row.portraitUrls, (u) => absoluteThumbUrl(u, siteBase()));
    const faceKit = portraits ? await resolveFaceKit(row.faceKit ?? undefined, (u) => absoluteThumbUrl(u, siteBase())) : undefined;
    return {
      ...(portraits ? { portraits } : {}),
      ...(faceKit ? { faceKit } : {}),
      id: String(row._id),
      config: row.config,
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      ...(thumbnailAltUrl ? { thumbnailAltUrl } : {}),
      ...(row.modelUrl ? { modelUrl: row.modelUrl } : {}),
    };
  } catch {
    return null;
  }
}

/** Voz da fala (Gemini TTS da frente D). Com erro, a fala segue sem áudio (legenda palavra a palavra). */
export async function synthesizeLine(
  ctx: Pick<ActionCtx, "runAction">,
  businessId: Id<"businesses">,
  text: string,
  voice: { voiceName: string; stylePrompt?: string },
): Promise<{ storageId: string; ms: number; mouthCues?: MouthCue[] } | null> {
  try {
    const out = await ctx.runAction(internal.tts.synthesize, {
      businessId,
      text,
      voiceName: voice.voiceName,
      ...(voice.stylePrompt ? { stylePrompt: voice.stylePrompt } : {}),
      cache: true,
    });
    if (!out?.storageId || !(out.ms > 0)) return null;
    return { storageId: String(out.storageId), ms: out.ms, ...(out.mouthCues?.length ? { mouthCues: out.mouthCues } : {}) };
  } catch {
    return null;
  }
}

// ---------- (V1) narração contínua ----------

/** Roda `fn` em cada item com no máximo `limit` ao mesmo tempo (o TTS do Gemini devolve 429 em rajada). */
async function pool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

/**
 * (V2) Voz do Reel: UM roteiro de locução contínuo (lib/voiceScript) com as falas do personagem e a
 * narração dos cortes, escrito pelo Gemini (reserva: o texto da tela) e passado na trava; depois UMA
 * chamada de TTS para a locução inteira (tts.synthesizeScript), dividida pelos silêncios. Se a divisão não
 * for confiável, cai para 1 TTS por frase (com o mesmo roteiro contínuo). Falha do TTS: sem áudio (legenda).
 * Sem voz (`voice` null): falas do roteiro sem áudio e sem narração.
 */
export async function planVoice(
  ctx: Pick<ActionCtx, "runAction">,
  input: {
    businessId: Id<"businesses">;
    business: { name: string; niche: string; tone: string };
    config?: Pick<CharacterConfig, "name" | "personality">;
    voice: NarrationVoice | null;
    screen: VoiceScriptInput;
    rejected?: (text: string) => boolean;
    useLlm: boolean;
  },
): Promise<{ lines: CharacterLine[]; narration?: NarrationBlock[]; voiceScript: StoredVoiceScript }> {
  const slots = voiceSlots(input.screen);
  let draft: VoiceDraft | null = null;
  if (input.useLlm && slots.length) {
    try {
      draft = await geminiJson<VoiceDraft>({
        system: voiceScriptPrompt({
          business: input.business,
          characterName: input.config?.name,
          tom: input.config?.personality.tom,
          bordoes: input.config?.personality.bordoes,
        }),
        parts: [{ text: voiceScriptRequest(input.screen, slots) }],
        schema: voiceScriptSchema,
        temperature: 0.6,
        retries: 1,
        timeoutMs: 30_000,
      });
    } catch {
      draft = null;
    }
  }
  let script = sanitizeVoiceScript(draft, slots, postTextOf(input.screen), input.rejected);
  // 2ª etapa da trava: fato descritivo sem base no post (o regex só pega número e promessa). Falhou: segue.
  if (draft && script.by === "gemini") {
    try {
      const judged = await geminiJson<{ indices: number[] }>({
        system: GROUNDING_SYSTEM,
        parts: [{ text: groundingRequest(postTextOf(input.screen), script) }],
        schema: groundingSchema,
        temperature: 0,
        retries: 1,
        timeoutMs: 20_000,
      });
      script = applyGrounding(script, judged?.indices, slots);
    } catch {
      // Sem juiz: número e promessa já passaram pela trava determinística.
    }
  }
  const stored = (method: StoredVoiceScript["method"]): StoredVoiceScript => ({
    lines: script.lines
      .filter((l) => l.text)
      .map(({ role, takeIndex, speaker, text }) => ({ role, ...(takeIndex !== undefined ? { takeIndex } : {}), speaker, text })),
    by: script.by,
    method,
  });
  if (!input.voice) {
    const { lines } = scriptToVoice(script, []);
    return { lines: lines.map((l, i) => withActing(l, i)), voiceScript: stored("sem_voz") };
  }
  const voice = input.voice;
  // Frase sem nada falável (texto de tela só com emoji) fica fora da locução e sem áudio.
  const spoken = script.lines.map((l, i) => ({ i, text: spokenOf(l) })).filter((x) => x.text);
  const parts: Array<SpokenPart | null> = script.lines.map(() => null);
  let method: StoredVoiceScript["method"] = "continua";
  try {
    if (!spoken.length) throw new Error("nada a falar");
    const out = await ctx.runAction(internal.tts.synthesizeScript, {
      businessId: input.businessId,
      sentences: spoken.map((x) => x.text),
      voiceName: voice.voiceName,
      ...(voice.stylePrompt ? { stylePrompt: voice.stylePrompt } : {}),
    });
    if (out.parts)
      out.parts.forEach((p, k) => (parts[spoken[k].i] = { storageId: String(p.storageId), ms: p.ms, ...(p.mouthCues ? { mouthCues: p.mouthCues } : {}) }));
    else {
      // Divisão não confiável: mesmo roteiro, 1 TTS por frase (com cache).
      method = "por_frase";
      const each = await pool(spoken, 2, (x) => synthesizeLine(ctx, input.businessId, x.text, voice));
      each.forEach((p, k) => (parts[spoken[k].i] = p));
    }
  } catch {
    method = "sem_audio";
  }
  const { lines, narration } = scriptToVoice(script, parts);
  return { lines: lines.map((l, i) => withActing(l, i)), narration, voiceScript: stored(method) };
}

/** Blocos da narração com o áudio em URL (sem áudio, ou áudio que sumiu do storage: fica de fora). */
export async function narrationInput(
  script: Pick<CharacterScript, "narration"> | undefined,
  url: (id: string) => Promise<string | undefined>,
): Promise<ReelNarrationBlock[] | undefined> {
  if (!script?.narration?.length) return undefined;
  const blocks = await Promise.all(
    script.narration.map(async ({ audioStorageId, audioMs, ...b }) => {
      if (!audioStorageId || !audioMs) return null;
      const audioUrl = await url(audioStorageId).catch(() => undefined);
      return audioUrl ? { ...b, audioUrl, audioMs } : null;
    }),
  );
  const ok = blocks.filter((b): b is ReelNarrationBlock => b !== null);
  return ok.length ? ok : undefined;
}

/** Narração para o render no servidor (URL pública do storage). */
export async function reelNarrationInput(ctx: Pick<ActionCtx, "storage">, script: CharacterScript | undefined): Promise<ReelNarrationBlock[] | undefined> {
  return narrationInput(script, async (id) => (await ctx.storage.getUrl(id as Id<"_storage">)) ?? undefined);
}

/**
 * Personagem pronto para o inputProps do Reel: falas do post + config + miniatura e áudios em URL
 * pública (ctx.storage.getUrl). Sem falas ou sem personagem ativo: undefined (o Reel sai sem ele).
 */
export async function reelCharacterInput(
  ctx: Pick<ActionCtx, "runQuery" | "storage">,
  businessId: Id<"businesses">,
  script: CharacterScript | undefined,
): Promise<ReelCharacterInput | undefined> {
  if (!script?.lines.length) return undefined;
  const active = await loadCharacter(ctx, businessId, script.characterId);
  if (!active) return undefined;
  const url = async (id: string | undefined) => {
    if (!id) return undefined;
    try {
      return (await ctx.storage.getUrl(id as Id<"_storage">)) ?? undefined;
    } catch {
      return undefined;
    }
  };
  const lines = await Promise.all(
    script.lines.map(async (l) => {
      const audioUrl = await url(l.audioStorageId);
      // Áudio que sumiu do storage: a fala volta a ser só legenda (sem audioMs, o tempo vem das palavras).
      if (!audioUrl) {
        // Cues e atuação eram do áudio: o Reel refaz pelas palavras.
        const { audioStorageId: _id, audioMs: _ms, mouthCues: _c, acting: _a, ...rest } = l;
        void [_id, _ms, _c, _a];
        return rest;
      }
      // Atuação gravada antes da correção do início negativo: nenhum tempo abaixo de zero vai ao render.
      const acting = l.acting
        ? { ...l.acting, tilts: l.acting.tilts.map((x) => ({ a: Math.max(0, x.a), b: Math.max(0, x.b) })), nods: l.acting.nods.map((n) => Math.max(0, n)), blinks: l.acting.blinks.map((n) => Math.max(0, n)) }
        : undefined;
      return { ...l, ...(acting ? { acting } : {}), audioUrl };
    }),
  );
  return {
    name: active.config.name,
    config: active.config,
    lines,
    ...(active.thumbnailUrl ? { thumbnailUrl: active.thumbnailUrl } : {}),
    ...(active.thumbnailAltUrl ? { thumbnailAltUrl: active.thumbnailAltUrl } : {}),
    ...(active.modelUrl ? { modelUrl: active.modelUrl } : {}),
    ...(active.portraits ? { portraits: active.portraits } : {}),
    ...(active.faceKit ? { faceKit: active.faceKit } : {}),
  };
}

/**
 * Marca, link do CTA e personagem do Reel lidos direto do banco (query pública do Estúdio): a MESMA
 * montagem do render no servidor (convex/render.ts), para o preview e o MP4 no navegador baterem.
 */
export async function reelExtrasFor(ctx: QueryCtx, post: Doc<"posts">): Promise<ReelExtras> {
  const business = await ctx.db.get(post.businessId);
  const out: ReelExtras = {};
  // E2: estilo visual do post (o Clássico não precisa ir no inputProps).
  if (post.look && post.look.id !== "classico") out.look = post.look.id;
  const direcao = post.format === "reel" ? direcaoDoPost(post) : undefined;
  if (direcao) out.direcao = direcao;
  if (business) {
    out.brandName = business.name;
    // S2: cor, fontes e logo do tema padrão da Identidade da Casa (nada sem identidade confirmada).
    // S-03: post aprovado usa a marca congelada na aprovação.
    Object.assign(out, post.reelBrand ?? reelBrandOf(business.brandKit));
    const link = ctaLink(post.cta.channel, business.ctas);
    if (link) out.ctaUrl = link;
  }
  const script = post.characterScript;
  if (post.format !== "reel") return out;
  // (V1) Narração: independe de o personagem aparecer (o Nina pode tirá-lo da tela e a voz seguir lendo).
  const narration = await narrationInput(script, async (id) => {
    const sid = ctx.db.system.normalizeId("_storage", id);
    return sid ? ((await ctx.storage.getUrl(sid)) ?? undefined) : undefined;
  });
  if (narration) out.narration = narration;
  if (!script?.lines.length) return out;
  // O personagem do roteiro (o dono pode ter citado um que não é o ativo); sem ele, o ativo.
  const sid = script.characterId ? ctx.db.normalizeId("characters", script.characterId) : null;
  const own = sid ? await ctx.db.get(sid) : null;
  const doc =
    own && own.businessId === post.businessId
      ? own
      : await ctx.db
          .query("characters")
          .withIndex("by_business_active", (q) => q.eq("businessId", post.businessId).eq("active", true))
          .first();
  if (!doc) return out;
  const config = normalizeConfig(doc.config);
  const url = async (id: string | undefined) => {
    const sid = id ? ctx.db.system.normalizeId("_storage", id) : null;
    return sid ? ((await ctx.storage.getUrl(sid)) ?? undefined) : undefined;
  };
  const lines = await Promise.all(
    script.lines.map(async (l) => {
      const audioUrl = await url(l.audioStorageId);
      if (audioUrl) return { ...l, audioUrl };
      const { audioStorageId: _id, audioMs: _ms, mouthCues: _c, acting: _a, ...rest } = l;
      void [_id, _ms, _c, _a];
      return rest;
    }),
  );
  // Miniatura do criador (storage) ou, sem ela, a pronta de public/ (caminho relativo: aqui é o navegador).
  const stored = await url(config.thumbnailStorageId);
  const thumbnailUrl = stored ?? config.thumbnailUrl;
  const thumbnailAltUrl = stored ? undefined : thumbVariant(config.thumbnailUrl);
  const modelUrl = baseModelOf(config.baseModel).kind === "proprio" ? await url(config.baseModel) : undefined;
  // Retratos de estúdio: storage → URL; caminho público (demo) fica relativo (aqui é o navegador).
  const p = config.portraits;
  const portraitUrls: Partial<Record<PortraitKey, string | undefined>> = {};
  if (p) for (const [k, v] of Object.entries(p) as Array<[PortraitKey, string]>) portraitUrls[k] = v.startsWith("/") ? v : await url(v);
  const portraits = resolvePortraits(portraitUrls, (u) => u);
  const faceKit = portraits ? await resolveFaceKit(config.faceKit, (v) => (v.startsWith("/") ? v : url(v))) : undefined;
  out.character = {
    ...(portraits ? { portraits } : {}),
    ...(faceKit ? { faceKit } : {}),
    name: config.name,
    config,
    lines,
    ...(thumbnailUrl ? { thumbnailUrl } : {}),
    ...(thumbnailAltUrl ? { thumbnailAltUrl } : {}),
    ...(modelUrl ? { modelUrl } : {}),
  };
  return out;
}

/** Fala com a trilha de atuação (sobrancelhas, acenos, piscadas) gerada pelas regras de lib/acting. */
export function withActing(line: CharacterLine, seed = 0): CharacterLine {
  const acting = buildActing({ text: line.text, durationMs: speechMs(line), cues: line.mouthCues, expression: line.expression, seed });
  return { ...line, acting };
}

/** Script final (com ou sem falas): o `reason` aparece para o dono no post. */
export const scriptOf = (
  characterId: string,
  lines: CharacterLine[],
  reason: string,
  narration?: NarrationBlock[],
  voiceScript?: StoredVoiceScript,
): CharacterScript => ({
  characterId,
  lines,
  reason,
  ...(narration?.length ? { narration } : {}),
  ...(voiceScript ? { voiceScript } : {}),
});

// ---------- roteiro completo (chamado pela Nina depois de gravar o post) ----------

/**
 * Roteiro do personagem para um post: decide se/onde ele aparece e (V2) escreve UM roteiro de locução
 * contínuo com as falas dele e a narração dos cortes, na mesma voz (planVoice). Sem personagem ativo: null.
 */
export async function planCharacterScript(
  ctx: Pick<ActionCtx, "runQuery" | "runAction">,
  input: {
    businessId: Id<"businesses">;
    business: { name: string; niche: string; tone: string };
    format: "reel" | "carrossel" | "foto";
    kind: ContentKind;
    hook: string;
    cta: { channel: string; text: string };
    overlays: string[];
    /** (V2) Duração (s) de cada corte: orçamento de palavras da frase do corte. */
    takeSeconds?: number[];
    caption?: string;
    /** (V2) Descrição da mídia de cada corte. */
    media?: string[];
    /** true = a fala não pode ir ao ar (promessa inventada, clichê, item esgotado). */
    rejected: (text: string) => boolean;
    useLlm: boolean;
    /** O dono pediu o personagem: ele entra mesmo onde a Nina o deixaria de fora. */
    forced?: boolean;
    /** Personagem citado pelo dono (senão, o ativo). */
    characterId?: string;
  },
): Promise<CharacterScript | null> {
  const active = await loadCharacter(ctx, input.businessId, input.characterId);
  if (!active) return null;
  const { config } = active;
  const { slots, reason } = characterSlots(config.appearances, input.format, input.kind, input.forced);
  if (input.format !== "reel") return scriptOf(active.id, [], reason);
  // Narração na MESMA voz do personagem (voz "nenhuma": sem narração; regra em lib/narration). Vale também
  // quando ele fica fora da tela neste post: a voz dele segue contando.
  const { voice } = narrationVoice(config);
  // Mesmo corte que o post grava (nina.ts: cut(hook, 140), cut(ctaText, 80)): o `source` bate com a tela.
  const screen: VoiceScriptInput = {
    hook: corta(input.hook.trim(), 140),
    overlays: input.overlays,
    takeSeconds: input.takeSeconds ?? input.overlays.map(() => 3),
    cta: corta(input.cta.text.trim(), 80),
    caption: input.caption,
    media: input.media,
    slots,
  };
  const out = await planVoice(ctx, {
    businessId: input.businessId,
    business: input.business,
    config,
    voice,
    screen,
    rejected: input.rejected,
    useLlm: input.useLlm,
  });
  const why = slots.length && !out.lines.length ? "O personagem ficou de fora: nenhuma fala passou na trava do texto." : reason;
  return scriptOf(active.id, out.lines, why, out.narration, out.voiceScript);
}
