// Cliente mínimo da Anthropic (Messages API REST), sem SDK: JSON estruturado, imagens e web search.
import { parseJsonResponse } from "./text";

export const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2026-10-21";
export const ANTHROPIC_MODEL = "claude-haiku-5-5";

// Constantes acima preservam compatibilidade; a função é dinâmica para testes e para deploys que troquem o env.
export const anthropicVersion = () => process.env.ANTHROPIC_VERSION || ANTHROPIC_VERSION;

export function hasAnthropic(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export type AnthropicErrorCode =
  | "capability"
  | "config"
  | "auth"
  | "quota"
  | "http"
  | "timeout"
  | "invalid_json"
  | "empty"
  | "unknown";

/** Erro da Anthropic com a informação de se vale tentar de novo. */
export class AnthropicError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly code: AnthropicErrorCode = "unknown",
  ) {
    super(message);
    this.name = "AnthropicError";
  }
}

export const anthropicModel = () => process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";
export const anthropicSearchModel = () => process.env.ANTHROPIC_SEARCH_MODEL || anthropicModel();
export const geminiSchemaToJsonSchema = anthropicJsonSchema;

export function isAnthropicRetryable(error: unknown): boolean {
  if (error instanceof AnthropicError) return error.retryable;
  const msg = error instanceof Error ? error.message : String(error);
  return error instanceof TypeError || /fetch failed|error sending request|network|ECONNRESET|socket/i.test(msg);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type JsonObject = Record<string, unknown>;

const SUPPORTED_STRING_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"]);

/**
 * Converte o schema do Gemini (tipos em caixa alta) para o JSON Schema aceito pelas
 * structured outputs da Anthropic. Usa uma lista positiva: constraints que a API rejeita
 * (propertyOrdering, nullable, min/max, oneOf, additionalProperties=true etc.) são omitidas
 * em vez de virarem um 400 na borda; objetos ficam fechados como a API pede.
 */
export function anthropicJsonSchema(input: unknown): JsonObject {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { type: "object", properties: {}, additionalProperties: false };
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(input as JsonObject)) {
    if (key === "type" && typeof value === "string") {
      out.type = value.toLowerCase();
    } else if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      out.properties = Object.fromEntries(Object.entries(value as JsonObject).map(([name, schema]) => [name, anthropicJsonSchema(schema)]));
    } else if ((key === "$defs" || key === "definitions") && value && typeof value === "object" && !Array.isArray(value)) {
      out[key] = Object.fromEntries(Object.entries(value as JsonObject).map(([name, schema]) => [name, anthropicJsonSchema(schema)]));
    } else if (key === "items" && value && typeof value === "object" && !Array.isArray(value)) {
      out.items = anthropicJsonSchema(value);
    } else if ((key === "anyOf" || key === "allOf") && Array.isArray(value)) {
      out[key] = value.map((schema) => anthropicJsonSchema(schema));
    } else if (key === "required" && Array.isArray(value)) {
      out.required = value.filter((name): name is string => typeof name === "string");
    } else if (key === "enum" || key === "const" || key === "default" || key === "title" || key === "description") {
      out[key] = value;
    } else if (key === "pattern" && typeof value === "string") {
      out.pattern = value;
    } else if (key === "format" && typeof value === "string" && SUPPORTED_STRING_FORMATS.has(value)) {
      out.format = value;
    } else if (key === "$ref" && typeof value === "string" && value.startsWith("#/")) {
      out.$ref = value;
    } else if (key === "minItems" && (value === 0 || value === 1)) {
      out.minItems = value;
    }
  }
  if (out.type === "object" || (!out.type && out.properties)) {
    out.type = "object";
    out.additionalProperties = false;
  }
  return out;
}

export type AnthropicInputPart = { text: string } | { inlineData: { mimeType: string; data: string } };
type AnthropicContent =
  | { type: "text"; text: string }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

const SUPPORTED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const isImageMime = (mimeType: string) => SUPPORTED_IMAGE_MIMES.has(mimeType.toLowerCase());

/** Anthropic aceita texto e imagem base64; áudio/vídeo inline falham de propósito para acionar fallback. */
export function anthropicContent(parts: AnthropicInputPart[]): AnthropicContent[] {
  return parts.map((part) => {
    if ("text" in part) return { type: "text" as const, text: part.text };
    if (isImageMime(part.inlineData.mimeType)) {
      return {
        type: "image" as const,
        source: { type: "base64" as const, media_type: part.inlineData.mimeType.toLowerCase(), data: part.inlineData.data },
      };
    }
    throw new AnthropicError(`A Anthropic não aceita ${part.inlineData.mimeType || "este arquivo"} inline nesta API.`, false, "capability");
  });
}

/**
 * Adapta partes no formato Gemini sem lançar: devolve os blocos válidos e a lista de mídias não suportadas.
 * A camada multi-LLM usa a lista para decidir fallback/capability antes de chamar a Anthropic.
 */
export function anthropicContentFromGeminiParts(parts: AnthropicInputPart[]): {
  content: AnthropicContent[];
  unsupportedMimeTypes: string[];
} {
  const content: AnthropicContent[] = [];
  const unsupportedMimeTypes: string[] = [];
  for (const part of parts) {
    if ("text" in part) {
      content.push({ type: "text", text: part.text });
    } else if (isImageMime(part.inlineData.mimeType)) {
      content.push({
        type: "image",
        source: { type: "base64", media_type: part.inlineData.mimeType.toLowerCase(), data: part.inlineData.data },
      });
    } else {
      unsupportedMimeTypes.push(part.inlineData.mimeType || "desconhecido");
    }
  }
  return { content, unsupportedMimeTypes };
}

type TextBlock = { type?: string; text?: string };
type MessageResponse = { content?: TextBlock[]; stop_reason?: string };

async function anthropicFetch(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AnthropicError("ANTHROPIC_API_KEY não configurada no Convex.", false, "config");
  const response = await fetch(ANTHROPIC_API, {
    method: "POST",
    signal,
    headers: {
      "x-api-key": key,
      "anthropic-version": anthropicVersion(),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    if (response.status === 401 || response.status === 403) throw new AnthropicError("A chave da Anthropic não foi aceita.", false, "auth");
    if (response.status === 429) throw new AnthropicError("Cota da Anthropic atingida (HTTP 429).", true, "quota");
    throw new AnthropicError(`Anthropic HTTP ${response.status}: ${text.replace(/\s+/g, " ").slice(0, 200)}`, response.status >= 500);
  }
  return response;
}

async function anthropicJsonOnce<T>(opts: {
  system: string;
  parts: AnthropicInputPart[];
  schema: Record<string, unknown>;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 90000);
  try {
    const response = await anthropicFetch(
      {
        model: anthropicModel(),
        system: opts.system,
        messages: [{ role: "user", content: anthropicContent(opts.parts) }],
        // Haiku 5.5 rejeita temperature/top_p/top_k. Para JSON estruturado, desligar thinking
        // preserva os limites pequenos de maxOutputTokens usados pelos agentes (e custa menos).
        thinking: { type: "disabled" },
        output_config: { effort: "low", format: { type: "json_schema", schema: anthropicJsonSchema(opts.schema) } },
        max_tokens: opts.maxOutputTokens ?? 4000,
      },
      controller.signal,
    );
    const data = (await response.json()) as MessageResponse;
    const text = (data.content ?? [])
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n")
      .trim();
    if (!text) throw new AnthropicError("A Anthropic não retornou conteúdo.", true, "empty");
    try {
      return parseJsonResponse<T>(text);
    } catch {
      throw new AnthropicError("A Anthropic retornou JSON inválido.", true, "invalid_json");
    }
  } catch (error) {
    if (controller.signal.aborted) throw new AnthropicError("A Anthropic demorou demais para responder.", true, "timeout");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** Chama a Anthropic com retry exponencial para sobrecarga (429/5xx), rede e timeouts. */
export async function anthropicJson<T>(opts: Parameters<typeof anthropicJsonOnce<T>>[0] & { retries?: number }): Promise<T> {
  const retries = opts.retries ?? 3;
  let lastError: Error | undefined;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await anthropicJsonOnce<T>(opts);
    } catch (error) {
      lastError = error as Error;
      if (!isAnthropicRetryable(error) || attempt === retries) break;
      await sleep(1500 * 2 ** attempt + Math.random() * 500);
    }
  }
  throw lastError ?? new Error("Falha na Anthropic.");
}

export type AnthropicGroundedAnswer = {
  text: string;
  sources: Array<{ title: string; uri: string }>;
  queries: string[];
};

type AnthropicBlock = {
  type?: string;
  text?: string;
  name?: string;
  input?: { query?: string };
  content?: Array<{ type?: string; title?: string; url?: string }> | { type?: string; error_code?: string };
  citations?: Array<{ type?: string; title?: string; url?: string }>;
};

/**
 * Extrai a resposta final de uma chamada com web search. Blocos de texto ANTES da pesquisa são
 * apenas a explicação do modelo ("vou pesquisar") e não entram; depois de cada resultado de busca,
 * o texto passa a ser a resposta fundamentada. Sem uso de ferramenta, todo texto é resposta.
 */
export function parseAnthropicGrounded(data: { content?: AnthropicBlock[] }): AnthropicGroundedAnswer {
  const content = data.content ?? [];
  const sawSearchResult = content.some((block) => block.type === "web_search_tool_result");
  const preamble: string[] = [];
  let finalText: string[] = [];
  for (const block of content) {
    if (block.type === "web_search_tool_result") {
      finalText = [];
      continue;
    }
    if (block.type === "text" && typeof block.text === "string") {
      if (sawSearchResult) finalText.push(block.text);
      else preamble.push(block.text);
    }
  }
  const textBlocks = sawSearchResult ? finalText : preamble;

  const citationSources = content.flatMap((block) =>
    (block.citations ?? [])
      .filter((citation) => citation.type === "web_search_result_location" && citation.url)
      .map((citation) => ({ title: citation.title ?? citation.url ?? "", uri: citation.url ?? "" })),
  );
  const resultSources = content.flatMap((block) => {
    if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) return [];
    return block.content
      .filter((item) => item.type === "web_search_result" && item.url)
      .map((item) => ({ title: item.title ?? item.url ?? "", uri: item.url ?? "" }));
  });
  const seen = new Set<string>();
  const sources = [...resultSources, ...citationSources].filter((source) => {
    if (!source.uri || seen.has(source.uri)) return false;
    seen.add(source.uri);
    return true;
  });
  return {
    text: textBlocks.join("").trim(),
    sources,
    queries: content
      .filter((block) => block.type === "server_tool_use" && block.name === "web_search" && block.input?.query)
      .map((block) => block.input!.query!),
  };
}

/** Busca web server-side da Anthropic; devolve fontes para cumprir a exigência de citação. */
export async function anthropicGrounded(prompt: string, timeoutMs = 60000, search = true): Promise<AnthropicGroundedAnswer> {
  const run = async (): Promise<AnthropicGroundedAnswer> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await anthropicFetch(
        {
          model: anthropicSearchModel(),
          messages: [{ role: "user", content: prompt }],
          ...(search ? { tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }] } : {}),
          max_tokens: 3000,
        },
        controller.signal,
      );
      const data = (await response.json()) as { content?: AnthropicBlock[] };
      // Erros da ferramenta server-side chegam com HTTP 200 dentro do tool_result; sem este
      // reconhecimento eles seriam confundidos com uma resposta sem fontes.
      const searchError = (data.content ?? []).flatMap((block) => {
        if (block.type !== "web_search_tool_result" || Array.isArray(block.content) || !block.content) return [];
        return block.content.type === "web_search_tool_result_error" ? [block.content.error_code ?? "desconhecido"] : [];
      })[0];
      if (searchError) {
        const quota = searchError === "too_many_requests";
        const retryable = quota || searchError === "unavailable";
        const message = quota ? `Cota da busca da Anthropic atingida (${searchError}).` : `Busca web da Anthropic falhou (${searchError}).`;
        throw new AnthropicError(message, retryable, quota ? "quota" : "http");
      }
      return parseAnthropicGrounded(data);
    } catch (error) {
      if (controller.signal.aborted) throw new AnthropicError("A busca da Anthropic demorou demais.", true, "timeout");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  };

  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await run();
    } catch (error) {
      last = error;
      if (!isAnthropicRetryable(error) || attempt === 2) break;
      await sleep(2000 * 2 ** attempt);
    }
  }
  throw last instanceof Error ? last : new AnthropicError("Falha na busca da Anthropic.", false);
}
