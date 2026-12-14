// Camada multi-LLM: seleção de provider, schema Anthropic, mídia, retry e grounding.
// Todas as chamadas usam fetch mockado; as chaves abaixo são valores fictícios de teste.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  anthropicContentFromGeminiParts,
  anthropicGrounded,
  geminiSchemaToJsonSchema,
  parseAnthropicGrounded,
} from "../convex/lib/anthropic";
import { geminiJson, withFallback as legacyWithFallback } from "../convex/lib/gemini";
import {
  explicitLlmProvider,
  canUseGeminiMedia,
  hasLlm,
  hasLlmGrounded,
  isLlmCapabilityError,
  LlmError,
  llmGrounded,
  llmJson,
  selectLlmProvider,
  withFallback,
} from "../convex/lib/llm";

const ORIGINAL_ENV = { ...process.env };
const LLM_ENV_KEYS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "ANTHROPIC_SEARCH_MODEL",
  "ANTHROPIC_VERSION",
  "GEMINI_API_KEY",
  "GEMINI_MODEL",
  "GEMINI_SEARCH_MODEL",
  "LLM_PROVIDER",
];

let fetchMock: ReturnType<typeof vi.fn>;

function responseJson(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function anthropicJsonBody(value: unknown) {
  return responseJson({ content: [{ type: "text", text: JSON.stringify(value) }] });
}

function geminiJsonBody(value: unknown) {
  return responseJson({ candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }] });
}

function requestBody(index = 0): Record<string, unknown> {
  const init = fetchMock.mock.calls[index]?.[1] as RequestInit;
  return JSON.parse(String(init.body)) as Record<string, unknown>;
}

beforeEach(() => {
  for (const key of LLM_ENV_KEYS) delete process.env[key];
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  process.env = { ...ORIGINAL_ENV };
});

describe("seleção de provider", () => {
  it("respeita LLM_PROVIDER explícito e, sem ele, prefere Anthropic quando há chave", () => {
    expect(selectLlmProvider({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" })).toBe("anthropic");
    expect(selectLlmProvider({ GEMINI_API_KEY: "g" })).toBe("gemini");
    expect(selectLlmProvider({ ANTHROPIC_API_KEY: "a" })).toBe("anthropic");
    expect(selectLlmProvider({ ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g", LLM_PROVIDER: "gemini" })).toBe("gemini");
    expect(selectLlmProvider({ GEMINI_API_KEY: "g", LLM_PROVIDER: "anthropic" })).toBe("anthropic");
    expect(explicitLlmProvider({ LLM_PROVIDER: "GEMINI" })).toBe("gemini");
    expect(selectLlmProvider({})).toBeNull();
  });

  it("hasLlm não trata provider explícito sem chave como configurado", () => {
    process.env.LLM_PROVIDER = "anthropic";
    process.env.GEMINI_API_KEY = "gemini-test";
    expect(hasLlm()).toBe(false);
    expect(hasLlmGrounded()).toBe(false);
  });

  it("withFallback tenta LLM quando só Anthropic está configurado", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    const out = await withFallback(async () => "llm", () => "determinístico");
    expect(out).toEqual({ value: "llm", usedLlm: true });
  });

  it("capability de áudio/vídeo usa Gemini só quando o provider permite", () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    expect(canUseGeminiMedia()).toBe(true);
    process.env.LLM_PROVIDER = "anthropic";
    expect(canUseGeminiMedia()).toBe(false);
    process.env.LLM_PROVIDER = "gemini";
    expect(canUseGeminiMedia()).toBe(true);
  });
});

describe("tradução de schema Gemini → JSON Schema", () => {
  it("traduz tipos, nested/properties/required/items/enum e remove propertyOrdering", () => {
    const translated = geminiSchemaToJsonSchema({
      type: "OBJECT",
      required: ["items"],
      propertyOrdering: ["items"],
      nullable: true,
      minimum: 0,
      additionalProperties: true,
      properties: {
        items: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            required: ["kind", "score", "tags"],
            propertyOrdering: ["kind", "score", "tags"],
            properties: {
              kind: { type: "STRING", enum: ["gap", "forca"] },
              score: { type: "NUMBER" },
              count: { type: "INTEGER" },
              active: { type: "BOOLEAN" },
              tags: { type: "ARRAY", items: { type: "STRING", enum: ["entrega", "atendimento"] } },
            },
          },
        },
      },
    });

    expect(translated).toMatchObject({
      type: "object",
      required: ["items"],
      additionalProperties: false,
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            required: ["kind", "score", "tags"],
            additionalProperties: false,
            properties: {
              kind: { type: "string", enum: ["gap", "forca"] },
              score: { type: "number" },
              count: { type: "integer" },
              active: { type: "boolean" },
              tags: { type: "array", items: { type: "string", enum: ["entrega", "atendimento"] } },
            },
          },
        },
      },
    });
    expect(JSON.stringify(translated)).not.toContain("propertyOrdering");
    expect(JSON.stringify(translated)).not.toContain("OBJECT");
    expect(JSON.stringify(translated)).not.toContain("nullable");
    expect(JSON.stringify(translated)).not.toContain("minimum");
    expect(translated.additionalProperties).toBe(false);
  });
});

describe("adaptação de mídia", () => {
  it("converte imagem base64 para bloco image da Anthropic", () => {
    const adapted = anthropicContentFromGeminiParts([
      { inlineData: { mimeType: "image/png", data: "aGVsbG8=" } },
      { text: "descreva" },
    ]);
    expect(adapted.unsupportedMimeTypes).toEqual([]);
    expect(adapted.content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "aGVsbG8=" },
    });
    expect(adapted.content[1]).toEqual({ type: "text", text: "descreva" });
  });

  it("marca áudio/vídeo/outros como capability ausente", () => {
    const adapted = anthropicContentFromGeminiParts([
      { inlineData: { mimeType: "audio/webm", data: "x" } },
      { inlineData: { mimeType: "video/mp4", data: "x" } },
      { inlineData: { mimeType: "image/svg+xml", data: "x" } },
      { inlineData: { mimeType: "application/pdf", data: "x" } },
    ]);
    expect(adapted.unsupportedMimeTypes).toEqual(["audio/webm", "video/mp4", "image/svg+xml", "application/pdf"]);
    expect(adapted.content).toEqual([]);
  });
});

describe("llmJson com Anthropic", () => {
  it("envia Messages API com headers, output_config json_schema e extrai o JSON do bloco text", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    fetchMock.mockResolvedValueOnce(anthropicJsonBody({ ok: true, nested: { n: 2 } }));

    const out = await llmJson<{ ok: boolean; nested: { n: number } }>({
      system: "Responda JSON.",
      parts: [{ text: "teste" }],
      schema: {
        type: "OBJECT",
        required: ["ok"],
        properties: { ok: { type: "BOOLEAN" }, nested: { type: "OBJECT", properties: { n: { type: "INTEGER" } } } },
      },
      temperature: 0.1,
      maxOutputTokens: 123,
      retries: 0,
    });

    expect(out).toEqual({ ok: true, nested: { n: 2 } });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "x-api-key": "anthropic-test",
      "anthropic-version": "2026-10-21",
      "content-type": "application/json",
    });
    const body = requestBody();
    expect(body.model).toBe("claude-haiku-5-5");
    expect(body.max_tokens).toBe(123);
    expect(body).not.toHaveProperty("temperature");
    expect(body.thinking).toEqual({ type: "disabled" });
    expect((body.output_config as Record<string, unknown>).effort).toBe("low");
    expect(body.system).toContain("Responda JSON.");
    expect(body.system).toContain("Regras invioláveis da plataforma");
    expect(body.output_config).toMatchObject({
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          additionalProperties: false,
          properties: { ok: { type: "boolean" }, nested: { type: "object", additionalProperties: false } },
        },
      },
    });
  });

  it("usa ANTHROPIC_MODEL e ANTHROPIC_VERSION quando configurados", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.ANTHROPIC_MODEL = "claude-test";
    process.env.ANTHROPIC_VERSION = "2026-01-01";
    fetchMock.mockResolvedValueOnce(anthropicJsonBody({ ok: true }));
    await llmJson({ system: "s", parts: [{ text: "t" }], schema: { type: "OBJECT" }, retries: 0 });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["anthropic-version"]).toBe("2026-01-01");
    expect(requestBody().model).toBe("claude-test");
  });

  it("sem Gemini, vídeo falha como capability sem chamar a API", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    const error = (await llmJson({
      system: "s",
      parts: [{ inlineData: { mimeType: "video/mp4", data: "x" } }],
      schema: { type: "OBJECT" },
      retries: 0,
    }).catch((e) => e)) as Error;
    expect(error).toBeInstanceOf(LlmError);
    expect(isLlmCapabilityError(error)).toBe(true);
    expect(error.message).toContain("video/mp4");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("com Gemini configurado na seleção automática, mídia não suportada cai no Gemini", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock.mockResolvedValueOnce(geminiJsonBody({ ok: true }));

    const out = await llmJson<{ ok: boolean }>({
      system: "s",
      parts: [{ inlineData: { mimeType: "video/mp4", data: "x" } }, { text: "analise" }],
      schema: { type: "OBJECT" },
      retries: 0,
    });

    expect(out).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
  });

  it("LLM_PROVIDER=anthropic não desvia áudio/vídeo para outro serviço", async () => {
    process.env.LLM_PROVIDER = "anthropic";
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    const error = (await llmJson({
      system: "s",
      parts: [{ inlineData: { mimeType: "audio/webm", data: "x" } }],
      schema: { type: "OBJECT" },
      retries: 0,
    }).catch((e) => e)) as Error;
    expect(isLlmCapabilityError(error)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("não repete 401/403", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    fetchMock.mockResolvedValue(new Response("nope", { status: 401 }));
    const error = (await llmJson({ system: "s", parts: [{ text: "t" }], schema: { type: "OBJECT" }, retries: 2 }).catch((e) => e)) as Error & { retryable: boolean };
    expect(error).toBeInstanceOf(LlmError);
    expect(error.retryable).toBe(false);
    expect(error.message).toContain("chave da Anthropic");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("repete 429/529/5xx e erro de rede até conseguir", async () => {
    vi.useFakeTimers();
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    for (const status of [429, 529, 500]) {
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(new Response("limite", { status })).mockResolvedValueOnce(anthropicJsonBody({ ok: status }));
      const pending = llmJson<{ ok: number }>({ system: "s", parts: [{ text: "t" }], schema: { type: "OBJECT" }, retries: 1 });
      await vi.advanceTimersByTimeAsync(2200);
      await expect(pending).resolves.toEqual({ ok: status });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    }

    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValueOnce(anthropicJsonBody({ ok: true }));
    const pending = llmJson<{ ok: boolean }>({ system: "s", parts: [{ text: "t" }], schema: { type: "OBJECT" }, retries: 1 });
    await vi.advanceTimersByTimeAsync(2200);
    await expect(pending).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("compatibilidade Gemini", () => {
  it("mantém os exports legados do facade gemini.ts", () => {
    expect(legacyWithFallback).toBe(withFallback);
  });

  it("geminiJson continua chamando o Gemini mesmo quando Anthropic também está configurada", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock.mockResolvedValueOnce(geminiJsonBody({ legacy: true }));
    const out = await geminiJson<{ legacy: boolean }>({
      system: "s",
      parts: [{ text: "t" }],
      schema: { type: "OBJECT" },
      retries: 0,
    });
    expect(out).toEqual({ legacy: true });
    expect(String(fetchMock.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
  });
});

describe("grounded/web search", () => {
  const anthropicSearchResponse = {
    content: [
      { type: "text", text: "Vou pesquisar. " },
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "melhor cafe merces" } },
      {
        type: "web_search_tool_result",
        tool_use_id: "srvtoolu_1",
        content: [
          { type: "web_search_result", url: "https://guia.example.com/cafes", title: "Guia de cafés" },
          { type: "web_search_result", url: "https://mapa.example.com/cafe", title: "Mapa local" },
        ],
      },
      { type: "text", text: "O café aparece no guia" },
      {
        type: "text",
        text: " e é citado pelo atendimento.",
        citations: [{ type: "web_search_result_location", url: "https://guia.example.com/cafes", title: "Guia de cafés" }],
      },
    ],
  };

  it("parseAnthropicGrounded extrai texto final, queries e fontes de tool result/citations", () => {
    const parsed = parseAnthropicGrounded(anthropicSearchResponse);
    expect(parsed.text).toBe("O café aparece no guia e é citado pelo atendimento.");
    expect(parsed.queries).toEqual(["melhor cafe merces"]);
    expect(parsed.sources).toEqual([
      { title: "Guia de cafés", uri: "https://guia.example.com/cafes" },
      { title: "Mapa local", uri: "https://mapa.example.com/cafe" },
    ]);
  });

  it("llmGrounded prefere Gemini quando há Gemini configurado", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock.mockResolvedValueOnce(
      responseJson({
        candidates: [
          {
            content: { parts: [{ text: "resposta gemini" }] },
            groundingMetadata: {
              groundingChunks: [{ web: { uri: "https://fonte.example.com", title: "Fonte" } }],
              webSearchQueries: ["consulta"],
              searchEntryPoint: { renderedContent: "<div>google</div>" },
            },
          },
        ],
      }),
    );

    const out = await llmGrounded("pergunta", 1000, true);
    expect(out).toMatchObject({ text: "resposta gemini", queries: ["consulta"], searchEntryPoint: "<div>google</div>" });
    expect(out.sources).toEqual([{ title: "Fonte", uri: "https://fonte.example.com" }]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("generativelanguage.googleapis.com");
    expect(JSON.stringify(requestBody())).toContain("google_search");
  });

  it("sem Gemini, llmGrounded usa Anthropic web_search_20250305", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    fetchMock.mockResolvedValueOnce(responseJson(anthropicSearchResponse));
    const out = await llmGrounded("pergunta", 1000, true);
    expect(out.text).toBe("O café aparece no guia e é citado pelo atendimento.");
    expect(out.sources[0]).toEqual({ title: "Guia de cafés", uri: "https://guia.example.com/cafes" });
    expect(out.queries).toEqual(["melhor cafe merces"]);
    expect(out.searchEntryPoint).toBeUndefined();
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.anthropic.com/v1/messages");
    expect(requestBody().tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 5 }]);
  });

  it("quando o Gemini preferido estoura cota, llmGrounded cai para Anthropic configurada", async () => {
    vi.useFakeTimers();
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    process.env.GEMINI_API_KEY = "gemini-test";
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) return Promise.resolve(new Response("quota", { status: 429 }));
      if (url.includes("api.anthropic.com")) return Promise.resolve(responseJson(anthropicSearchResponse));
      return Promise.reject(new Error(`url inesperada: ${url}`));
    });

    const pending = llmGrounded("pergunta", 1000, true);
    await vi.advanceTimersByTimeAsync(6500);
    const out = await pending;
    expect(out.provider).toBe("anthropic");
    expect(out.text).toBe("O café aparece no guia e é citado pelo atendimento.");
    expect(fetchMock.mock.calls.some((call) => String(call[0]).includes("api.anthropic.com"))).toBe(true);
  });

  it("reconhece web_search_tool_result_error mesmo com HTTP 200", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    fetchMock.mockResolvedValueOnce(
      responseJson({
        content: [{ type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "invalid_tool_input" } }],
      }),
    );
    await expect(anthropicGrounded("pergunta", 1000, true)).rejects.toThrow(/invalid_tool_input/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("search=false responde sem ferramenta de busca", async () => {
    process.env.ANTHROPIC_API_KEY = "anthropic-test";
    fetchMock.mockResolvedValueOnce(responseJson({ content: [{ type: "text", text: "memória" }] }));
    const out = await anthropicGrounded("pergunta", 1000, false);
    expect(out).toEqual({ text: "memória", sources: [], queries: [] });
    expect(requestBody().tools).toBeUndefined();
  });
});
