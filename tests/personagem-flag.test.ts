// @vitest-environment edge-runtime
// Personagem desligado pela flag: nada vende, oferece nem aceita; a exceção gravada no negócio religa.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { semPersonagem } from "../convex/lib/limites";
import { itensDoPlano, NOS_DOIS_PLANOS, ORDEM_PLANOS } from "../convex/lib/planos";
import { rootLlmsTxt } from "../convex/lib/publicPage";
import { bootWorld, type ScriptTurn } from "./eval/harness";

const HONESTA = "Por enquanto não tenho personagem nos vídeos. Posso fazer o Reel com as suas fotos.";

describe("regra única: flag e plano", () => {
  afterEach(() => vi.unstubAllEnvs());
  const negocio = (x: Partial<Doc<"businesses">>) => x as Doc<"businesses">;
  const plano = (p: "basico" | "premium") => ({ acesso: [{ plano: p, ate: Date.now() + 86400000 }] });

  it("a flag vale antes do plano; ligada, o plano decide", () => {
    vi.stubEnv("ACESSO_EXIGE_PLANO", "true");
    for (const b of [{}, { isDemo: true }, plano("premium")]) expect(semPersonagem(negocio(b))).toBe(HONESTA);
    const features = { personagem: true };
    expect(semPersonagem(negocio({ features, ...plano("basico") }))).toMatch(/faz parte do plano Premium/);
    expect(semPersonagem(negocio({ features, ...plano("premium") }))).toBeNull();
    expect(semPersonagem(negocio({ features, isDemo: true }))).toBeNull();
  });

  it("planos e llms.txt não prometem personagem", () => {
    const textos = [...ORDEM_PLANOS.flatMap(itensDoPlano), ...NOS_DOIS_PLANOS, rootLlmsTxt("https://x.test", [])].join("\n");
    expect(textos).not.toMatch(/personagem|influencer|mascote|avatar|com voz/i);
  });
});

describe("assistente", () => {
  beforeEach(() => void (process.env.GEMINI_API_KEY = "chave-de-teste"));
  afterEach(() => vi.unstubAllGlobals());

  async function pedir(nome: string, ligado: boolean) {
    const script: ScriptTurn[] = [];
    const w = await bootWorld(nome, { script });
    if (ligado) await w.t.run((ctx) => ctx.db.patch(w.ids.business, { features: { personagem: true } }));
    let pedido = "";
    script.push(
      (body) => ((pedido = JSON.stringify(body)), [{ functionCall: { name: "criar_rascunho_post", args: { com_personagem: true, formato: "reel", tema: "bastidores da cozinha" } } }]),
      () => [{ text: "Posso fazer? Confirme no cartão abaixo." }],
    );
    await w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` }).mutation(api.copilot.send, { businessId: w.ids.business, text: "faz um reel com o meu mascote nos bastidores da cozinha" });
    await w.drain();
    return { pedido, resposta: (await w.assistantMessages()).at(-1)! };
  }

  it("desligado, também na demo: ferramenta sem o campo e resposta honesta, sem cartão", async () => {
    const { pedido, resposta } = await pedir("personagem-desligado", false);
    expect(pedido).toContain("criar_rascunho_post");
    expect(pedido).not.toMatch(/com_personagem|Posts → Personagem|voz é a do personagem/);
    expect(pedido).toContain(HONESTA);
    expect(resposta.content).toContain(HONESTA);
    expect(resposta.pendingAction).toBeUndefined();
  });

  it("religado no negócio: o campo volta e o pedido vira cartão", async () => {
    const { pedido, resposta } = await pedir("personagem-ligado", true);
    expect(pedido).toContain("com_personagem");
    expect(pedido).toContain("Posts → Personagem");
    expect(pedido).not.toContain(HONESTA);
    expect(resposta.pendingAction?.tool).toBe("criar_rascunho_post");
  });
});
