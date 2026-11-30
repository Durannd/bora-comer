// I2: política "produto sempre real" da imagem com IA, nota técnica e escolha da Nina.
import { describe, expect, it } from "vitest";
import { brandKitOf } from "../convex/lib/contracts/brand";
import {
  artDescription,
  artPrompt,
  artRequestPolicy,
  cleanQualityIssues,
  enhancePolicy,
  enhancePrompt,
  imageSize,
  isPoorPhoto,
  nearestAspect,
  photoChoiceNote,
  preferEnhanced,
  productTermsOf,
} from "../convex/lib/imageAi";

const terms = productTermsOf(["Smash Duplo", "Batata rústica", "Milkshake de Ovomaltine"]);

describe("política: produto nunca inventado", () => {
  it('"gera uma foto do burger" sem foto real vira as três alternativas', () => {
    const v = artRequestPolicy("gera uma foto do burger", terms, () => false);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.reason).toBe("produto_inventado");
    expect(v.message).toMatch(/Não crio burger do zero/);
    expect(v.message).toMatch(/1\. melhorar uma foto real de burger assim que você mandar/);
    expect(v.message).toMatch(/2\. você me manda uma foto/);
    expect(v.message).toMatch(/3\. faço uma arte de fundo .* sem burger/);
    expect(v.message).not.toMatch(/[—–]/);
  });

  it("produto do cardápio com foto real na biblioteca oferece melhorar a que já existe", () => {
    const v = artRequestPolicy("cria uma imagem do smash duplo", terms, (p) => p === "smash duplo");
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.message).toMatch(/que já está na biblioteca/);
  });

  it("açaí e café (acento no fim) também são produto", () => {
    expect(artRequestPolicy("faz uma imagem de açaí", [], () => false).ok).toBe(false);
    expect(artRequestPolicy("gera foto de um café", [], () => false).ok).toBe(false);
  });

  it("arte de contexto passa, mesmo citando o produto", () => {
    expect(artRequestPolicy("faz uma arte de fundo pro post do burger", terms, () => false).ok).toBe(true);
    expect(artRequestPolicy("um fundo com chuva fina no bairro", terms, () => false).ok).toBe(true);
    expect(artRequestPolicy("cartão para anunciar o horário novo", terms, () => false).ok).toBe(true);
    expect(artRequestPolicy("", terms, () => false).ok).toBe(true);
  });

  it("melhorar só parte de foto real", () => {
    expect(enhancePolicy({ kind: "image" }).ok).toBe(true);
    expect(enhancePolicy({ kind: "video" }).ok).toBe(false);
    expect(enhancePolicy({ kind: "image", derivation: "arte_ia" }).ok).toBe(false);
    expect(enhancePolicy(null).ok).toBe(false);
  });
});

describe("prompts com dados reais", () => {
  const kit = brandKitOf({
    brandKit: {
      colors: { primary: "#B91C1C", secondary: "#FACC15" },
      photoStyle: "luz quente de fim de tarde, madeira escura",
      motifs: ["azulejo português"],
      updatedAt: 1,
    },
  });

  it("arte leva cores, estilo, bairro, tema e clima, e proíbe o produto", () => {
    const p = artPrompt({
      businessName: "Bora Comer",
      niche: "hamburgueria",
      city: "São Paulo",
      neighborhood: "Pinheiros",
      brandKit: kit,
      theme: "Smash duplo na sexta à noite",
      weather: "chuva",
      productTerms: terms,
    });
    expect(p).toContain("#B91C1C");
    expect(p).toContain("#FACC15");
    expect(p).toContain("luz quente de fim de tarde");
    expect(p).toContain("azulejo português");
    expect(p).toContain("Pinheiros, São Paulo");
    expect(p).toContain("chuva");
    expect(p).toMatch(/do not depict any food, dish, drink, product/);
    // O nome do produto sai do tema (a arte é contexto).
    expect(p).not.toMatch(/smash duplo/i);
    expect(p).toMatch(/sexta a noite/);
  });

  it("melhoria manda manter o produto idêntico e corrigir o que a Nina viu", () => {
    const p = enhancePrompt({ description: "smash na bandeja", dishes: ["Smash Duplo"], issues: ["escura", "torta"], niche: "hamburgueria" });
    expect(p).toMatch(/Keep Smash Duplo EXACTLY/);
    expect(p).toMatch(/Do not add, remove, replace/);
    expect(p).toMatch(/escura e torta/);
  });

  it("descrição da arte não cita produto (a trava de prato lê a descrição)", () => {
    expect(artDescription("Smash duplo no feriado", "Pinheiros", terms)).not.toMatch(/smash/i);
  });
});

describe("nota técnica e escolha da Nina", () => {
  it("só aceita os problemas conhecidos", () => {
    expect(cleanQualityIssues(["Escura", "baixa resolução", "feia", "escura"])).toEqual(["escura", "baixa_resolucao"]);
  });

  it("foto ruim: nota baixa, borrada ou dois problemas; vídeo e derivada nunca", () => {
    expect(isPoorPhoto({ kind: "image", quality: 3 })).toBe(true);
    expect(isPoorPhoto({ kind: "image", quality: 8, qualityIssues: ["borrada"] })).toBe(true);
    expect(isPoorPhoto({ kind: "image", quality: 7, qualityIssues: ["escura"] })).toBe(false);
    expect(isPoorPhoto({ kind: "video", quality: 2 })).toBe(false);
    expect(isPoorPhoto({ kind: "image", quality: 2, derivation: "melhorada_ia" })).toBe(false);
  });

  it("versão melhorada substitui a original; arte só escolhida a dedo", () => {
    const rows = [
      { _id: "a", kind: "image" },
      { _id: "b", kind: "image", derivation: "melhorada_ia", sourceMediaId: "a" },
      { _id: "c", kind: "image", derivation: "arte_ia" },
      { _id: "d", kind: "video" },
    ];
    expect(preferEnhanced(rows).map((r) => r._id)).toEqual(["b", "d"]);
    expect(preferEnhanced(rows, ["c"]).map((r) => r._id)).toEqual(["b", "c", "d"]);
    // Original escolhida a dedo continua (ex.: "mesmas fotos" ao mudar o formato).
    expect(preferEnhanced(rows, ["a"]).map((r) => r._id)).toEqual(["a", "b", "d"]);
  });

  it('o "por quê" diz o que foi feito (nunca promete): ajustada, ou o caminho na mão', () => {
    const takes = [{ kind: "image", quality: 8 }, { kind: "image", quality: 3, qualityIssues: ["escura", "borrada"] }];
    const done = photoChoiceNote(takes, true);
    expect(done.poorIndex).toBe(1);
    expect(done.note).toMatch(/cena 2 estava escura e borrada: ajustei a luz e a cor \(mesma foto, sem IA\)/);
    // Borrada a luz não resolve: diz que continua.
    expect(done.note).toMatch(/Continua borrada/);
    expect(done.note).not.toMatch(/pedi|quando ficar pronta/);
    const failed = photoChoiceNote(takes, false);
    expect(failed.note).toMatch(/cena 2 está escura e borrada: em Posts, toque em Melhorar foto/);
  });
});

describe("proporção da foto", () => {
  it("lê PNG e JPEG e acha a proporção mais perto", () => {
    const png = new Uint8Array(32);
    png.set([0x89, 0x50, 0x4e, 0x47], 0);
    png.set([0, 0, 0x04, 0x38, 0, 0, 0x05, 0x46], 16); // 1080 x 1350
    expect(imageSize(png)).toEqual({ w: 1080, h: 1350 });
    expect(nearestAspect(imageSize(png))).toBe("4:5");
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x07, 0x80, 0x04, 0x38, 0, 0, 0]);
    expect(imageSize(jpg)).toEqual({ w: 1080, h: 1920 });
    expect(nearestAspect(imageSize(jpg))).toBe("9:16");
    expect(nearestAspect(null)).toBe("4:5");
  });
});
