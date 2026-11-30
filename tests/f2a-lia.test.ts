// F2a (QA L13): rascunho da Lia sem clichê de IA, citando o caso e com o nome da casa.
import { describe, expect, it } from "vitest";
import { polishReply, replyIssues, replyRules, sanitizeReply } from "../convex/lib/heuristics";

const OPTS = { name: "Bora Comer", menu: ["Smash duplo", "Milkshake de doce de leite"] };
const caro = { source: "google", rating: 2, sentiment: "negativo", themes: ["preco"], text: "Achei caro pelo tamanho. R$ 42 num burger que é menor que o da concorrência." };

describe("Lia sem cara de IA", () => {
  it("o clichê da QA sai e o nome da casa entra", () => {
    const draft = "Agradecemos seu comentário sobre o tamanho do burger. Vamos levar em consideração para futuras melhorias.";
    expect(replyIssues(draft, caro, OPTS)).toEqual(["cliche", "sem_nome"]);
    const out = polishReply(draft, caro, OPTS);
    expect(out).toBe("Agradecemos seu comentário sobre o tamanho do burger. Equipe Bora Comer.");
    expect(replyIssues(out, caro, OPTS)).toEqual([]);
  });

  it("acusa o rascunho que não cita nada da avaliação", () => {
    const entrega = { source: "ifood", rating: 2, sentiment: "negativo", themes: ["entrega"], text: "O lanche chegou frio e amassado." };
    expect(replyIssues("Estamos trabalhando para melhorar nossa logística.", entrega, OPTS)).toContain("sem_caso_concreto");
    expect(replyIssues("Sentimos muito pelo lanche frio, o Bora Comer vai rever a embalagem.", entrega, OPTS)).toEqual([]);
  });

  it("sanitizeReply aplica a trava quando recebe o nome; cobrança continua pedindo o pedido", () => {
    const elogio = { source: "google", rating: 5, sentiment: "positivo", themes: ["sabor"], text: "Adorei o milkshake de doce de leite." };
    expect(sanitizeReply("Valeu! O milkshake de doce de leite é nosso favorito.", elogio, null, OPTS)).toMatch(/Abraço da equipe Bora Comer!$/);
    const cobranca = { source: "reclameaqui", rating: 1, sentiment: "negativo", text: "Cobraram duas vezes." };
    expect(sanitizeReply("Lamentamos o ocorrido. Volte sempre!", cobranca, null, OPTS)).toMatch(/número do pedido/);
  });

  it("o prompt pede o caso concreto e o nome da casa e lista os clichês", () => {
    const rules = replyRules({ tone: "leve", menu: OPTS.menu, name: "Bora Comer" });
    expect(rules).toMatch(/problema concreto/);
    expect(rules).toMatch(/equipe do Bora Comer/);
    expect(rules).toMatch(/futuras melhorias/);
  });
});
