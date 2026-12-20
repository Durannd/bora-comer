import { afterEach, describe, expect, it, vi } from "vitest";
import { conversaNaReserva, esquemaClaude, pedidoClaude, respostaGemini } from "../convex/lib/claude";
import { geminiJson } from "../convex/lib/gemini";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const uso = { input_tokens: 10, output_tokens: 5 };
const claudeDiz = (text: string) =>
  new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", content: [{ type: "text", text }], stop_reason: "end_turn", usage: uso }), {
    headers: { "content-type": "application/json" },
  });
const pedido = { system: "s", parts: [{ text: "oi" }], schema: { type: "OBJECT", properties: { a: { type: "STRING" } }, required: ["a"] } };

describe("reserva com o Claude", () => {
  it("Gemini fora: o mesmo pedido é respondido pelo Claude, sem repetir o Gemini", async () => {
    vi.stubEnv("GEMINI_API_KEY", "g");
    vi.stubEnv("ANTHROPIC_API_KEY", "a");
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: unknown) => {
      urls.push(String(url));
      return String(url).includes("anthropic") ? claudeDiz('{"a":"ok"}') : new Response("{}", { status: 500 });
    });
    expect(await geminiJson(pedido)).toEqual({ a: "ok" });
    expect(urls.filter((u) => u.includes("googleapis"))).toHaveLength(1);
  });

  it("os dois fora: volta o erro do Gemini, que as telas já sabem explicar", async () => {
    vi.stubEnv("GEMINI_API_KEY", "g");
    vi.stubEnv("ANTHROPIC_API_KEY", "a");
    vi.stubGlobal("fetch", async (url: unknown) => new Response("{}", { status: String(url).includes("anthropic") ? 401 : 403 }));
    await expect(geminiJson(pedido)).rejects.toThrow("A chave do Gemini não foi aceita.");
  });

  it("áudio não vai para o Claude", () => {
    expect(pedidoClaude({ contents: [{ role: "user", parts: [{ inlineData: { mimeType: "audio/webm", data: "x" } }] }] })).toBeNull();
  });

  it("esquema: tipos em minúsculas, sem limites que o Claude recusa", () => {
    expect(esquemaClaude({ type: "ARRAY", maxItems: 3, items: { type: "OBJECT", properties: { type: { type: "INTEGER", minimum: 1 } } } })).toEqual({
      type: "array",
      items: { type: "object", properties: { type: { type: "integer" } }, additionalProperties: false },
    });
  });

  it("duas chamadas da mesma ferramenta: cada resultado volta para a sua", () => {
    const p = pedidoClaude({
      contents: [
        { role: "user", parts: [{ text: "melhora e troca o fundo" }] },
        { role: "model", parts: [{ functionCall: { name: "f", args: { n: 1 } } }, { functionCall: { name: "f", args: { n: 2 } } }] },
        { role: "user", parts: [{ functionResponse: { name: "f", response: { r: 1 } } }, { functionResponse: { name: "f", response: { r: 2 } } }] },
      ],
    });
    expect(p!.messages[2].content).toEqual([
      { type: "tool_result", tool_use_id: "chamada_0", content: '{"r":1}' },
      { type: "tool_result", tool_use_id: "chamada_1", content: '{"r":2}' },
    ]);
  });

  it("chamada feita na reserva mantém a conversa nela; cortada ou recusada não executa", () => {
    const content = [{ type: "tool_use", id: "t", name: "f", input: {} }] as never;
    const r = respostaGemini({ content, stop_reason: "tool_use", usage: uso as never })!;
    expect(conversaNaReserva([{ role: "model", parts: r.candidates[0].content.parts }])).toBe(true);
    expect(respostaGemini({ content, stop_reason: "max_tokens", usage: uso as never })).toBeNull();
    expect(respostaGemini({ content, stop_reason: "refusal", usage: uso as never })).toBeNull();
  });
});
