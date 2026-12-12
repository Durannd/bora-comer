import { afterEach, describe, expect, it, vi } from "vitest";
import { GEMINI_FALLBACK_MODEL, GEMINI_MODEL, geminiKey, geminiUrl, sendWithFallback } from "../convex/lib/gemini";
import { dropPrematureDone } from "../convex/lib/copilot";

const res = (status: number) => new Response("{}", { status });

describe("modelo reserva quando a cota do principal acaba", () => {
  it("429 no principal: a resposta vem do reserva", async () => {
    const send = vi.fn(async (m: string) => res(m === GEMINI_MODEL ? 429 : 200));
    expect((await sendWithFallback(send)).status).toBe(200);
    expect(send.mock.calls.map((c) => c[0])).toEqual([GEMINI_MODEL, GEMINI_FALLBACK_MODEL]);
  });
  it("sucesso ou erro do pedido (400) não gasta o reserva", async () => {
    for (const status of [200, 400, 401]) {
      const send = vi.fn(async () => res(status));
      expect((await sendWithFallback(send)).status).toBe(status);
      expect(send).toHaveBeenCalledTimes(1);
    }
  });
  it("os dois sem cota: devolve o erro do principal", async () => {
    expect((await sendWithFallback(async () => res(429))).status).toBe(429);
  });
});

it("com o cartão esperando, não diz que o agendamento foi cancelado", () => {
  expect(dropPrematureDone('Agendamento do "Smash duplo" cancelado.', true)).not.toMatch(/cancelado/);
});

describe("caminho da Vertex AI", () => {
  const antes = { ...process.env };
  afterEach(() => {
    process.env = { ...antes };
  });
  it("sem GEMINI_VERTEX_KEY, usa a Gemini API; com ela, a Vertex e a chave dela", () => {
    process.env.GEMINI_API_KEY = "a";
    delete process.env.GEMINI_VERTEX_KEY;
    expect([geminiKey(), geminiUrl("m")]).toEqual(["a", "https://generativelanguage.googleapis.com/v1beta/models/m:generateContent"]);
    process.env.GEMINI_VERTEX_KEY = "v";
    expect([geminiKey(), geminiUrl("m", "streamGenerateContent")]).toEqual(["v", "https://aiplatform.googleapis.com/v1/publishers/google/models/m:streamGenerateContent?alt=sse"]);
  });
});
