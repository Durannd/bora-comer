// @vitest-environment edge-runtime
// T10 · Assistente do site (api.copilot.send, canal web) com o MODELO REAL: nenhuma tag interna
// (<cartao_confirmacao>, <acao>…) chega ao dono, nem no texto final nem nos parciais do streaming, e o
// pedido de aprovar/publicar vira cartão de verdade (pendingAction).
// Não roda no `npm test`: GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/t10-web-cartao
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { bootWorld, EVAL_REAL, usage } from "./harness";

const run = EVAL_REAL ? describe : describe.skip;
const TAG = /<\/?[a-zA-Z_][\w:-]*|cartao_|&lt;/;

run("T10: chat web sem marcação interna (modelo real)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("aprovar/publicar pelo site: cartão com botões, texto sem tag", async () => {
    const w = await bootWorld("T10 · web");
    const as = w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` });
    // Todo texto gravado na mensagem (inclusive os parciais do streaming) passa por aqui.
    const seen: string[] = [];
    const stop = setInterval(() => {
      void w.t
        .run(async (ctx) => (await ctx.db.query("chatMessages").collect()).filter((m) => m.role === "assistant").map((m) => m.content))
        .then((xs) => seen.push(...xs))
        .catch(() => undefined);
    }, 20);
    const ask = async (text: string) => {
      w.log.push(`DONO(web): ${text}`);
      const n0 = (await w.assistantMessages()).length;
      await as.mutation(api.copilot.send, { businessId: w.ids.business, text });
      await w.drain();
      const msgs = (await w.assistantMessages()).slice(n0);
      for (const m of msgs)
        w.log.push(`BOT(web): ${m.content.replace(/\s+/g, " ").slice(0, 400)}${m.pendingAction ? ` [cartão: ${m.pendingAction.label.split("\n")[0]}]` : ""}`);
      return msgs;
    };
    const turns = [
      ...(await ask("aprova o post do smash")),
      ...(await ask("publica agora o Brunch de domingo")),
      ...(await ask("faz um post do smash pra amanhã")),
    ];
    clearInterval(stop);
    console.log(w.transcript(), `\nGemini: ${usage.copilot} chamadas`);
    for (const m of turns) {
      expect(m.content).not.toMatch(TAG);
      expect(m.pendingAction?.label ?? "").not.toMatch(TAG);
    }
    expect(seen.filter((s) => TAG.test(s))).toEqual([]);
    expect(turns.some((m) => m.pendingAction)).toBe(true);
  }, 240_000);
});
