import { afterEach, describe, expect, it, vi } from "vitest";
import { anthropicChat, anthropicSchema, anthropicStream, parseAnthropicTurn, toAnthropicTools, windowHistoryAnthropic } from "../convex/lib/copilot_anthropic";
import { TOOLS } from "../convex/lib/copilot";

const originalKey = process.env.ANTHROPIC_API_KEY;

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = originalKey;
});

describe("adaptador Anthropic do copiloto", () => {
  it("converte schema Gemini recursivamente para JSON Schema", () => {
    const out = anthropicSchema({
      type: "OBJECT",
      description: "Filtro",
      required: ["fonte"],
      properties: {
        fonte: { type: "STRING", enum: ["google", "instagram"], description: "Canal" },
        nota_max: { type: "INTEGER" },
        itens: { type: "ARRAY", items: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } } } },
      },
    });
    expect(out).toEqual({
      type: "object",
      description: "Filtro",
      required: ["fonte"],
      properties: {
        fonte: { type: "string", enum: ["google", "instagram"], description: "Canal" },
        nota_max: { type: "integer" },
        itens: { type: "array", items: { type: "object", properties: { ok: { type: "boolean" } } } },
      },
    });
  });

  it("converte ferramentas para o formato plano da Anthropic", () => {
    const converted = toAnthropicTools(TOOLS);
    expect(converted.length).toBe(TOOLS.length);
    expect(converted[0]).toMatchObject({ name: "buscar_avaliacoes" });
    expect(converted[0].input_schema.type).toBe("object");
    expect((converted[0].input_schema.properties as Record<string, { type: string }>).fonte.type).toBe("string");
  });

  it("monta histórico válido começando em user e alternando papéis", () => {
    const messages = [
      { role: "user" as const, content: "oi", status: "ok" },
      { role: "assistant" as const, content: "olá", status: "ok" },
      { role: "tool" as const, content: "não entra", status: "ok" },
      { role: "user" as const, content: "como estou?", status: "ok" },
    ];
    const out = windowHistoryAnthropic(messages, undefined, "contexto anterior");
    expect(out.at(-1)?.role).toBe("user");
    expect(out[0].role).toBe("user");
    for (let i = 1; i < out.length; i++) expect(out[i].role).not.toBe(out[i - 1].role);
    const first = Array.isArray(out[0].content) ? out[0].content[0] : null;
    expect(first).toMatchObject({ type: "text" });
  });

  it("extrai texto e múltiplos tool_use preservando ids", () => {
    const turn = parseAnthropicTurn({
      stop_reason: "tool_use",
      content: [
        { type: "text", text: "vou consultar" },
        { type: "tool_use", id: "toolu_1", name: "resumo_avaliacoes", input: {} },
        { type: "tool_use", id: "toolu_2", name: "buscar_avaliacoes", input: { dias: 7 } },
      ],
    });
    expect(turn.text).toBe("vou consultar");
    expect(turn.toolCalls).toEqual([
      { id: "toolu_1", name: "resumo_avaliacoes", input: {} },
      { id: "toolu_2", name: "buscar_avaliacoes", input: { dias: 7 } },
    ]);
    expect(turn.rawContent).toHaveLength(3);
  });


  it("chama a Messages API com headers e extrai a volta", async () => {
    process.env.ANTHROPIC_API_KEY = "teste";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          stop_reason: "tool_use",
          content: [{ type: "tool_use", id: "toolu_1", name: "insights", input: {} }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const out = await anthropicChat({ model: "claude-haiku-5-5", messages: [] });
    expect(out.toolCalls[0]).toEqual({ id: "toolu_1", name: "insights", input: {} });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("teste");
    expect((init.headers as Record<string, string>)["anthropic-version"]).toBeTruthy();
  });

  it("429 é retryable e 401 falha sem retry", async () => {
    process.env.ANTHROPIC_API_KEY = "teste";
    const unauthorized = vi.fn().mockResolvedValue(new Response("bad key", { status: 401 }));
    vi.stubGlobal("fetch", unauthorized);
    await expect(anthropicChat({ model: "x", messages: [] }, 1000, 2)).rejects.toThrow(/não foi aceita/);
    expect(unauthorized).toHaveBeenCalledTimes(1);

    const limited = vi.fn().mockResolvedValue(new Response("rate", { status: 429 }));
    vi.stubGlobal("fetch", limited);
    await expect(anthropicChat({ model: "x", messages: [] }, 1000, 0)).rejects.toThrow(/Cota da Anthropic/);
    expect(limited).toHaveBeenCalledTimes(1);
  });



  it("stream SSE monta texto visível e input JSON da tool", async () => {
    process.env.ANTHROPIC_API_KEY = "teste";
    const sse = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Olá"}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"!"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
      'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_9","name":"insights","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"dias\\":7}"}}\n\n',
      'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"}}\n\n',
      'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ].join("");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(sse, { status: 200 })));
    const partials: string[] = [];
    const out = await anthropicStream({ model: "x", messages: [] }, (text) => partials.push(text));
    expect(out.text).toBe("Olá!");
    expect(out.stopReason).toBe("tool_use");
    expect(out.toolCalls).toEqual([{ id: "toolu_9", name: "insights", input: { dias: 7 } }]);
    expect(partials).toEqual(["Olá", "Olá!"]);
  });

  it("stream com JSON de tool truncado falha como retryable", async () => {
    process.env.ANTHROPIC_API_KEY = "teste";
    const sse = [
      'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_9","name":"insights","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"dias\\":"}}\n\n',
      'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"max_tokens"}}\n\n',
    ].join("");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(sse, { status: 200 })));
    await expect(anthropicStream({ model: "x", messages: [] }, () => undefined)).rejects.toThrow(/interrompeu/);
  });

});
