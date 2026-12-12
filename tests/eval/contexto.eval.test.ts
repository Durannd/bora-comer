// Escolha da ferramenta na 1ª volta com o MODELO REAL: lista completa x ferramentas sob demanda, nos 80 pedidos de
// contexto.casos.ts. Não abre banco nem executa nada: só manda as mesmas instruções e ferramentas do copiloto.
// Não roda no `npm test`:
//   GEMINI_API_KEY=… EVAL_REAL=1 EVAL_MODO=completo EVAL_OUT=/caminho/saida.jsonl npx vitest run tests/eval/contexto.eval.test.ts
// EVAL_MODO: completo ou rota. EVAL_MODELO: outro modelo (padrão, o do copiloto). EVAL_ONLY=a1,m2 filtra.
import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildFunctionDeclarations, buildSystemPrompt, toolsFor } from "../../convex/lib/copilot";
import { atalhoDe, LEITURAS } from "../../convex/lib/atalhos";
import { ABRIR_MAIS, ferramentasDo, grupoDe } from "../../convex/lib/ferramentasSobDemanda";
import { acertou, TODOS } from "./contexto.casos";

const KEY = process.env.GEMINI_API_KEY;
const MODO = process.env.EVAL_MODO ?? "completo";
const MODELO = process.env.EVAL_MODELO ?? "gemini-3.1-flash-lite";
// Pausa entre chamadas, para caber na cota de tokens por minuto.
const PAUSA = Number(process.env.EVAL_PAUSA ?? 4000);
const ONLY = (process.env.EVAL_ONLY ?? "").split(",").filter(Boolean);
const run = process.env.EVAL_REAL === "1" && KEY ? describe : describe.skip;

const NEGOCIO = { name: "Bora Burger", niche: "hamburgueria", neighborhood: "Água Verde", city: "Curitiba" };
type Uso = { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };

type Parte = { functionCall?: { name: string } };

async function chamar(texto: string, tools: ReturnType<typeof toolsFor>, antes: Parte[] = []) {
  const system = buildSystemPrompt(NEGOCIO, { role: "dono", channel: "web", now: Date.parse("2026-12-12T13:00:00Z"), request: texto });
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: system }] },
    contents: [
      { role: "user", parts: [{ text: texto }] },
      ...(antes.length
        ? [
            { role: "model", parts: antes },
            { role: "user", parts: antes.filter((p) => p.functionCall).map((p) => ({ functionResponse: { name: p.functionCall!.name, response: { resultado: "lista completa aberta: chame agora a ferramenta que o pedido precisa" } } })) },
          ]
        : []),
    ],
    tools: buildFunctionDeclarations(tools),
    toolConfig: { functionCallingConfig: { mode: "ANY" } },
    generationConfig: { temperature: 0.2, maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: "low" } },
  });
  await new Promise((ok) => setTimeout(ok, PAUSA));
  for (let i = 0; ; i++) {
    const t0 = Date.now();
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": KEY!, "Content-Type": "application/json" },
      body,
    });
    if (!r.ok) {
      const erro = await r.text();
      // Cota por minuto: diz qual foi (sem a chave) e espera a janela virar.
      if (i === 0) console.log(`HTTP ${r.status} ${/"quotaId": "([^"]+)"/.exec(erro)?.[1] ?? ""} ${/"quotaValue": "([^"]+)"/.exec(erro)?.[1] ?? ""}`);
      if (i >= 3 || (r.status !== 429 && r.status < 500)) throw new Error(`HTTP ${r.status} ${erro.slice(0, 200)}`);
      await new Promise((ok) => setTimeout(ok, r.status === 429 ? 30_000 : 3000));
      continue;
    }
    const d = (await r.json()) as { candidates?: Array<{ content?: { parts?: Parte[] } }>; usageMetadata?: Uso };
    const u = d.usageMetadata ?? {};
    const partes = d.candidates?.[0]?.content?.parts ?? [];
    return {
      partes,
      nomes: partes.flatMap((p) => (p.functionCall ? [p.functionCall.name] : [])),
      uso: { p: u.promptTokenCount ?? 0, c: u.cachedContentTokenCount ?? 0, o: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
      ms: Date.now() - t0,
    };
  }
}

run(`contexto: ${MODO} em ${MODELO}`, () => {
  it("escolhe a ferramenta certa", { timeout: 1_500_000 }, async () => {
    const linhas: Array<{ id: string; ok: boolean; rota: string; nomes: string[]; p: number; c: number; o: number; ms: number; voltas: number; n: number }> = [];
    const permitidas = toolsFor("dono");
    for (const caso of TODOS.filter((c) => !ONLY.length || ONLY.includes(c.id))) {
      const atalho = MODO === "rota" ? atalhoDe(caso.texto) : null;
      if (atalho) {
        const nomes = atalho === "ajuda" ? ["o_que_sei_fazer"] : [...LEITURAS[atalho]];
        linhas.push({ id: caso.id, ok: acertou(caso, nomes), rota: `atalho:${atalho}`, nomes, p: 0, c: 0, o: 0, ms: 0, voltas: 0, n: 0 });
        if (process.env.EVAL_OUT) appendFileSync(process.env.EVAL_OUT, `${JSON.stringify(linhas.at(-1))}\n`);
        continue;
      }
      const grupo = MODO === "rota" ? grupoDe(caso.texto) : "completo";
      const tools = ferramentasDo(grupo, permitidas);
      const r = await chamar(caso.texto, tools);
      const linha = { id: caso.id, ok: false, rota: grupo as string, nomes: r.nomes, ...r.uso, ms: r.ms, voltas: 1, n: tools.length };
      if (r.nomes.includes(ABRIR_MAIS)) {
        const r2 = await chamar(caso.texto, permitidas, r.partes);
        Object.assign(linha, { rota: `${grupo}>completo`, nomes: [...r.nomes, ...r2.nomes], p: linha.p + r2.uso.p, c: linha.c + r2.uso.c, o: linha.o + r2.uso.o, ms: linha.ms + r2.ms, voltas: 2 });
      }
      linha.ok = acertou(caso, linha.nomes);
      linhas.push(linha);
      if (process.env.EVAL_OUT) appendFileSync(process.env.EVAL_OUT, `${JSON.stringify(linha)}\n`);
    }
    const soma = (f: (l: (typeof linhas)[number]) => number) => linhas.reduce((a, l) => a + f(l), 0);
    const n = linhas.length;
    const resumo = {
      modo: MODO, modelo: MODELO, casos: n, acertos: linhas.filter((l) => l.ok).length, erros: linhas.filter((l) => !l.ok).map((l) => `${l.id}:${l.nomes.join("+")}`),
      entrada: soma((l) => l.p), cache: soma((l) => l.c), saida: soma((l) => l.o), ms_medio: Math.round(soma((l) => l.ms) / n), voltas: soma((l) => l.voltas), ferramentas_media: soma((l) => l.n) / n,
    };
    if (process.env.EVAL_OUT) appendFileSync(process.env.EVAL_OUT, `${JSON.stringify(resumo)}\n`);
    console.log(JSON.stringify(resumo));
    expect(n).toBeGreaterThan(0);
  });
});
