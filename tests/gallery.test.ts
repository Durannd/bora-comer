// Galeria (convex/lib/gallery): regras puras do pipeline de ingestão.
import { describe, expect, it } from "vitest";
import {
  analysisDelayMs,
  cleanTags,
  fileProblem,
  friendlyAnalysisError,
  HEIC_MESSAGE,
  linkToMenu,
  MAX_MEDIA_BYTES,
  mediaMime,
  mediaState,
  missingShots,
  retryDelayMs,
  savedInGalleryText,
  shotsOf,
  STUCK_AFTER_MS,
  usableMedia,
  vocabularyHint,
} from "../convex/lib/gallery";

describe("tipo e tamanho", () => {
  it("usa a extensão quando o navegador não informa o tipo (HEIC no Chrome)", () => {
    expect(mediaMime("IMG_0001.HEIC", "")).toBe("image/heic");
    expect(mediaMime("video.mov", "application/octet-stream")).toBe("video/quicktime");
    expect(mediaMime("a.jpg", "image/jpeg; charset=x")).toBe("image/jpeg");
    expect(mediaMime("sem-extensao", "")).toBe("");
  });

  it("um limite só (14 MB) para tela, chat e análise; HEIC e não mídia recusados com motivo", () => {
    expect(fileProblem("image/jpeg", MAX_MEDIA_BYTES)).toBeNull();
    expect(fileProblem("image/jpeg", MAX_MEDIA_BYTES + 1)).toMatch(/Foto acima de 14 MB/);
    expect(fileProblem("video/mp4", 18 * 1024 * 1024)).toMatch(/Vídeo acima de 14 MB.*1 minuto/);
    expect(fileProblem("image/heic", 1000)).toBe(HEIC_MESSAGE);
    expect(fileProblem("application/pdf", 1000)).toBe("Envie apenas fotos ou vídeos.");
  });
});

describe("fila, retentativa e estado", () => {
  it("escalona a análise conforme a fila, com teto", () => {
    expect(analysisDelayMs(0)).toBe(0);
    expect(analysisDelayMs(3)).toBe(12_000);
    expect(analysisDelayMs(500)).toBe(analysisDelayMs(20));
  });

  it("retentativa com espera crescente e limite", () => {
    expect(retryDelayMs(2)).toBe(60_000);
    expect(retryDelayMs(3)).toBe(300_000);
    expect(retryDelayMs(4)).toBeNull();
    expect(retryDelayMs(1)).toBeNull();
  });

  it("estado por arquivo: fila, analisando, travado vira falhou, não usar", () => {
    const now = 1_000_000_000;
    expect(mediaState({ status: "pendente" }, now)).toBe("na_fila");
    expect(mediaState({ status: "analisando", analysisStartedAt: now - 1000 }, now)).toBe("analisando");
    expect(mediaState({ status: "analisando", analysisStartedAt: now - STUCK_AFTER_MS - 1 }, now)).toBe("falhou");
    expect(mediaState({ status: "erro" }, now)).toBe("falhou");
    expect(mediaState({ status: "pronto", excluded: true }, now)).toBe("nao_usar");
    expect(usableMedia({ status: "pronto", excluded: true })).toBe(false);
    expect(usableMedia({ status: "pronto" })).toBe(true);
  });

  it("erro técnico vira motivo que o dono entende (nunca HTTP cru)", () => {
    expect(friendlyAnalysisError("Cota do Gemini atingida (HTTP 429).")).toMatch(/fila cheia/);
    expect(friendlyAnalysisError("Arquivo acima de 14 MB.")).toMatch(/grande demais/);
    expect(friendlyAnalysisError("O Gemini demorou demais para responder.")).toMatch(/demorou demais/);
    expect(friendlyAnalysisError('{"error":{"code":500}}')).toBe("A Nina não conseguiu assistir este arquivo. Tente de novo.");
  });
});

describe("o que falta na galeria", () => {
  const ready = (tags: string[], extra: Record<string, unknown> = {}) => ({ status: "pronto" as const, tags, ...extra });

  it("comida: deduz as cenas das tags e lista o que falta", () => {
    const media = [ready(["smash", "queijo derretendo"]), ready(["chapa", "mãos"]), ready(["fachada", "luz natural"])];
    expect(missingShots(media, "hamburgueria")).toEqual(["bebida", "equipe", "salão"]);
  });

  it("usa as cenas marcadas pela Nina; ignora mídia na fila e marcada não usar", () => {
    const media = [
      ready([], { shots: ["equipe", "salao"] }),
      { status: "pendente" as const, shots: ["bebida"] },
      ready([], { shots: ["fachada"], excluded: true }),
    ];
    expect(missingShots(media, "hamburgueria")).toEqual(["pratos", "bebida", "bastidores", "fachada"]);
  });

  it("outro nicho usa a lista geral (sem prato nem salão)", () => {
    expect(missingShots([], "barbearia")).toEqual(["produtos", "serviço em ação", "equipe", "ambiente", "bastidores", "fachada"]);
    expect(shotsOf({ status: "pronto", tags: ["corte", "antes"] }, "barbearia")).toEqual(["servico"]);
  });

  it("prato listado conta como foto de prato", () => {
    expect(shotsOf({ status: "pronto", dishes: ["Smash Duplo"] }, "hamburgueria")).toEqual(["prato"]);
  });
});

describe("cardápio e correção do dono", () => {
  const menu = ["Smash Duplo da Casa", "Batata Rústica", "Milkshake de Ovomaltine"];

  it("liga o que a Nina viu ao nome do cardápio", () => {
    expect(linkToMenu(["smash duplo", "batata rustica", "refrigerante"], menu)).toEqual([
      "Smash Duplo da Casa",
      "Batata Rústica",
      "refrigerante",
    ]);
    expect(linkToMenu(["milkshake ovomaltine", "Milkshake de Ovomaltine"], menu)).toEqual(["Milkshake de Ovomaltine"]);
  });

  it("tags corrigidas ficam curtas, minúsculas e sem repetir", () => {
    expect(cleanTags(["  Chapa ", "chapa", "Queijo  Puxando", ""])).toEqual(["chapa", "queijo puxando"]);
  });

  it("vocabulário do dono entra no prompt da próxima análise", () => {
    expect(vocabularyHint(["Smash Duplo"], [["Batata da Vó"]])).toContain("Smash Duplo; Batata da Vó");
    expect(vocabularyHint([], [])).toBe("");
  });

  it("confirmação curta no chat diz o que a Nina viu", () => {
    expect(savedInGalleryText({ kind: "image", dishes: ["Smash Duplo", "Batata Rústica"] })).toMatch(
      /^Guardei na sua galeria: parece ser Smash Duplo e Batata Rústica\./,
    );
    expect(savedInGalleryText({ kind: "video", description: "Tags geradas pelo nome do arquivo (sem Gemini).", tags: ["chapa"] })).toMatch(
      /parece ser chapa\./,
    );
    expect(savedInGalleryText({ kind: "video" })).toBe("Guardei o vídeo na sua galeria.");
  });
});
