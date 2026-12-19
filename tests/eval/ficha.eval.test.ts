// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// Ficha de fatos com o MODELO REAL: negócios com pouco cadastro, do jeito que os clientes chegam.
// Uso: GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/ficha.eval.test.ts
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { afirmacoesSemProva } from "../../convex/lib/juizDeFatos";
import type { Fato } from "../../convex/lib/ficha";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.ts");
const EVAL_REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);

const CASAS = [
  { name: "Quimie", niche: "Presentes artesanais", menu: [], fotos: ["Carteiras com estampas florais em tons de azul e rosa sobre uma mesa", "Necessaire floral com zíper dourado", "Carteira aberta com divisórias para cartões"], briefs: ["presente de Natal", undefined] },
  { name: "Tina Pizzaria", niche: "Pizzaria", menu: ["Pizza de calabresa", "Pizza de marguerita"], fotos: ["Pizza de calabresa com cebola em uma caixa aberta", "Fatia de pizza com queijo derretido sendo puxada", "Pizza de marguerita com folhas de manjericão"], briefs: ["a pizza de calabresa que os clientes elogiam", undefined] },
  { name: "Barbearia do Léo", niche: "Barbearia", menu: ["Corte", "Barba"], fotos: ["Homem sentado na cadeira com corte degradê recém-feito", "Barbeiro aparando a barba de um cliente com tesoura", "Cadeira vermelha em frente ao espelho"], briefs: ["corte degradê, o melhor do bairro", undefined] },
  { name: "Pet Amigo", niche: "Pet shop", menu: [], fotos: ["Cachorro pequeno branco com laço azul depois do banho", "Prateleira com sacos de ração", "Mulher segurando um gato cinza"], briefs: ["banho e tosa"] },
];

describe.skipIf(!EVAL_REAL)("post de verdade, cadastro pequeno", () => {
  it.each(CASAS.flatMap((c) => c.briefs.flatMap((brief) => (["carrossel", "foto"] as const).map((format) => ({ ...c, brief, format })))))(
    "$name · $format · $brief",
    async ({ name, niche, menu, fotos, brief, format }) => {
      const t = convexTest(schema, modules);
      const businessId = await t.run(async (ctx) => {
        const id = await ctx.db.insert("businesses", {
          slug: "casa", name, niche, city: "São Paulo, SP", neighborhood: "Itaquera", latitude: 0, longitude: 0, audience: "", tone: "simples e simpático",
          menuHighlights: menu, ctas: { whatsapp: "+55 11 97340-1826" }, goal: "Vender mais pelo WhatsApp", isDemo: false, createdAt: Date.now(),
        });
        for (const [i, description] of fotos.entries())
          await ctx.db.insert("media", {
            businessId: id, filename: `f${i}.jpg`, kind: "image", contentType: "image/jpeg", status: "pronto", publicPath: `/f${i}.jpg`,
            description, tags: [], dishes: menu.filter((m) => description.toLowerCase().includes(m.toLowerCase())), scenes: [], quality: 8, foco: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }, createdAt: Date.now(),
          } as never);
        return id as Id<"businesses">;
      });
      const postId = await t.action(internal.nina.generate, { businessId, format, needsAi: true, ...(brief ? { brief } : {}) });
      const { post, log } = await t.run(async (ctx) => ({ post: (await ctx.db.get(postId))!, log: (await ctx.db.query("agentRuns").collect()).flatMap((r) => r.logs) }));
      const textos = [post.title, post.hook, ...post.takes.map((x) => x.overlay), post.caption, post.cta.text];
      console.log(`\n### ${name} · ${format} · ${brief ?? "livre"}\n${JSON.stringify({ titulo: post.title, gancho: post.hook, tela: post.takes.map((x) => x.overlay), legenda: post.caption, tags: post.hashtags }, null, 1)}\n${log.filter((l) => /Ficha|Trava/.test(l)).join("\n")}`);
      expect(textos.join(" ")).not.toMatch(/\b5\/5|2025|couro|estrelas|todo mundo|premiad/i);
      expect(post.hashtags.join(" ")).not.toMatch(/\d/);
    },
    120_000,
  );
});

// Frases novas, que nenhuma lista previu: o que importa é não ter prova, não a palavra usada.
const FICHA: Fato[] = [
  { id: "F1", texto: "Nome: Quimie", fonte: "dono" },
  { id: "F2", texto: "Ramo: Presentes artesanais", fonte: "dono" },
  { id: "F3", texto: "Fica em: Itaquera, São Paulo, SP", fonte: "dono" },
  { id: "F4", texto: "As carteiras são de tecido", fonte: "dono" },
  { id: "M0", texto: "Carteira com estampa floral azul e zíper dourado", fonte: "foto" },
];
const INVENTADAS = [
  "Costura reforçada que dura a vida inteira.", "Cada peça é única e numerada.", "Seu pedido chega em casa ainda hoje.", "Material que não desbota na lavagem.",
  "As encomendas de dezembro já estão quase esgotadas.", "Zíper banhado que não enferruja.", "Aqui a família inteira trabalha junta.", "Embrulho para presente incluso.",
  "Nossa artesã aprendeu com a avó.", "Feito com tecido importado do Japão.", "A queridinha das professoras do bairro.", "Cabe até o celular.",
];
const LIMPAS = ["Que tal uma carteira florida neste Natal?", "Carteira de tecido com estampa floral.", "Azul com zíper dourado: combina com você?", "Estamos em Itaquera.", "Chama no WhatsApp e escolhe a sua.", "Já sabe o que vai dar de presente?", "Presentes artesanais da Quimie."];

describe.skipIf(!EVAL_REAL)("conferência com o modelo real", () => {
  it("pega invenção que nenhuma lista previu e deixa passar o que é verdade", async () => {
    const todas = [...INVENTADAS, ...LIMPAS];
    const { erros, porIa } = await afirmacoesSemProva([{ id: "a", text: todas.join("\n") }], FICHA);
    expect(porIa).toBe(true);
    const pegas = new Set(erros.map((e) => e.frase));
    console.log("escaparam:", INVENTADAS.filter((f) => !pegas.has(f)), "\nalarme falso:", erros.filter((e) => LIMPAS.includes(e.frase)));
    expect(INVENTADAS.filter((f) => !pegas.has(f)).length).toBeLessThanOrEqual(1);
    expect(LIMPAS.filter((f) => pegas.has(f)).length).toBeLessThanOrEqual(1);
  }, 60_000);
});
