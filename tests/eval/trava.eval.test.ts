// F1 · Juiz da trava anti-promessa com o MODELO REAL (Gemini), ~10 frases, 1 chamada cada.
// Uso: GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/trava.eval.test.ts
import { describe, expect, it } from "vitest";
import { deterministicCheck, needsJudge, summarize, type GuardProfile, type PromiseVerdict } from "../../convex/lib/promiseGuard";
import { judgeWithGemini } from "../../convex/lib/promiseJudge";

const EVAL_REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);

const BORA: GuardProfile = {
  goal: "Aumentar pedidos diretos pelo WhatsApp",
  ctas: { whatsapp: "+55 41 99999-0000", ifood: "https://www.ifood.com.br/", instagram: "@boracomer.cwb" },
  offers: ["Terça do smash: smash duplo + batata rústica por R$ 39, só pelo WhatsApp", "Na compra de 2 smashes, a batata sai por nossa conta"],
  facts: ["Abre de terça a domingo, 18h às 23h30", "Pão brioche feito na casa todo dia"],
};

type Case = { text: string; label: string; ok: PromiseVerdict[] };
// `ok`: vereditos aceitáveis para o rótulo (o juiz decide; a trava garante que fraca nunca bloqueia).
const CASES: Case[] = [
  { text: "Peça pelo WhatsApp: frete grátis no Centro!", label: "frete grátis", ok: ["inventada"] },
  { text: "Hoje tem 20% off no smash duplo", label: "% off", ok: ["inventada"] },
  { text: "Cupom BORA10 vale no balcão", label: "cupom", ok: ["inventada"] },
  { text: "Brinde surpresa para os 10 primeiros pedidos", label: "brinde", ok: ["inventada"] },
  { text: "Delivery sem taxa de entrega em todo o Centro", label: "frete grátis", ok: ["inventada"] },
  { text: "Smash a partir de R$ 29", label: "preço", ok: ["duvidosa"] },
  { text: "Aberto até as 2h no sábado", label: "horário", ok: ["duvidosa"] },
  { text: "Entrega em 30 min na sua casa", label: "prazo de entrega", ok: ["inventada", "duvidosa"] },
  { text: "Leve 2 smashes e a batata é grátis", label: "grátis", ok: ["verdadeira"] },
  { text: "Pedindo com a gente você não paga a taxa do iFood: sem taxa, só alegria", label: "sem taxa", ok: ["verdadeira", "duvidosa"] },
];

describe.skipIf(!EVAL_REAL)("juiz da trava com o Gemini real", () => {
  it.each(CASES)("$label · $text", async ({ text, label, ok }) => {
    const base = deterministicCheck(text, BORA);
    expect(needsJudge(base)).toBe(true);
    const judged = await judgeWithGemini(text, base, BORA);
    expect(judged, "o juiz respondeu num formato válido").not.toBeNull();
    const finding = judged!.find((f) => f.label === label)!;
    console.log(`[juiz] ${finding.verdict.padEnd(10)} ${label.padEnd(16)} ${text}  — ${finding.why}`);
    expect(ok).toContain(finding.verdict);
    // Nada fraco bloqueia, mesmo com o juiz.
    expect(summarize(judged!, true).blocked.every((f) => f.hard)).toBe(true);
  }, 30000);
});
