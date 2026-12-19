// Do cadastro ao primeiro post: qual é o próximo passo, a partir do estado do servidor.
import { describe, expect, it } from "vitest";
import { changedPieces, fillPlace } from "../convex/lib/firstPostText";
import { firstPostStep, instagramHelp, nextQuestion, photoProblem, waitingPost, type FirstPostFacts } from "../lib/first-post";

const facts = (over: Partial<FirstPostFacts> = {}): FirstPostFacts => ({ telegramAvailable: true, telegramLinked: false, instagramConnected: false, posts: [], ...over });
const post = (status: string, createdAt = 1) => ({ _id: `${status}${createdAt}`, status, createdAt });

describe("próximo passo até o primeiro post", () => {
  it("Telegram, Instagram, foto, nessa ordem", () => {
    expect(firstPostStep(facts())).toBe("telegram");
    expect(firstPostStep(facts({ telegramLinked: true }))).toBe("instagram");
    expect(firstPostStep(facts({ telegramLinked: true, instagramConnected: true }))).toBe("foto");
  });
  it("'Fazer depois' pula só aquela conexão", () => {
    expect(firstPostStep(facts(), { telegram: true })).toBe("instagram");
    expect(firstPostStep(facts(), { telegram: true, instagram: true })).toBe("foto");
    expect(firstPostStep(facts(), { instagram: true })).toBe("telegram");
  });
  it("sem Telegram no ambiente, vai direto para o Instagram", () => {
    expect(firstPostStep(facts({ telegramAvailable: false }))).toBe("instagram");
  });
  it("post esperando o dono vem antes das conexões; rejeitado não conta", () => {
    expect(firstPostStep(facts({ posts: [post("aprovacao")] }))).toBe("post");
    expect(firstPostStep(facts({ posts: [post("rejeitado")] }), { telegram: true, instagram: true })).toBe("foto");
  });
  it("post aprovado (com ou sem Instagram) ou saída pela pessoa encerra", () => {
    for (const s of ["aprovado", "agendado", "publicando", "publicado"]) expect(firstPostStep(facts({ posts: [post(s), post("aprovacao")] }))).toBe("fim");
    expect(firstPostStep(facts({ posts: [post("aprovacao")] }), { fim: true })).toBe("fim");
  });
  it("mostra o post mais novo entre os que esperam", () => {
    expect(waitingPost([post("aprovacao", 1), post("aprovacao", 3), post("publicado", 9)])?.createdAt).toBe(3);
    expect(waitingPost([post("publicado")])).toBeNull();
  });
  it("cadastro retoma na primeira pergunta sem resposta", () => {
    expect(nextQuestion({ name: "", niche: "", city: "" })).toBe("name");
    expect(nextQuestion({ name: "Doces da Ana", niche: " ", city: "" })).toBe("niche");
    expect(nextQuestion({ name: "Doces da Ana", niche: "bolos", city: "" })).toBe("city");
  });
});

describe("quando algo falha", () => {
  it("separa limite do dia, IA ocupada e foto ruim (textos reais do servidor)", () => {
    expect(photoProblem("Limite diário de análises deste negócio atingido. Volte amanhã ou fale com a equipe.")).toBe("limite");
    expect(photoProblem("A Nina está com fila cheia agora. Tente de novo em alguns minutos.")).toBe("ocupado");
    expect(photoProblem("A Nina não conseguiu abrir este formato. Envie em JPG ou MP4.")).toBe("foto");
    expect(photoProblem(undefined)).toBe("ocupado");
  });
  it("volta do Instagram nunca mostra o código nem termo técnico", () => {
    for (const c of ["ig_denied", "ig_sem_conta", "ig_varias_contas", "ig_config", "ig_exchange", "<script>", null])
      expect(instagramHelp(c)).not.toMatch(/ig_|token|API|integra|<|Meta/);
  });
});

describe("texto do primeiro post", () => {
  it("sem bairro, a legenda básica fala da cidade e a hashtag vazia sai", () => {
    expect(fillPlace("Feito na hora aqui no .\n\nPeça", ["#curitiba", "#"], { neighborhood: "", city: "Curitiba, PR" })).toEqual({
      caption: "Feito na hora aqui em Curitiba.\n\nPeça",
      hashtags: ["#curitiba"],
    });
    expect(fillPlace("aqui no Mercês.", ["#merces"], { neighborhood: "Mercês", city: "Curitiba" }).caption).toBe("aqui no Mercês.");
  });
  it("'Quero mudar' só aplica peças que existem e mudaram", () => {
    const before = [{ id: "legenda", text: "Oi" }, { id: "gancho", text: "Bolo" }];
    expect(changedPieces(before, [{ id: "legenda", text: "Olá" }, { id: "gancho", text: " Bolo " }, { id: "outra", text: "x" }])).toEqual([{ id: "legenda", text: "Olá" }]);
    expect(changedPieces(before, [{ id: "legenda", text: "" }, null])).toEqual([]);
    expect(changedPieces(before, "nada")).toEqual([]);
  });
});
