import { afterEach, describe, expect, it, vi } from "vitest";
import { assuntosComProva, coberta, cortar, fatosDaCasa, formaForte, frasesDe, lerJuiz, numeroSemProva, type Fato } from "../convex/lib/ficha";
import { conferirFatos } from "../convex/lib/juizDeFatos";
import { playbookBlock, selectPrinciples } from "../convex/lib/playbook";

const quimie = { name: "Quimie", niche: "Presentes artesanais", city: "São Paulo, SP", neighborhood: "Itaquera", menuHighlights: ["Carteira de tecido"], ctas: { whatsapp: "+55 11 99999-0000" } };
const fatos: Fato[] = [
  ...fatosDaCasa({ business: quimie, knowledge: [{ kind: "fato", text: "Abre de segunda a sábado, das 9h às 18h" }, { kind: "nao_fazer", text: "Nunca dizer que é couro" }] }),
  { id: "M0", texto: "Carteira azul com estampa de flores", fonte: "foto" },
];
const id = (trecho: string) => fatos.find((f) => f.texto.includes(trecho))!.id;
const ler = (texto: string, item: object, at?: number) => {
  const frases = frasesDe([{ id: "legenda", text: texto }]);
  return lerJuiz({ itens: frases.map((f) => ({ n: f.n, afirma: "", fato: "", trecho: "", ...item })) }, frases, fatos, at);
};

describe("ficha de fatos", () => {
  it("o que o dono proibiu não vira prova", () => {
    expect(fatos.some((f) => /couro/i.test(f.texto))).toBe(false);
  });
  it("a frase só passa com um trecho que existe no fato citado", () => {
    expect(ler("Carteira de tecido para dar de presente.", { afirma: "é de tecido", fato: id("tecido"), trecho: "Carteira de tecido" })).toEqual([]);
    expect(ler("Carteira de couro.", { afirma: "é de couro", fato: id("tecido"), trecho: "Carteira de couro" })).toHaveLength(1);
    expect(ler("Costura reforçada.", { afirma: "costura reforçada", fato: "F99", trecho: "costura" })).toHaveLength(1);
    expect(ler("Costura reforçada.", { afirma: "costura reforçada" })).toHaveLength(1);
    expect(ler("Vem conhecer!", {})).toEqual([]);
  });
  it("a conferência dizer que não há afirmação não basta quando a forma da frase diz o contrário", () => {
    for (const t of ["A carteira mais amada da zona leste", "Todo mundo comenta", "O melhor presente de Itaquera", "Quem compra sempre volta", "Nossas clientes amam", "Há anos com você", "Avaliação máxima no Google"]) {
      expect(formaForte(t), t).not.toBeNull();
      expect(ler(t, {}), t).toHaveLength(1);
    }
    for (const t of ["Chama no WhatsApp", "O Natal está chegando", "Qual é a sua favorita?", "Um presente com a sua cara", "Quer saber mais?"]) expect(formaForte(t), t).toBeNull();
  });
  it("prova pela metade não vale, e o pedido diz o assunto mas não prova elogio", () => {
    expect(ler("Carteira de tecido impecável.", { afirma: "é de tecido", fato: id("tecido"), trecho: "Carteira de tecido", sobra: "impecável" })).toMatchObject([{ afirma: "impecável" }]);
    const pedido: Fato[] = [...fatos, { id: "F90", texto: "Assunto pedido: a carteira que os clientes amam", fonte: "pedido" }];
    const frases = frasesDe([{ id: "gancho", text: "A carteira que os clientes amam" }]);
    expect(lerJuiz({ itens: [{ n: 1, afirma: "clientes amam", fato: "F90", trecho: "os clientes amam", sobra: "" }] }, frases, pedido)).toHaveLength(1);
  });
  it("frase feita só com palavras da ficha passa sem depender da IA", () => {
    expect(coberta("Presentes artesanais da Quimie em Itaquera", fatos)).toBe(true);
    expect(coberta("Carteiras de tecido com estampa de flores", fatos)).toBe(true);
    expect(coberta("Carteira de couro", fatos)).toBe(false);
    expect(coberta("A carteira mais artesanal de Itaquera", fatos)).toBe(false);
  });
  it("foto não prova comparação nem opinião", () => {
    expect(ler("A mais linda estampa de flores", { afirma: "é a mais linda", fato: "M0", trecho: "estampa de flores" })).toHaveLength(1);
  });
  it("número precisa existir na ficha; telefone, data e ano do post passam", () => {
    const at = Date.UTC(2026, 11, 19, 15);
    expect(numeroSemProva("Nota 5/5 no Google", fatos, at)).toBe("5");
    expect(numeroSemProva("Mais de 200 vendidas", fatos, at)).toBe("200");
    expect(numeroSemProva("Natal 2025", fatos, at)).toBe("2025");
    expect(numeroSemProva("Chama: (11) 99999-0000. Até as 18h. Natal 2026, dia 25 de dezembro", fatos, at)).toBeNull();
    expect(numeroSemProva("Chama: (11) 98888-0000", fatos, at)).not.toBeNull();
  });
  it("resposta incompleta não aprova ninguém", () => {
    const frases = frasesDe([{ id: "a", text: "Oi. Tudo bem?" }]);
    expect(frases).toHaveLength(2);
    expect(lerJuiz({ itens: [{ n: 1, afirma: "", fato: "", trecho: "" }] }, frases, fatos)).toBeNull();
    expect(lerJuiz("nada", frases, fatos)).toBeNull();
  });
  it("cortar guarda as quebras de linha", () => {
    expect(cortar([{ id: "legenda", text: "Oi, Itaquera.\n\nÉ de couro. Vem ver.\n\nChama!" }], [{ peca: "legenda", frase: "É de couro.", afirma: "couro" }])[0].text).toBe("Oi, Itaquera.\n\nVem ver.\n\nChama!");
  });
  it("hashtag só nasce do que está no post ou na ficha", () => {
    expect(assuntosComProva(["carteira de tecido", "natal 2025", "couro legítimo", "Natal", "melhor de Itaquera"], ["Natal com a Quimie"], fatos)).toEqual(["carteira de tecido", "Natal"]);
  });
  it("sem avaliação, o roteiro não pede nota nem elogio de cliente", () => {
    for (const format of ["reel", "carrossel", "foto"] as const)
      for (const goal of ["pedido", "reputacao", "alcance"] as const) {
        const p = selectPrinciples({ format, goal, niche: "Presentes", semAvaliacao: true, max: 8 });
        expect(p.some((x) => x.categoria === "prova_social")).toBe(false);
        expect(playbookBlock(p, 5000).replace(/Ética:.*/, "")).not.toMatch(/junto da nota|prova real/);
      }
  });
});

describe("conferência com a IA", () => {
  const ENV = { ...process.env };
  afterEach(() => {
    process.env = { ...ENV };
    vi.unstubAllGlobals();
  });
  const responde = (...saidas: unknown[]) => {
    process.env.GEMINI_API_KEY = "chave-de-teste";
    const fetchMock = vi.fn(async () => {
      const s = saidas.shift();
      return s === undefined ? new Response("{}", { status: 400 }) : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(s) }] } }] }));
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const nada = { afirma: "", fato: "", trecho: "" };

  it("corrige uma vez, confere só a frase nova e corta o que insistir", async () => {
    const chamadas = responde(
      { itens: [{ n: 1, ...nada }, { n: 2, afirma: "é de couro", fato: "", trecho: "" }] },
      { pecas: [{ id: "E0", texto: "Acabamento premium." }] },
      { itens: [{ n: 1, afirma: "acabamento premium", fato: "", trecho: "" }] },
    );
    const out = await conferirFatos([{ id: "legenda", text: "Oi, Itaquera! É de couro legítimo." }], fatos);
    expect(out.pecas).toEqual([{ id: "legenda", text: "Oi, Itaquera!" }]);
    expect(chamadas).toHaveBeenCalledTimes(3);
  });
  it("texto limpo custa uma chamada só", async () => {
    const chamadas = responde({ itens: [{ n: 1, ...nada }] });
    expect((await conferirFatos([{ id: "gancho", text: "Já pensou no presente?" }], fatos)).corrigidas).toEqual([]);
    expect(chamadas).toHaveBeenCalledTimes(1);
  });
  it("sem a IA, corta pela forma, pelo número e pela lista antiga", async () => {
    responde();
    const out = await conferirFatos([{ id: "legenda", text: "Vem conhecer! Todo mundo ama. Nota 5/5. É de couro." }], fatos);
    expect(out).toMatchObject({ porIa: false, pecas: [{ text: "Vem conhecer!" }] });
  });
});
