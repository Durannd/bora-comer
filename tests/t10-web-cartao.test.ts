// @vitest-environment edge-runtime
// T10 · Assistente do site (api.copilot.send, canal web): nenhuma marcação interna (<cartao_confirmacao>,
// <acao>…) chega ao dono, em nenhuma das formas em que o modelo a escreve, nem no parcial do streaming
// nem no rótulo do cartão. Gemini roteirizado; com o modelo real: tests/eval/t10-web-cartao.eval.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../convex/_generated/api";
import { stripInternalMarkup } from "../lib/internalMarkup";
import { bootWorld, type ScriptTurn } from "./eval/harness";

const call = (name: string, args: Record<string, unknown>) => ({ functionCall: { name, args } });
const text = (t: string) => ({ text: t });
const LEAK = /<\/?\s*[a-zA-ZÀ-ú_]|\\<|&lt;|cart[ãa]o_|acao>|a[çc][ãa]o>/;

const FORMS = [
  '<cartao_confirmacao> <acao>Aprovar post "Smash duplo na chapa"</acao> </cartao_confirmacao>',
  '<cartão_confirmação><ação>Aprovar post "Smash duplo na chapa"</ação></cartão_confirmação>',
  '\\<cartao_confirmacao\\> \\<acao\\>Aprovar post "Smash duplo na chapa"\\</acao\\> \\</cartao_confirmacao\\>',
  '&lt;cartao_confirmacao&gt; &lt;acao&gt;Aprovar post "Smash duplo na chapa"&lt;/acao&gt; &lt;/cartao_confirmacao&gt;',
  `<cartao_confirmacao acao="${"Aprovar o post Smash duplo na chapa agora mesmo ".repeat(6)}">`,
  "```xml\n<cartao_confirmacao>\n  <acao>Aprovar</acao>\n</cartao_confirmacao>\n```",
  "<confirmacao><acao>Aprovar</acao></confirmacao>",
];

describe("T10: limpeza da marcação (lógica pura)", () => {
  it.each(FORMS.map((f, i) => [i, f]))("forma %i some e o texto em volta fica", (_i, form) => {
    const out = stripInternalMarkup(`Posso aprovar o Smash? ${form as string} As fotos ficaram lindas.`);
    expect(out).not.toMatch(LEAK);
    expect(out).toMatch(/^Posso aprovar o Smash\?[\s\S]*As fotos ficaram lindas\.$/);
  });

  it("parcial do streaming: tag cortada ou aberta esconde o resto até fechar", () => {
    expect(stripInternalMarkup("Posso aprovar? <cartao_confirm", { partial: true })).toBe("Posso aprovar?");
    expect(stripInternalMarkup('Posso aprovar? <cartao_confirmacao> <acao>Aprovar post "Mon', { partial: true })).toBe("Posso aprovar?");
    expect(stripInternalMarkup("Posso aprovar? <cartao_confirmacao> <acao>Aprovar</ac", { partial: true })).toBe("Posso aprovar?");
    // Texto final com a tag cortada no fim (resposta truncada).
    expect(stripInternalMarkup("Posso aprovar? <cartao_confirm")).toBe("Posso aprovar?");
  });

  it("não mexe no que não é marcação", () => {
    for (const ok of ["Nota 4 < 5 e coração <3", "Use **negrito** e *itálico*.", "Veja https://exemplo.com/a?b=1&c=2", "Abre às 18h, fecha à 0h."])
      expect(stripInternalMarkup(ok)).toBe(ok);
    expect(stripInternalMarkup("Veja <b>isso</b> agora")).toBe("Veja <b>isso</b> agora");
  });
});

async function web(name: string) {
  const script: ScriptTurn[] = [];
  const w = await bootWorld(name, { script });
  const as = w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` });
  const ask = async (q: string) => {
    const n0 = (await w.assistantMessages()).length;
    await as.mutation(api.copilot.send, { businessId: w.ids.business, text: q });
    await w.drain();
    return (await w.assistantMessages()).slice(n0);
  };
  return { w, script, ask };
}

describe("T10: chat web ponta a ponta", () => {
  beforeEach(() => {
    process.env.GEMINI_API_KEY = "chave-de-teste";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("aprovar pelo site: texto sem tag e o cartão de verdade (com botões) é o da ferramenta", async () => {
    const { w, script, ask } = await web("web");
    script.push(
      () => [call("aprovar_post", { post_id: w.ids.smashFoto })],
      () => [text(`Posso aprovar o Smash duplo na chapa? ${FORMS[0]}`)],
    );
    const last = (await ask("aprova o smash duplo")).at(-1)!;
    expect(last.content).not.toMatch(LEAK);
    expect(last.content).toMatch(/Smash duplo/);
    expect(last.pendingAction?.tool).toBe("aprovar_post");
    expect(last.pendingAction!.label).not.toMatch(LEAK);
  });

  it("sem ferramenta: tag no texto some e não vira cartão inventado", async () => {
    const { script, ask } = await web("web-texto");
    script.push(() => [text(`O Smash duplo está na fila de aprovação. ${FORMS[6]} As fotos ficaram lindas.`)]);
    const last = (await ask("e o smash?")).at(-1)!;
    expect(last.content).not.toMatch(LEAK);
    expect(last.content).toMatch(/fila de aprovação[\s\S]*fotos ficaram lindas/);
    expect(last.pendingAction).toBeUndefined();
  });

  it("tag nos argumentos da ferramenta não chega ao rótulo do cartão nem ao que será gravado", async () => {
    const { w, script, ask } = await web("web-args");
    script.push(
      () => [call("registrar_no_diario", { texto: "Acabou o pão <cartao_confirmacao><acao>Anotar</acao></cartao_confirmacao>" })],
      () => [text("Posso anotar?")],
    );
    const last = (await ask("acabou o pão, anota aí")).at(-1)!;
    expect(last.pendingAction?.tool).toBe("registrar_no_diario");
    expect(last.pendingAction!.label).toMatch(/Acabou o pão/);
    expect(last.pendingAction!.label).not.toMatch(LEAK);
    expect(last.pendingAction!.args).not.toMatch(LEAK);
    expect(last.content).not.toMatch(LEAK);
    // O cartão com os argumentos limpos continua valendo: confirmar grava a anotação sem a tag.
    const as = w.t.withIdentity({ subject: `${w.ids.demoUser}|sessao-web` });
    const res = await as.mutation(api.copilot.confirmAction, { messageId: last._id, accept: true });
    expect(res.ok).toBe(true);
    const diary = await w.t.run((ctx) => ctx.db.query("diaryEntries").collect());
    expect(diary.map((d) => d.text)).toContainEqual(expect.stringMatching(/^Acabou o pão/));
    for (const d of diary) expect(d.text).not.toMatch(LEAK);
  });
});
