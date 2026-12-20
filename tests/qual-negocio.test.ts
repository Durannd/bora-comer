// De qual negócio a pessoa está falando (convex/lib/messaging/negocio): nomes, decisão e textos. Tudo puro.
import { describe, expect, it } from "vitest";
import {
  botaoDoLote,
  citados,
  comNome,
  decidirNegocio,
  ehPedido,
  ehSimOuNao,
  ofertaNoSite,
  pareceDeOutro,
  perguntaDeNegocio,
  REGRA,
  separarPedidos,
  type Candidato,
  type Entrada,
} from "../convex/lib/messaging/negocio";
import { parseReplyId } from "../convex/lib/whatsapp";
import { utf8Bytes } from "../convex/lib/messaging/types";

const TINA: Candidato = { id: "tina", nome: "Tina Pizzaria", ramo: "pizzaria" };
const SWEET: Candidato = { id: "sweet", nome: "Sweet Premium Empório", ramo: "loja de presentes" };
const PET: Candidato = { id: "pet", nome: "pet shop tanaka", ramo: "pet shop" };
const QUIMIE: Candidato = { id: "quimie", nome: "Quimie", ramo: "loja de roupas" };
const BORA: Candidato = { id: "bora", nome: "Bora Comer", ramo: "hamburgueria artesanal" };
const TODOS = [TINA, SWEET, PET, QUIMIE, BORA];

/** "tina" = certeza; "tina?" = pode ser; "a|b" = serve aos dois. */
const quem = (t: string, cands = TODOS) => citados(t, cands).map((c) => `${c.negado ? "!" : ""}${c.ids.join("|")}${c.certo ? "" : "?"}`);

describe("nome citado", () => {
  it.each([
    ["faz um post da Tina", ["tina"]],
    ["FAZ UM POST DA TÍNA", ["tina"]],
    ["pro sweet", ["sweet"]],
    ["essas são do Sweet Premium", ["sweet"]],
    ["sweetpremiumemporio", ["sweet"]],
    ["post do empório", ["sweet"]],
    ["posta um story na pizzaria da tina", ["tina"]],
    ["faz um post da pizzaria", ["tina"]],
    ["um reel do pet shop", ["pet"]],
    ["story pro tanaca", ["pet"]],
    ["fotos da kimie", ["quimie"]],
    ["é da quimei", ["quimie"]],
    ["posta na thina", ["tina"]],
    ["é da tnia", ["tina"]],
    ["pro switt", ["sweet"]],
    ["Tina, faz um post da calabresa", ["tina"]],
    ["faz um post do Bora Comer", ["bora"]],
    ["quimie", ["quimie"]],
  ])("%s", (t, esperado) => expect(quem(t)).toEqual(esperado));

  it.each([
    "bora comer hoje?",
    "bora comer",
    "a cliente Tina reclamou da demora",
    "a Tina falou que amanhã não vem",
  ])("pode ser outra coisa: %s", (t) => expect(quem(t).every((x) => x.endsWith("?"))).toBe(true));

  it.each([
    "eu tinha uma foto melhor",
    "faz um post de pizza",
    "quero o plano premium",
    "foto de um pet fofo",
    "bom dia",
    "vem comer com a gente",
    "da química do bolo",
    "qual a rotina da semana",
    "",
  ])("não cita ninguém: %s", (t) => expect(quem(t)).toEqual([]));

  it("nome que serve a dois; e o detalhe que desempata", () => {
    const CAFE: Candidato = { id: "cafe", nome: "Sweet Café" };
    expect(quem("post do sweet", [SWEET, CAFE])).toEqual(["sweet|cafe"]);
    expect(quem("post do sweet café", [SWEET, CAFE])).toEqual(["cafe"]);
  });

  it("negação: 'não é da tina, é do sweet'", () => {
    expect(quem("não é da tina, é do sweet")).toEqual(["!tina", "sweet"]);
    expect(quem("não, é do sweet")).toEqual(["sweet"]);
  });
});

const AGORA = Date.parse("2026-12-20T15:00:00-03:00");
const min = (n: number) => AGORA - n * 60000;
const decide = (texto: string, e: Partial<Entrada> = {}) =>
  decidirNegocio({ agora: AGORA, tipo: "texto", texto, candidatos: TODOS, atual: "tina", assuntoAt: min(2), ...e });
const foto = (e: Partial<Entrada> = {}, legenda = "") => decide(legenda, { tipo: "midia", ...e });

describe("a decisão", () => {
  it("citou outro: troca; citou o mesmo: segue; só o nome: muda o assunto", () => {
    expect(decide("faz um post do sweet")).toMatchObject({ acao: "troca", id: "sweet", porque: "disse" });
    expect(decide("faz um post da tina")).toMatchObject({ acao: "segue", id: "tina" });
    expect(decide("agora é o sweet")).toEqual({ acao: "escolhe", id: "sweet" });
    expect(decide("quero falar da minha outra loja", { candidatos: [TINA, SWEET] })).toMatchObject({ acao: "troca", id: "sweet" });
  });

  it("na dúvida pergunta, não troca", () => {
    expect(decide("bora comer hoje?")).toEqual({ acao: "pergunta", motivo: "sera", opcoes: ["bora", "tina"] });
    expect(decide("bora comer hoje?", { atual: "bora" })).toMatchObject({ acao: "segue", id: "bora" });
  });

  it("pedido genérico: segue com assunto recente; parado ou sem assunto, pergunta", () => {
    expect(decide("faz um post")).toMatchObject({ acao: "segue", id: "tina", porque: "assunto" });
    expect(decide("faz um post", { assuntoAt: AGORA - REGRA.ASSUNTO_RECENTE_MS - 1 })).toMatchObject({ acao: "pergunta", motivo: "parado" });
    expect(decide("faz um post", { atual: null })).toMatchObject({ acao: "pergunta", motivo: "sem_assunto" });
    expect(decide("bom dia", { assuntoAt: min(600) })).toMatchObject({ acao: "segue", id: "tina" });
    expect(decide("faz um post de ração nova", {})).toEqual({ acao: "pergunta", motivo: "ramo", opcoes: ["pet", "tina"] });
  });

  it("foto sem dono", () => {
    expect(foto()).toMatchObject({ acao: "segue", id: "tina", deduzido: true });
    expect(foto({ assuntoAt: min(45) })).toMatchObject({ acao: "pergunta", motivo: "parado" });
    expect(foto({ trocaCitadaAt: min(2) })).toMatchObject({ acao: "pergunta", motivo: "troca_recente" });
    expect(foto({ trocaCitadaAt: min(10) })).toMatchObject({ acao: "segue" });
    expect(foto({}, "chegou ração de filhote")).toMatchObject({ acao: "pergunta", motivo: "ramo" });
    expect(foto({}, "novidade do sweet")).toMatchObject({ acao: "troca", id: "sweet", porque: "disse" });
    expect(foto({ perguntaAberta: true })).toEqual({ acao: "junta" });
    expect(foto({ avisos: [{ businessId: "pet", at: min(1) }] })).toMatchObject({ acao: "pergunta", motivo: "aviso", opcoes: ["pet", "tina"] });
  });

  it("só pergunta por negócios em que ela pode mandar foto", () => {
    const semPet = TODOS.map((c) => ({ ...c, podeEnviar: c.id !== "pet" }));
    expect(foto({ candidatos: semPet, atual: null })).toEqual({ acao: "pergunta", motivo: "sem_assunto", opcoes: ["tina", "sweet", "quimie", "bora"] });
    expect(foto({ candidatos: [TINA, { ...SWEET, podeEnviar: false }], atual: "sweet" })).toMatchObject({ acao: "troca", id: "tina", deduzido: true });
  });

  it("resposta à pergunta aberta, com ou sem mais pedido", () => {
    expect(decide("sweet", { perguntaAberta: true })).toEqual({ acao: "responde", id: "sweet", resto: false });
    expect(decide("bora comer", { perguntaAberta: true })).toEqual({ acao: "responde", id: "bora", resto: false });
    expect(decide("do sweet, e coloca o preço", { perguntaAberta: true })).toMatchObject({ acao: "responde", id: "sweet", resto: true });
    expect(decide("faz um post com elas", { perguntaAberta: true })).toEqual({ acao: "junta" });
  });

  it("corrige as últimas fotos por escrito", () => {
    const fotos = { ultimasFotos: { businessId: "tina", at: min(3) } };
    expect(decide("não, essas são do sweet", fotos)).toEqual({ acao: "corrige", id: "sweet", resto: false });
    expect(decide("faz um post com essas fotos no sweet", fotos)).toEqual({ acao: "corrige", id: "sweet", resto: true });
    expect(decide("não é da tina", { ...fotos, candidatos: [TINA, SWEET] })).toEqual({ acao: "corrige", id: "sweet", resto: false });
    expect(decide("não é da tina", fotos)).toMatchObject({ acao: "pergunta", motivo: "outro" });
    expect(decide("faz um post do sweet", fotos)).toMatchObject({ acao: "troca", id: "sweet" });
    expect(decide("essas são do sweet", { ultimasFotos: { businessId: "tina", at: min(60) } })).toEqual({ acao: "escolhe", id: "sweet" });
  });

  it("'Pode' vale para o cartão que espera; em dois negócios, pergunta", () => {
    expect(decide("pode", { esperando: ["sweet"] })).toMatchObject({ acao: "troca", id: "sweet", porque: "ok" });
    expect(decide("pode", { esperando: ["tina", "sweet"] })).toEqual({ acao: "pergunta", motivo: "ok", opcoes: ["tina", "sweet"] });
    expect(decide("pode", { esperando: ["outra-pessoa", "tina"] })).toMatchObject({ acao: "segue", id: "tina" });
    for (const t of ["pode", "Pode!", "sim", "publica agora", "posta sexta 19h", "não gostei", "cancela"]) expect(ehSimOuNao(t), t).toBe(true);
    for (const t of ["faz um post", "pode fazer um post de natal?", "posta a foto da pizza"]) expect([ehSimOuNao(t), ehPedido(t)], t).toEqual([false, true]);
  });

  it("aviso que chegou sozinho: responder vale para ele; com outro assunto quente, pergunta", () => {
    const avisos = [{ businessId: "sweet", at: min(1) }];
    expect(decide("responde que sentimos muito", { avisos, assuntoAt: min(90) })).toMatchObject({ acao: "troca", id: "sweet", porque: "aviso" });
    expect(decide("responde que sentimos muito", { avisos })).toEqual({ acao: "pergunta", motivo: "aviso", opcoes: ["sweet", "tina"] });
    expect(decide("faz um post", { avisos, assuntoAt: min(90) })).toMatchObject({ acao: "pergunta", motivo: "aviso" });
    expect(decide("sexta 19h", { avisos, fluxoAberto: true })).toMatchObject({ acao: "segue", id: "tina" });
    expect(decide("muda o preço", { avisos, respondeA: "sweet" })).toMatchObject({ acao: "troca", id: "sweet", porque: "respondeu" });
    expect(decide("muda o preço", { respondeA: "de-outra-pessoa" })).toMatchObject({ acao: "segue", id: "tina" });
  });

  it("dois negócios na mesma mensagem: um de cada vez, sem o nome do outro", () => {
    expect(decide("faz um post pra Tina e outro pro Sweet")).toEqual({ acao: "pergunta", motivo: "dois", opcoes: ["tina", "sweet"] });
    expect(separarPedidos("faz um post pra Tina e outro pro Sweet", TODOS)).toEqual([
      { id: "tina", texto: "faz um post pra Tina" },
      { id: "sweet", texto: "faz um post pro Sweet" },
    ]);
    expect(separarPedidos("Faz um story pra Tina com foto e vídeo, e muda o preço no Sweet", TODOS)).toEqual([
      { id: "tina", texto: "Faz um story pra Tina com foto e vídeo" },
      { id: "sweet", texto: "muda o preço no Sweet" },
    ]);
    expect(separarPedidos("faz um post pra tina e pro sweet", TODOS)?.[1]).toEqual({ id: "sweet", texto: "faz um post pro sweet" });
    expect(separarPedidos("usa a foto da tina no sweet", TODOS)).toBeNull();
    expect(separarPedidos("faz um post da tina", TODOS)).toBeNull();
  });
});

describe("no site vale o negócio da tela", () => {
  it("falou de outro: oferece a troca; do mesmo ou de nenhum: segue", () => {
    expect(ofertaNoSite("faz um post da Quimie", "tina", TODOS)).toEqual({ outros: ["quimie"], partes: null });
    expect(ofertaNoSite("faz um post", "tina", TODOS)).toBeNull();
    expect(ofertaNoSite("faz um post da tina", "tina", TODOS)).toBeNull();
    expect(ofertaNoSite("faz um post da Quimie", "tina", [TINA])).toBeNull();
    expect(ofertaNoSite("faz um post pra tina e outro pra quimie", "tina", TODOS)?.partes).toEqual([
      { id: "tina", texto: "faz um post pra tina" },
      { id: "quimie", texto: "faz um post pra quimie" },
    ]);
  });
});

describe("a foto combina com outro negócio?", () => {
  it("só com certeza dos dois lados", () => {
    expect(pareceDeOutro("saco de ração para filhotes", "tina", TODOS)).toBe("pet");
    expect(pareceDeOutro("pizza de calabresa", "tina", TODOS)).toBeNull();
    expect(pareceDeOutro("caixa em cima da mesa", "tina", TODOS)).toBeNull();
    expect(pareceDeOutro("pizza com um cachorro do lado", "pet", TODOS)).toBeNull();
    // Dois de comida: não dá para saber qual.
    expect(pareceDeOutro("hambúrguer com queijo", "pet", TODOS)).toBeNull();
  });
});

describe("botões e textos", () => {
  const id = "jd7c2v9x0q4m8k1n5b3z6w2r7t0y4p8s";
  it("o botão cabe no Telegram, volta inteiro e diz o nome", () => {
    const b = botaoDoLote(id, { id: `${id.slice(0, 31)}9`, nome: "Sweet Premium Empório" });
    expect(utf8Bytes(b.id)).toBeLessThanOrEqual(64);
    expect(parseReplyId(b.id)).toMatchObject({ kind: "lote", loteId: id });
    expect(b.title).toBe("Sweet Premium Empório");
  });
  it("uma pergunta para o álbum; lista quando não cabe em botões", () => {
    const opcoes = TODOS.map((c) => ({ id: c.id, nome: c.nome }));
    const tg = perguntaDeNegocio("telegram", "parado", id, opcoes, { pedido: false, fotos: 3, videos: 0 });
    expect(tg).toMatchObject({ kind: "buttons", body: "De qual negócio são essas fotos?" });
    expect(perguntaDeNegocio("whatsapp", "parado", id, opcoes, { pedido: true, fotos: 0, videos: 0 })).toMatchObject({ kind: "list", body: "Para qual negócio eu faço?" });
    expect(perguntaDeNegocio("whatsapp", "parado", id, opcoes.slice(0, 2), { pedido: false, fotos: 0, videos: 1 })).toMatchObject({ kind: "buttons", body: "De qual negócio é esse vídeo?" });
  });
  it("o nome vai no cartão, uma vez, e nunca no texto do post para copiar", () => {
    expect(comNome([{ kind: "text", text: "Oi" }], null)).toEqual([{ kind: "text", text: "Oi" }]);
    expect(comNome([{ kind: "text", text: "Olha" }, { kind: "buttons", body: "Posso postar?", buttons: [] }], "Tina Pizzaria")[1]).toMatchObject({ body: "*Tina Pizzaria*\nPosso postar?" });
    expect(comNome([{ kind: "text", text: "Legenda" }, { kind: "text", text: "Pronto!" }], "Tina", "ultima")).toEqual([
      { kind: "text", text: "Legenda" },
      { kind: "text", text: "*Tina*\nPronto!" },
    ]);
    const uma = comNome([{ kind: "text", text: "Oi" }], "Tina");
    expect(comNome(uma, "Tina")).toEqual(uma);
  });
  it("nada de travessão nem palavra interna", () => {
    for (const motivo of ["dois", "mesmo_nome", "sera", "outro", "ok", "sem_assunto", "parado", "aviso", "troca_recente", "ramo"] as const) {
      const m = perguntaDeNegocio("telegram", motivo, id, [{ id: "a", nome: "A" }, { id: "b", nome: "B" }], { pedido: false, fotos: 0, videos: 0 });
      expect((m as { body: string }).body).not.toMatch(/[—–]|sessão|tenant|contexto/i);
    }
  });
});
