// F13: Reel com o personagem do Estúdio. Nome do negócio, nome do personagem e verbos de apresentação não
// são assunto; o personagem nunca é foto da biblioteca; com ele, o formato é Reel sem perguntar de novo.
import { describe, expect, it } from "vitest";
import { characterFormat, skipsFormatQuestion } from "../convex/lib/formatAdvice";
import { copilotErrorText, GeminiError } from "../convex/lib/gemini";
import { characterSlots, pickCharacter } from "../convex/lib/reelCharacter";
import { hasTheme, mentionsTheme, themeWords } from "../convex/lib/theme";

const NOT_THEME = ["Bora Comer", "Personagem 4", "Seu Bora"];

describe("tema: nome do negócio, personagens e verbos de apresentação não são assunto", () => {
  it("o pedido real (Reel com o personagem 4 apresentando o Bora Comer) fica sem assunto", () => {
    const asked = "Reel com o personagem 4 apresentando o Bora Comer";
    expect(themeWords(asked, NOT_THEME)).toEqual([]);
    expect(hasTheme(asked, NOT_THEME)).toBe(false);
    expect(hasTheme("faz um reel com o personagem 4 apresentando a casa", NOT_THEME)).toBe(false);
    expect(hasTheme("vídeo do Seu Bora falando da casa", NOT_THEME)).toBe(false);
  });

  it("sobra só o assunto de verdade", () => {
    expect(themeWords("reel com o personagem falando do smash", NOT_THEME)).toEqual(["smash"]);
    expect(themeWords("Seu Bora mostrando o pão de queijo do Bora Comer", NOT_THEME)).toEqual(["pao", "queijo"]);
    expect(hasTheme("quero um post do pão de queijo", NOT_THEME)).toBe(true);
    // A mídia é conferida só pelo assunto: a foto do smash serve, sem precisar de "bora comer".
    expect(mentionsTheme("smash duplo na chapa", "personagem 4 apresentando o smash do Bora Comer", NOT_THEME)).toBe(true);
  });

  it("sem a lista, o nome do negócio continuava virando assunto (o defeito)", () => {
    expect(themeWords("Reel com o personagem 4 apresentando o Bora Comer")).toEqual(["bora", "comer"]);
  });
});

describe("formato com personagem", () => {
  it("sem formato, Reel ou story → Reel, sem pergunta", () => {
    for (const f of [undefined, "reel", "story"]) expect(characterFormat(f)).toEqual({ format: "reel" });
    expect(skipsFormatQuestion({ com_personagem: true })).toBe(true);
    expect(skipsFormatQuestion({ formato: "reel" })).toBe(false);
  });

  it("carrossel ou post: mantém e avisa que o personagem só aparece no Reel", () => {
    expect(characterFormat("carrossel").aviso).toMatch(/só aparece no Reel.*carrossel/);
    expect(characterFormat("post").aviso).toMatch(/post de foto/);
    expect(characterFormat("carrossel").format).toBeUndefined();
  });
});

describe("roteiro do personagem pedido pelo dono", () => {
  const all = { gancho: true, pip: true, cta: true, ninaDecide: true };
  it("vitrine pura: a Nina tiraria, mas o pedido do dono põe", () => {
    expect(characterSlots(all, "reel", "vitrine").slots).toEqual([]);
    expect(characterSlots(all, "reel", "vitrine", true).slots).toEqual(["gancho", "pip", "cta"]);
  });
  it("aparições desligadas: com o pedido, abre e fecha o vídeo; carrossel segue sem ele", () => {
    const off = { gancho: false, pip: false, cta: false, ninaDecide: true };
    expect(characterSlots(off, "reel", "bastidores", true).slots).toEqual(["gancho", "cta"]);
    expect(characterSlots(all, "carrossel", "bastidores", true).slots).toEqual([]);
  });
});

describe("personagem citado pelo nome", () => {
  const chars = [
    { name: "Seu Bora", active: true },
    { name: "Personagem 4", active: false },
  ];
  it("cita pelo nome ou pelo número", () => {
    expect(pickCharacter(chars, "Personagem 4").pick?.name).toBe("Personagem 4");
    expect(pickCharacter(chars, "faz com o 4 apresentando").pick?.name).toBe("Personagem 4");
    expect(pickCharacter(chars, "o seu bora falando do smash").pick?.name).toBe("Seu Bora");
  });
  it("sem citação, o ativo; citado e inexistente, o ativo com aviso", () => {
    expect(pickCharacter(chars, "smash")).toMatchObject({ pick: { name: "Seu Bora" }, named: false });
    expect(pickCharacter(chars, "personagem 9")).toMatchObject({ pick: { name: "Seu Bora" }, missing: "9" });
    expect(pickCharacter([], "personagem 4").pick).toBeUndefined();
  });
});

describe("erro do copiloto com a IA fora do ar", () => {
  it("sem créditos (402), chave recusada ou 5xx: texto honesto; cota e o resto como antes", () => {
    expect(copilotErrorText(new GeminiError("Gemini HTTP 402: Your prepayment credits are depleted", false))).toMatch(/serviço de IA está indisponível/);
    expect(copilotErrorText(new GeminiError("Gemini HTTP 503: overloaded", true))).toMatch(/indisponível/);
    expect(copilotErrorText(new GeminiError("Cota do Gemini atingida (HTTP 429).", true))).toMatch(/Tente de novo em alguns minutos/);
    expect(copilotErrorText(new Error("x"))).toMatch(/Tive um problema/);
  });
});
