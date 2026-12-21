// Voz do personagem (Gemini TTS). `synthesize` é o motor (o Reel chama por internal.tts.synthesize) e cobra
// 1 unidade do orçamento do negócio; `sample` é o botão "Ouvir amostra" do criador (o WAV some em 30 min).
// API atual: Interactions (/v1beta/interactions) devolve WAV 24 kHz mono 16-bit; se o modelo configurado
// não aceitar, cai no generateContent legado (PCM cru) e o WAV é montado aqui (convex/lib/wav).
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { MAX_STYLE_CHARS, MAX_TTS_CHARS, TTS_MODEL_DEFAULT, TTS_VOICE_NAMES } from "./lib/characterCatalog";
import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL, GeminiError, geminiKey, geminiUrl, hasGemini, isRetryable } from "./lib/gemini";
import { exigePersonagem } from "./lib/limites";
import { consumeBudget } from "./lib/protect";
import { tenantAction } from "./lib/tenancy";
import type { MouthCue } from "./lib/contracts/character";
import { mouthCuesValidator } from "./lib/reelValidators";
import { mouthCuesFromWav } from "./lib/visemes";
import { ensureWav, rateFromMime, splitSpeech, trimWavSilence } from "./lib/wav";
import {
  CONTINUOUS_STYLE,
  ESCUTA_PROMPT,
  escutaSchema,
  joinForSpeech,
  parseTimings,
  PAUSE_TAG,
  SCRIPT_STYLE_MAX,
  SCRIPT_TTS_MAX_CHARS,
  sentenceWeights,
  TIMING_MODEL_DEFAULT,
  timingPrompt,
  timingSchema,
  vozForaDoRoteiro,
} from "./lib/voiceScript";

const SAMPLE_TTL_MS = 30 * 60000;
const LEGACY_TTS_MODEL = "gemini-3.1-flash-tts-preview";

const clean = (s: string | undefined, max: number) => corta((s ?? "").replace(/\s+/g, " ").trim(), max);

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function post(url: string, body: unknown, timeoutMs: number): Promise<Response> {
  const key = geminiKey();
  if (!key) throw new GeminiError("GEMINI_API_KEY não configurada no Convex.", false);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (controller.signal.aborted) throw new GeminiError("A voz demorou demais para ficar pronta.", true);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function fail(response: Response): Promise<never> {
  const body = await response.text().catch(() => "");
  if (response.status === 401 || response.status === 403) throw new GeminiError("A chave do Gemini não foi aceita.", false);
  if (response.status === 429) throw new GeminiError("Cota do Gemini atingida (HTTP 429).", true);
  throw new GeminiError(`Gemini TTS HTTP ${response.status}: ${corta(body.replace(/\s+/g, " "), 200)}`, response.status >= 500);
}

type InteractionsResponse = { steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string; mime_type?: string }> }> };
type LegacyResponse = { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }> } }> };

/** Interactions API (docs de speech generation, nov/2026). */
async function viaInteractions(model: string, text: string, voice: string, style: string): Promise<Uint8Array> {
  const response = await post(
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    {
      model,
      input: [
        {
          type: "user_input",
          content: [{ type: "text", text, ...(style ? { annotations: [{ type: "speech_metadata", style }] } : {}) }],
        },
      ],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice }] },
    },
    60000,
  );
  if (!response.ok) await fail(response);
  const data = (await response.json()) as InteractionsResponse;
  const audio = (data.steps ?? [])
    .filter((s) => s.type === "model_output")
    .flatMap((s) => s.content ?? [])
    .filter((c) => c.type === "audio" && c.data)
    .pop();
  if (!audio?.data) throw new GeminiError("O Gemini não devolveu áudio.", true);
  return base64ToBytes(audio.data);
}

/**
 * generateContent legado (PCM cru 24 kHz). Só recebe a fala: aqui não há campo separado para o tom, e o tom colado no
 * texto já foi lido em voz alta num Reel publicado.
 */
async function viaGenerateContent(model: string, text: string, voice: string): Promise<Uint8Array> {
  const response = await post(
    geminiUrl(model),
    {
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
    },
    60000,
  );
  if (!response.ok) await fail(response);
  const data = (await response.json()) as LegacyResponse;
  const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new GeminiError("O Gemini não devolveu áudio.", true);
  return ensureWav(base64ToBytes(inline.data), rateFromMime(inline.mimeType)).wav;
}

/** O que se ouve no áudio, sem dizer ao modelo o que era esperado. null = não deu para ouvir. */
async function ouvir(wav: Uint8Array): Promise<string | null> {
  const body = {
    contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: bytesToBase64(wav) } }, { text: ESCUTA_PROMPT }] }],
    generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: escutaSchema },
  };
  for (const model of [process.env.GEMINI_TIMING_MODEL || TIMING_MODEL_DEFAULT, GEMINI_MODEL, GEMINI_FALLBACK_MODEL]) {
    if (model === "off") continue;
    try {
      const response = await post(geminiUrl(model), body, 45000);
      if (!response.ok) continue;
      const data = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const falado = (JSON.parse(data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "") as { falado?: unknown }).falado;
      if (typeof falado === "string") return falado;
    } catch {
      // Tenta o próximo modelo.
    }
  }
  return null;
}

/**
 * Fala gerada e ouvida antes de usar: disse algo fora do roteiro, faz de novo uma vez. Continuou errada, ou não deu
 * para conferir: sem voz (o Reel sai com legenda). Áudio não conferido nunca chega ao post.
 */
async function falaConferida(text: string, voice: string, style: string): Promise<{ wav: Uint8Array; ms: number }> {
  const roteiro = text.replaceAll(PAUSE_TAG, " ");
  let motivo = "";
  for (let i = 0; i < 2; i++) {
    const out = trimWavSilence((await speak(text, voice, style)).wav);
    const ouvido = await ouvir(out.wav);
    if (ouvido === null) throw new Error("não deu para conferir a voz");
    const problema = vozForaDoRoteiro(roteiro, ouvido);
    if (!problema) return out;
    motivo = problema;
    console.warn("tts.reprovada", problema);
  }
  throw new Error(`voz reprovada: ${motivo}`);
}

/** Fala → WAV. Tenta a API atual (com 1 retentativa) e, se o pedido for recusado (4xx), o formato legado. */
async function speak(text: string, voice: string, style: string): Promise<{ wav: Uint8Array; ms: number }> {
  const model = process.env.GEMINI_TTS_MODEL || TTS_MODEL_DEFAULT;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // A Interactions API é só da Gemini API; na Vertex, o mesmo modelo atende por generateContent.
      if (process.env.GEMINI_VERTEX_KEY) return ensureWav(await viaGenerateContent(model, text, voice));
      return ensureWav(await viaInteractions(model, text, voice, style));
    } catch (error) {
      lastError = error;
      if (!isRetryable(error)) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  // Pedido recusado (4xx) ou cota do modelo atual estourada (429): o modelo legado tem cota própria.
  if (!process.env.GEMINI_VERTEX_KEY && lastError instanceof GeminiError && /HTTP (400|404|429)/.test(lastError.message)) {
    return ensureWav(await viaGenerateContent(process.env.GEMINI_TTS_LEGACY_MODEL || LEGACY_TTS_MODEL, text, voice));
  }
  throw lastError instanceof Error ? lastError : new Error("Falha no TTS.");
}

const synthArgs = {
  businessId: v.id("businesses"),
  text: v.string(),
  voiceName: v.string(),
  stylePrompt: v.optional(v.string()),
  /** (V1) Reaproveita o WAV de (texto, voz) já gerado para o negócio, sem cobrar de novo. */
  cache: v.optional(v.boolean()),
};

/**
 * Motor da voz: gera o WAV, guarda no storage e devolve {storageId, ms}. Cobra 1 unidade do orçamento.
 * Erros como ConvexError com texto de dono. Quem guarda o storageId é responsável por apagá-lo.
 */
export const synthesize = internalAction({
  args: synthArgs,
  handler: async (ctx, args): Promise<{ storageId: Id<"_storage">; ms: number; mouthCues?: MouthCue[] }> => synthesizeWith(ctx, args),
});

/** Chave do cache da voz: SHA-256 de voz|estilo|texto (o texto já normalizado). "conferida" deixa para trás o áudio de antes da escuta. */
export async function ttsCacheKey(voiceName: string, style: string, line: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`conferida|${voiceName}|${style}|${line}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function synthesizeWith(
  ctx: ActionCtx,
  {
    businessId,
    text,
    voiceName,
    stylePrompt,
    cache,
  }: { businessId: Id<"businesses">; text: string; voiceName: string; stylePrompt?: string; cache?: boolean },
): Promise<{ storageId: Id<"_storage">; ms: number; mouthCues?: MouthCue[] }> {
  const line = clean(text, MAX_TTS_CHARS);
  if (!line) throw new ConvexError("Escreva o que o personagem vai falar.");
  if (!TTS_VOICE_NAMES.includes(voiceName)) throw new ConvexError("Voz desconhecida.");
  const style = clean(stylePrompt, MAX_STYLE_CHARS);
  // Cache por (texto, voz): o WAV já existe → devolve sem chamar o Gemini nem cobrar. A amostra do criador
  // não usa (o WAV dela é apagado em 30 min).
  const key = cache ? await ttsCacheKey(voiceName, style, line) : null;
  if (key) {
    const hit = await ctx.runQuery(internal.tts.cached, { businessId, key });
    if (hit) return { storageId: hit.storageId, ms: hit.ms, ...(hit.mouthCues?.length ? { mouthCues: hit.mouthCues } : {}) };
  }
  if (!hasGemini()) throw new ConvexError("A voz precisa do Gemini configurado. Use legenda por enquanto.");
  await ctx.runMutation(internal.tts.charge, { businessId });
  let out: { wav: Uint8Array; ms: number };
  try {
    // Sem o silêncio que o modelo põe antes/depois: a pausa entre falas é a que o Reel planejou.
    out = await falaConferida(line, voiceName, style);
  } catch (error) {
    console.error("tts.synthesize", (error as Error).message);
    throw new ConvexError("Não consegui gerar a voz agora. Tente de novo em instantes.");
  }
  const storageId = await ctx.storage.store(new Blob([out.wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
  // (D5) Boca pela voz: visemas do PCM, em código puro (sem Rhubarb). Falhou: o Reel usa o envelope.
  let mouthCues: MouthCue[] = [];
  try {
    mouthCues = mouthCuesFromWav(out.wav);
  } catch (error) {
    console.warn("tts.mouthCues", (error as Error).message);
  }
  if (key) await ctx.runMutation(internal.tts.remember, { businessId, key, storageId, ms: out.ms, ...(mouthCues.length ? { mouthCues } : {}) });
  return mouthCues.length ? { storageId, ms: out.ms, mouthCues } : { storageId, ms: out.ms };
}

// ---------- (V2) locução inteira numa chamada só ----------

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Fim de cada frase (ms) segundo o Gemini ouvindo a locução; null se não der (a divisão usa a proporção do texto). */
async function heardEnds(wav: Uint8Array, sentences: string[]): Promise<number[] | null> {
  if (sentences.length < 2) return [];
  const model = process.env.GEMINI_TIMING_MODEL || TIMING_MODEL_DEFAULT;
  try {
    const response = await post(
      geminiUrl(model),
      {
        contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/wav", data: bytesToBase64(wav) } }, { text: timingPrompt(sentences) }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json", responseSchema: timingSchema },
      },
      45000,
    );
    if (!response.ok) return null;
    const data = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    return parseTimings(JSON.parse(text), sentences.length);
  } catch {
    return null;
  }
}

type ScriptPart = { storageId: Id<"_storage">; ms: number; mouthCues?: MouthCue[] };

/**
 * (V2) Locução do Reel numa chamada só de TTS (a entonação flui de uma frase para a outra), com pausa
 * marcada entre as frases; o WAV é dividido nos silêncios (lib/wav: splitSpeech, guiado pelos tempos que
 * o Gemini ouve) e cada frase vira um WAV próprio com a boca calculada sobre o trecho. Cobra 1 unidade.
 * `parts: null` = a divisão não ficou confiável (ou o texto passou do teto): quem chama sintetiza frase a
 * frase. Erro do TTS (cota, rede) sobe como ConvexError: repetir N chamadas bateria na mesma parede.
 */
export const synthesizeScript = internalAction({
  args: { businessId: v.id("businesses"), sentences: v.array(v.string()), voiceName: v.string(), stylePrompt: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ parts: ScriptPart[] | null; how: string }> => {
    const sentences = args.sentences.map((s) => clean(s, MAX_TTS_CHARS)).filter(Boolean);
    if (!sentences.length || sentences.length !== args.sentences.length) return { parts: null, how: "frase vazia" };
    if (!TTS_VOICE_NAMES.includes(args.voiceName)) throw new ConvexError("Voz desconhecida.");
    const text = joinForSpeech(sentences);
    if (text.length > SCRIPT_TTS_MAX_CHARS) return { parts: null, how: "locução longa demais" };
    const style = clean(`${CONTINUOUS_STYLE} ${clean(args.stylePrompt, MAX_STYLE_CHARS)}`, SCRIPT_STYLE_MAX);
    const key = await ttsCacheKey(args.voiceName, style, text);
    const hits = await Promise.all(sentences.map((_, i) => ctx.runQuery(internal.tts.cached, { businessId: args.businessId, key: `${key}#${i}` })));
    if (hits.every(Boolean))
      return { parts: hits.map((h) => ({ storageId: h!.storageId, ms: h!.ms, ...(h!.mouthCues?.length ? { mouthCues: h!.mouthCues } : {}) })), how: "cache" };
    if (!hasGemini()) throw new ConvexError("A voz precisa do Gemini configurado. Use legenda por enquanto.");
    await ctx.runMutation(internal.tts.charge, { businessId: args.businessId });
    let wav: Uint8Array;
    try {
      wav = (await falaConferida(text, args.voiceName, style)).wav;
    } catch (error) {
      console.error("tts.synthesizeScript", (error as Error).message);
      throw new ConvexError("Não consegui gerar a voz agora. Tente de novo em instantes.");
    }
    const ends = await heardEnds(wav, sentences);
    const pieces = splitSpeech(wav, sentenceWeights(sentences), ends ?? undefined);
    if (!pieces) return { parts: null, how: "divisão por silêncio falhou" };
    const parts: ScriptPart[] = [];
    for (const [i, piece] of pieces.entries()) {
      const storageId = await ctx.storage.store(new Blob([piece.wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
      let mouthCues: MouthCue[] = [];
      try {
        mouthCues = mouthCuesFromWav(piece.wav);
      } catch {
        mouthCues = [];
      }
      await ctx.runMutation(internal.tts.remember, {
        businessId: args.businessId,
        key: `${key}#${i}`,
        storageId,
        ms: piece.ms,
        ...(mouthCues.length ? { mouthCues } : {}),
      });
      parts.push({ storageId, ms: piece.ms, ...(mouthCues.length ? { mouthCues } : {}) });
    }
    return { parts, how: ends ? "silêncio + tempos ouvidos" : "silêncio + proporção do texto" };
  },
});

/** Ouve a voz já gravada nos Reels e diz quais trechos fogem do roteiro. Só lê. `npx convex run tts:conferirVozes '{"postIds":[…]}'` */
export const conferirVozes = internalAction({
  args: { postIds: v.array(v.id("posts")) },
  handler: async (ctx, { postIds }): Promise<Array<{ postId: string; texto: string; ouvido: string | null; problema: string | null }>> => {
    const trechos: Array<{ postId: string; texto: string; audio: Id<"_storage"> }> = (
      await Promise.all(postIds.map((postId) => ctx.runQuery(internal.tts.vozesDoPost, { postId })))
    ).flat();
    const fila = [...trechos.entries()];
    const out: Array<{ postId: string; texto: string; ouvido: string | null; problema: string | null }> = [];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let item = fila.shift(); item; item = fila.shift()) {
          const [i, { postId, texto, audio }] = item;
          const blob = await ctx.storage.get(audio);
          const ouvido = blob ? await ouvir(new Uint8Array(await blob.arrayBuffer())) : null;
          out[i] = { postId, texto, ouvido, problema: ouvido === null ? "não deu para conferir" : vozForaDoRoteiro(texto, ouvido) };
        }
      }),
    );
    return out;
  },
});

export const vozesDoPost = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const script = (await ctx.db.get(postId))?.characterScript;
    const vistos = new Map<string, { postId: string; texto: string; audio: Id<"_storage"> }>();
    for (const l of [...(script?.narration ?? []), ...(script?.lines ?? [])])
      if (l.audioStorageId) vistos.set(l.audioStorageId, { postId, texto: l.text, audio: l.audioStorageId as Id<"_storage"> });
    return [...vistos.values()];
  },
});

/** WAV já gerado para (texto, voz) neste negócio, se o arquivo ainda existe no storage. */
export const cached = internalQuery({
  args: { businessId: v.id("businesses"), key: v.string() },
  handler: async (ctx, { businessId, key }) => {
    const row = await ctx.db
      .query("ttsCache")
      .withIndex("by_business_key", (q) => q.eq("businessId", businessId).eq("key", key))
      .first();
    if (!row || !(await ctx.db.system.get(row.storageId))) return null;
    return { storageId: row.storageId, ms: row.ms, ...(row.mouthCues ? { mouthCues: row.mouthCues } : {}) };
  },
});

export const remember = internalMutation({
  args: { businessId: v.id("businesses"), key: v.string(), storageId: v.id("_storage"), ms: v.number(), mouthCues: v.optional(mouthCuesValidator) },
  handler: async (ctx, args) => {
    const old = await ctx.db
      .query("ttsCache")
      .withIndex("by_business_key", (q) => q.eq("businessId", args.businessId).eq("key", args.key))
      .first();
    if (old) await ctx.db.patch(old._id, { storageId: args.storageId, ms: args.ms, mouthCues: args.mouthCues, createdAt: Date.now() });
    else await ctx.db.insert("ttsCache", { ...args, createdAt: Date.now() });
  },
});

export const charge = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => consumeBudget(ctx, businessId, 1),
});

export const discard = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    await ctx.storage.delete(storageId).catch(() => undefined);
  },
});

/** "Ouvir amostra" do criador: devolve a URL do WAV (apagado em 30 min). */
export const sample = tenantAction({
  perm: "conteudo_criar",
  args: { text: v.string(), voiceName: v.string(), stylePrompt: v.optional(v.string()) },
  handler: async (ctx, { businessId, text, voiceName, stylePrompt }): Promise<{ url: string; ms: number }> => {
    exigePersonagem(ctx.tenant.business);
    const { storageId, ms } = await synthesizeWith(ctx, { businessId, text, voiceName, stylePrompt });
    await ctx.scheduler.runAfter(SAMPLE_TTL_MS, internal.tts.discard, { storageId });
    const url = await ctx.storage.getUrl(storageId);
    if (!url) throw new ConvexError("Não consegui tocar a amostra.");
    return { url, ms };
  },
});
