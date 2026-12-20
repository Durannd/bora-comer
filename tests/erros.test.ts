import { ConvexError } from "convex/values";
import { afterEach, describe, expect, it, vi } from "vitest";
import { entenderErro, errorMessage, GENERIC_ERROR, precisaDeAjuda, SEM_INTERNET, semTenteDeNovo, UserError } from "../lib/errors";
import { estaForaDoAr, marcarForaDoAr } from "../lib/indisponivel";
import { photoProblem } from "../lib/first-post";

const doServidor = (texto: string) => entenderErro(new ConvexError(texto), "Não consegui fazer o post agora. Tente de novo.");

describe("o que a pessoa pode fazer com cada erro", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["Seu plano tem 12 posts por mês e todos já foram usados. Dia 1º tem mais.", "plano"],
    ["Já criei muitos posts para você neste mês. Dia 1º tem mais.", "plano"],
    ["Este negócio está sem plano ativo. Escolha um plano para continuar.", "plano"],
    ["Limite diário atingido: por hoje já fiz bastante. Amanhã eu continuo.", "limite"],
    ["Sua biblioteca está vazia. Suba fotos e vídeos reais em Posts.", "foto"],
    ["Arquivo grande demais para a Nina assistir (até 100 MB).", "foto"],
    ["A Nina está com fila cheia agora. Tente de novo em alguns minutos.", "ocupado"],
    ["Fazer imagem nova não está disponível no momento. Suas fotos continuam iguais e o resto funciona normalmente.", "indisponivel"],
    ["A Nina não conseguiu montar o roteiro agora. Tente de novo em instantes.", "falha"],
    ["Não consegui trocar o fundo agora (não cobrei nada). Tente de novo em instantes.", "falha"],
    ["Esse código já foi usado.", "pedido"],
  ])("%s", (texto, tipo) => expect(doServidor(texto).tipo).toBe(tipo));

  it("nome interno não chega na tela", () => {
    for (const t of [
      "A Nina não conseguiu montar o roteiro agora. Tente de novo em instantes.",
      "O roteiro não usou nenhuma mídia válida da biblioteca. Tente de novo.",
      "A IA não está disponível agora.",
      "A imagem com IA precisa do Gemini configurado.",
      "O limite de 5 imagens com IA hoje acabou.",
      "A IA mexeu no produto ou no enquadramento ao trocar o fundo, então descartei e não cobrei nada.",
      "Sua biblioteca está vazia. Suba fotos e vídeos reais em Posts.",
      "Não consegui gerar a arte agora (não cobrei nada). Tente de novo em instantes.",
    ])
      expect(doServidor(t).texto).not.toMatch(/roteiro|\bIA\b|Gemini|biblioteca|cobrei|Nina/);
  });

  it("separa internet de defeito nosso", () => {
    expect(entenderErro(new TypeError("Failed to fetch")).tipo).toBe("internet");
    expect(entenderErro(new TypeError("x is undefined"))).toEqual({ tipo: "falha", texto: GENERIC_ERROR });
    // O pedido pode ter chegado: não garante que falhou.
    expect(entenderErro(new Error("Connection lost while action was in flight")).texto).toMatch(/Pode ter dado certo/);
    vi.stubGlobal("navigator", { onLine: false });
    expect(entenderErro(new Error("[CONVEX M(x)] Server Error"))).toEqual({ tipo: "internet", texto: SEM_INTERNET });
    // O servidor respondeu: vale o que ele disse.
    expect(entenderErro(new ConvexError("Esse código já foi usado.")).tipo).toBe("pedido");
  });

  it("na segunda falha seguida para de mandar tentar de novo", () => {
    const p = doServidor("O roteiro não usou nenhuma mídia válida da biblioteca. Tente de novo.");
    expect([precisaDeAjuda(p, 1), precisaDeAjuda(p, 2)]).toEqual([false, true]);
    expect(semTenteDeNovo(p.texto)).toBe("Não consegui fazer o post agora.");
    expect(semTenteDeNovo("Confira a internet e siga.")).toBe("Confira a internet e siga.");
    expect(precisaDeAjuda(entenderErro(new UserError("Esse código não confere.")), 5)).toBe(false);
    expect(errorMessage(new Error("x"), "Outra")).toBe("Outra");
  });

  it("limite do mês não é tratado como muito trabalho na foto do primeiro post", () => {
    expect(photoProblem("Já criei muitos posts para você neste mês.")).toBe("plano");
    expect(photoProblem(errorMessage(new ConvexError("Limite diário atingido: por hoje já fiz bastante.")))).toBe("limite");
  });

  it("função fora do ar fica guardada por uma hora", () => {
    const guarda = new Map<string, string>();
    vi.stubGlobal("window", { sessionStorage: { getItem: (k: string) => guarda.get(k) ?? null, setItem: (k: string, v: string) => guarda.set(k, v) } });
    expect(estaForaDoAr("imagem", 1000)).toBe(false);
    marcarForaDoAr("imagem", 1000);
    expect([estaForaDoAr("imagem", 2000), estaForaDoAr("imagem", 1000 + 3_600_000)]).toEqual([true, false]);
  });
});
