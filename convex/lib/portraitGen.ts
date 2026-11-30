// Geração do conjunto de retratos (frente D4): chama o modelo de imagem do Gemini (REST generateContent com
// saída IMAGE) e devolve os bytes crus (JPEG) do neutro + expressões. Sem Convex aqui: a ação
// (convex/portraits.ts) e o script da demo usam a mesma função. Recorte e enquadramento: lib/portraitImage.
import type { CharacterConfig, PortraitKey, PortraitStyle } from "./contracts/character";
import { GeminiError } from "./gemini";
import { expressionPrompt, IMAGE_MODEL_DEFAULT, neutralPrompt, PORTRAIT_KEYS } from "./portraitPrompt";

export type RefImage = { mimeType: string; data: string /* base64 */ };
export type ImageUsage = { promptTokens: number; outputTokens: number; thoughtTokens: number };
export type RawPortrait = { key: PortraitKey; bytes: Uint8Array; mimeType: string };

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

type ImageResponse = {
  candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> } }>;
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  promptFeedback?: { blockReason?: string };
};

/** Uma imagem: referências + texto → bytes. Erro com `retryable` (503/429/timeout). */
export async function generateImage(opts: {
  apiKey: string;
  model?: string;
  refs: RefImage[];
  prompt: string;
  timeoutMs?: number;
  /** Proporção da saída (padrão 1:1, a dos retratos). I2: a foto melhorada mantém a proporção da original. */
  aspectRatio?: string;
}): Promise<{ bytes: Uint8Array; mimeType: string; usage: ImageUsage }> {
  const model = opts.model || IMAGE_MODEL_DEFAULT;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120_000);
  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      signal: controller.signal,
      headers: { "x-goog-api-key": opts.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [...opts.refs.map((r) => ({ inlineData: r })), { text: opts.prompt }] }],
        generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: opts.aspectRatio ?? "1:1" } },
      }),
    });
  } catch (error) {
    if (controller.signal.aborted) throw new GeminiError("O gerador de imagem demorou demais.", true);
    throw error;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 401 || res.status === 403) throw new GeminiError("A chave do Gemini não foi aceita.", false);
    if (res.status === 429) throw new GeminiError("Cota do gerador de imagem atingida (HTTP 429).", true);
    throw new GeminiError(`Gemini imagem HTTP ${res.status}: ${body.replace(/\s+/g, " ").slice(0, 200)}`, res.status >= 500);
  }
  const data = (await res.json()) as ImageResponse;
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData?.data)?.inlineData;
  if (!img) {
    const why = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason || "sem imagem";
    // Bloqueio por política não melhora tentando de novo; "sem imagem" às vezes sim.
    throw new GeminiError(`O gerador não devolveu imagem (${why}).`, !data.promptFeedback?.blockReason);
  }
  const u = data.usageMetadata ?? {};
  return {
    bytes: b64ToBytes(img.data),
    mimeType: img.mimeType,
    usage: { promptTokens: u.promptTokenCount ?? 0, outputTokens: u.candidatesTokenCount ?? 0, thoughtTokens: u.thoughtsTokenCount ?? 0 },
  };
}

export async function withRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (!(error instanceof GeminiError && error.retryable) || i === retries) break;
      await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
    }
  }
  throw last;
}

/**
 * Conjunto: o neutro a partir das referências (render 3D e/ou selfie) e, com ele como ÚNICA referência,
 * as expressões em paralelo (edições: mesma pose e enquadramento). Expressão que falha não derruba o
 * conjunto (o Reel usa o neutro no lugar); o neutro falhando, sim.
 */
export async function generatePortraitSet(opts: {
  apiKey: string;
  model?: string;
  config: CharacterConfig;
  style: PortraitStyle;
  render?: RefImage;
  selfie?: RefImage;
}): Promise<{ raw: RawPortrait[]; usage: ImageUsage; failed: PortraitKey[] }> {
  const refs = [opts.render, opts.selfie].filter((r): r is RefImage => Boolean(r));
  const usage: ImageUsage = { promptTokens: 0, outputTokens: 0, thoughtTokens: 0 };
  const add = (u: ImageUsage) => {
    usage.promptTokens += u.promptTokens;
    usage.outputTokens += u.outputTokens;
    usage.thoughtTokens += u.thoughtTokens;
  };
  const neutral = await withRetry(() =>
    generateImage({
      apiKey: opts.apiKey,
      model: opts.model,
      refs,
      prompt: neutralPrompt(opts.config, opts.style, { hasRender: Boolean(opts.render), hasSelfie: Boolean(opts.selfie) }),
    }),
  );
  add(neutral.usage);
  const neutralRef: RefImage = { mimeType: neutral.mimeType, data: bytesToB64(neutral.bytes) };
  const keys = PORTRAIT_KEYS.filter((k): k is Exclude<PortraitKey, "neutro"> => k !== "neutro");
  const results = await Promise.allSettled(
    keys.map((key) =>
      withRetry(() => generateImage({ apiKey: opts.apiKey, model: opts.model, refs: [neutralRef], prompt: expressionPrompt(key, opts.style) }), 1),
    ),
  );
  const raw: RawPortrait[] = [{ key: "neutro", bytes: neutral.bytes, mimeType: neutral.mimeType }];
  const failed: PortraitKey[] = [];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") {
      add(r.value.usage);
      raw.push({ key: keys[i], bytes: r.value.bytes, mimeType: r.value.mimeType });
    } else failed.push(keys[i]);
  });
  return { raw, usage, failed };
}
