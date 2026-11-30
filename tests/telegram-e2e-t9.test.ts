// @vitest-environment edge-runtime
// T9 · "uma mensagem por evento" no Telegram, ponta a ponta (convex-test com o seed da demo, Gemini
// roteirizado). O mesmo pipeline com o modelo real e a tabela de contagem: tests/eval/t9-mensagens.eval.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import { bootWorld, type ScriptTurn } from "./eval/harness";

const call = (name: string, args: Record<string, unknown>) => ({ functionCall: { name, args } });
const text = (t: string) => ({ text: t });

/** Mundo com o roteiro vazio: as voltas entram depois do seed (os ids só existem aí). */
async function world(name: string) {
  const script: ScriptTurn[] = [];
  const w = await bootWorld(name, { script });
  return { w, script };
}

beforeEach(() => {
  process.env.GEMINI_API_KEY = "chave-de-teste";
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("T9: uma mensagem por evento (Telegram)", () => {
  it("pedido com cartão: o texto da resposta vai dentro do cartão (sem 'Confirme nos botões abaixo' em dobro)", async () => {
    const { w, script } = await world("diário");
    script.push(
      () => [call("registrar_no_diario", { texto: "Acabou o pão de brioche" })],
      () => [text("Anoto que acabou o pão de brioche. Posso anotar? Confirme nos botões abaixo.")],
    );
    const outs = await w.say("acabou o pão de brioche, anota aí");
    expect(outs).toHaveLength(1);
    expect(outs[0].buttons.map((b) => b.text)).toEqual(["✅ Confirmar", "✖️ Cancelar"]);
    expect(outs[0].text).toMatch(/^Anoto que acabou o pão de brioche\.\n\n<b>Confirma\?<\/b>/);
    expect(outs[0].text).not.toMatch(/botões abaixo|Posso anotar\?/);
    expect(await w.click(/Confirmar/)).toHaveLength(1);
  });

  it("aprovar sem horário: a pergunta e as 3 opções numa mensagem; a escolha responde com uma", async () => {
    const { w, script } = await world("aprovar");
    script.push(
      () => [call("aprovar_post", { post_id: w.ids.smashFoto })],
      () => [text("Quando publicar “Smash duplo na chapa”? Escolha nos botões abaixo.")],
    );
    const outs = await w.say("aprova o smash duplo");
    expect(outs).toHaveLength(1);
    expect(outs[0].buttons.map((b) => b.text)).toContain("Publicar agora");
    expect(outs[0].text).not.toMatch(/botões abaixo/);
    const after = await w.click(/^No horário sugerido/);
    expect(after).toHaveLength(1);
    expect(after![0].text).toMatch(/Feito: aprovado e agendado/);
  });

  it("Reel sem vídeo: um aviso só; o vídeo pronto chega numa mensagem com Aprovar e ⬇️ Baixar", async () => {
    const { w, script } = await world("reel");
    const reel = await w.t.run(async (ctx) => {
      const src = (await ctx.db.get(w.ids.smashFoto))!;
      const { _id, _creationTime, ...rest } = src;
      void _id;
      void _creationTime;
      return ctx.db.insert("posts", { ...rest, title: "Reel da batata", format: "reel" });
    });
    script.push(() => [call("aprovar_post", { post_id: reel })], () => [text("não deveria chegar aqui")]);
    const outs = await w.say("aprova o reel da batata");
    expect(outs).toHaveLength(1);
    expect(outs[0].text).toMatch(/Reel da batata<\/b>: estou gerando o vídeo agora/);
    const ready = await w.renderReelDone(reel);
    expect(ready).toHaveLength(1);
    expect(ready[0].method).toBe("sendVideo");
    expect(ready[0].text).toMatch(/Prévia completa/);
    expect(ready[0].buttons.map((b) => b.text)).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar", "⬇️ Baixar vídeo"]);
  });

  it("pedido de OK com prévia de foto: aviso + imagem + link + botões numa mensagem", async () => {
    const { w } = await world("pedido de OK");
    const m = w.mark();
    await w.t.action(internal.messaging.okRequests, { businessId: w.ids.business, userId: w.ids.demoUser, postIds: [w.ids.brunchFoto] });
    await w.drain();
    const outs = w.since(m);
    expect(outs).toHaveLength(1);
    expect(outs[0].method).toBe("sendPhoto");
    expect(outs[0].text).toMatch(/esperando o seu OK/);
    expect(outs[0].text).toMatch(/Prévia completa/);
    expect(outs[0].buttons.map((b) => b.text)).toEqual(["Aprovar e publicar", "Editar no app", "Rejeitar", "⬇️ Baixar imagem"]);
  });
});
