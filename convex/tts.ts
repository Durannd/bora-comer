// Voz do personagem (Gemini TTS). `synthesize` é o motor (o Reel chama por internal.tts.synthesize) e cobra
// 1 unidade do orçamento do negócio; `sample` é o botão "Ouvir amostra" do criador (o WAV some em 30 min).
// API atual: Interactions (/v1beta/interactions) devolve WAV 24 kHz mono 16-bit; se o modelo configurado
// não aceitar, cai no generateContent legado (PCM cru) e o WAV é montado aqui (convex/lib/wav).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx } from "./_generated/server";
import { MAX_STYLE_CHARS, MAX_TTS_CHARS, TTS_MODEL_DEFAULT, TTS_VOICE_NAMES } from "./lib/characterCatalog";
import { GeminiError, hasGemini, isRetryable } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import { tenantAction } from "./lib/tenancy";
import type { MouthCue } from "./lib/contracts/character";
import { mouthCuesValidator } from "./lib/reelValidators";
import { mouthCuesFromWav } from "./lib/visemes";
import { ensureWav, rateFromMime, trimWavSilence } from "./lib/wav";

const SAMPLE_TTL_MS = 30 * 60000;
const LEGACY_TTS_MODEL = "gemini-3.1-flash-tts-preview";

const clean = (s: string | undefined, max: number) => (s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function post(url: string, body: unknown, timeoutMs: number): Promise<Response> {
  const key = process.env.GEMINI_API_KEY;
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
  throw new GeminiError(`Gemini TTS HTTP ${response.status}: ${body.replace(/\s+/g, " ").slice(0, 200)}`, response.status >= 500);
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

/** generateContent legado (PCM cru 24 kHz). */
async function viaGenerateContent(model: string, text: string, voice: string, style: string): Promise<Uint8Array> {
  const response = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      contents: [{ role: "user", parts: [{ text: style ? `Fale de forma ${style}: ${text}` : text }] }],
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

/** Fala → WAV. Tenta a API atual (com 1 retentativa) e, se o pedido for recusado (4xx), o formato legado. */
export async function speak(text: string, voice: string, style: string): Promise<{ wav: Uint8Array; ms: number }> {
  const model = process.env.GEMINI_TTS_MODEL || TTS_MODEL_DEFAULT;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return ensureWav(await viaInteractions(model, text, voice, style));
    } catch (error) {
      lastError = error;
      if (!isRetryable(error)) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
  if (lastError instanceof GeminiError && /HTTP (400|404)/.test(lastError.message)) {
    return ensureWav(await viaGenerateContent(process.env.GEMINI_TTS_LEGACY_MODEL || LEGACY_TTS_MODEL, text, voice, style));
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

/** Chave do cache da voz: SHA-256 de voz|estilo|texto (o texto já normalizado). */
export async function ttsCacheKey(voiceName: string, style: string, line: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${voiceName}|${style}|${line}`));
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
    out = trimWavSilence((await speak(line, voiceName, style)).wav);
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
    const { storageId, ms } = await synthesizeWith(ctx, { businessId, text, voiceName, stylePrompt });
    await ctx.scheduler.runAfter(SAMPLE_TTL_MS, internal.tts.discard, { storageId });
    const url = await ctx.storage.getUrl(storageId);
    if (!url) throw new ConvexError("Não consegui tocar a amostra.");
    return { url, ms };
  },
});
