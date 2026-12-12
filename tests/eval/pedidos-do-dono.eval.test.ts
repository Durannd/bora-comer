// 40 pedidos reais de dono (fala, gíria, erro de digitação, áudio transcrito) e a ferramenta que tem de
// aparecer na 1ª volta. `antes`: como estava antes das ferramentas de 12/12. Sem chave, só confere que a
// ferramenta existe para o dono; com o modelo real (40 chamadas curtas), confere a escolha:
//   GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/pedidos-do-dono.eval.test.ts
import { describe, expect, it } from "vitest";
import { buildFunctionDeclarations, buildSystemPrompt, toolsFor } from "../../convex/lib/copilot";
import { GEMINI_MODEL } from "../../convex/lib/gemini";
import { PEDIDOS } from "./pedidos-do-dono.casos";

const REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);

describe("pedidos do dono", () => {
  it("são 40 e toda ferramenta esperada existe para o dono", () => {
    expect(PEDIDOS).toHaveLength(40);
    const names = new Set(toolsFor("dono").map((t) => t.name));
    for (const [pedido, tools] of PEDIDOS) for (const t of tools) expect(names.has(t), `${pedido}: ${t}`).toBe(true);
  });

  it.runIf(REAL)(
    "o modelo real escolhe a ferramenta certa em pelo menos 36",
    async () => {
      const system = buildSystemPrompt({ name: "Burger Real", niche: "hamburgueria", neighborhood: "Centro", city: "Curitiba" }, { role: "dono", channel: "telegram", now: Date.now() });
      const misses: string[] = [];
      for (const [pedido, tools] of PEDIDOS) {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: pedido }] }],
            tools: buildFunctionDeclarations(toolsFor("dono")),
            toolConfig: { functionCallingConfig: { mode: "ANY" } },
            generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
          }),
        });
        const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name: string } }> } }> };
        const called = (json.candidates?.[0]?.content?.parts ?? []).flatMap((p) => (p.functionCall ? [p.functionCall.name] : []));
        if (!called.some((c) => tools.includes(c))) misses.push(`${pedido} → ${called.join("+") || `nada (HTTP ${res.status})`}`);
      }
      expect(misses.length, misses.join("\n")).toBeLessThanOrEqual(4);
    },
    300_000,
  );
});
