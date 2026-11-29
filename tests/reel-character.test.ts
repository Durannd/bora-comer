// Reel com personagem: tempo das falas, teto de 35% na tela, gancho ≤ 3 s, lado do PiP e boca sem áudio.
import { describe, expect, it } from "vitest";
import { CHARACTER_HOOK_MAX_MS, CHARACTER_MAX_SCREEN_SHARE, type CharacterLine } from "../convex/lib/contracts/character";
import {
  activeWord,
  blinkAt,
  buildReelTimeline,
  buildTimeline,
  mouthFromWords,
  pipSide,
  REEL_FPS,
  speechMs,
  wordTimings,
} from "../convex/lib/reel";
import { balanceLines, contrast, fitLines, hexToRgb, keywordIndex, monogram, reelTheme } from "../convex/lib/reelStyle";
import { characterSlots, clampLine, contentKind, fallbackLines, sanitizeLines } from "../convex/lib/reelCharacter";
import { ctaLink, reelInputProps } from "../convex/lib/render";

const takes = (n: number, s = 3) => Array.from({ length: n }, () => ({ start: 0, end: s }));
const line = (slot: CharacterLine["slot"], text: string, extra: Partial<CharacterLine> = {}): CharacterLine => ({ slot, text, ...extra });

describe("tempo das falas", () => {
  it("sem voz: ~3 palavras por segundo; com áudio vale a duração real", () => {
    expect(speechMs({ text: "Olha isso" })).toBeGreaterThan(700);
    expect(speechMs({ text: "Olha isso" })).toBeLessThan(1400);
    expect(speechMs({ text: "qualquer coisa", audioMs: 2100 })).toBe(2100);
    expect(speechMs({ text: "   " })).toBe(0);
  });

  it("palavras dividem a fala inteira, em ordem, palavra longa fica mais tempo", () => {
    const t = wordTimings("Ó olha o smash crocantíssimo", 60);
    expect(t.map((w) => w.word)).toEqual(["Ó", "olha", "o", "smash", "crocantíssimo"]);
    expect(t[0].from).toBe(0);
    expect(t.at(-1)!.from + t.at(-1)!.frames).toBe(60);
    expect(t[4].frames).toBeGreaterThan(t[2].frames);
    expect(activeWord(t, -1)).toBe(-1);
    expect(activeWord(t, 59)).toBe(4);
  });
});

describe("boca sem áudio", () => {
  it("abre durante as palavras e fecha nas pausas e depois da fala", () => {
    const t = wordTimings("bora comer", 40);
    const values = Array.from({ length: 50 }, (_, f) => mouthFromWords(t, f));
    expect(Math.max(...values)).toBeGreaterThan(0.8);
    expect(values.every((v) => v >= 0 && v <= 1)).toBe(true);
    // Fim de cada palavra (últimos 15%) e depois da última: fechada.
    expect(mouthFromWords(t, t[0].from + t[0].frames - 1)).toBe(0);
    expect(mouthFromWords(t, 45)).toBe(0);
    expect(mouthFromWords(t, -3)).toBe(0);
  });

  it("piscada é curta e espaçada (≥ 3 s entre piscadas)", () => {
    const closed = Array.from({ length: 30 * 12 }, (_, f) => blinkAt(f)).map((v) => v >= 1);
    const starts = closed.flatMap((c, i) => (c && !closed[i - 1] ? [i] : []));
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(3 * REEL_FPS - 2);
  });
});

describe("lado do PiP", () => {
  it("vai para o lado oposto ao produto; sem dica, alterna começando pela direita", () => {
    expect(pipSide(0, "hambúrguer à direita do prato")).toBe("esquerda");
    expect(pipSide(1, "batata no lado esquerdo")).toBe("direita");
    expect(pipSide(0)).toBe("direita");
    expect(pipSide(1)).toBe("esquerda");
    expect(pipSide(2, "da esquerda para a direita")).toBe("direita");
  });
});

describe("linha do tempo com personagem", () => {
  it("sem personagem: cortes + cartão final de 2 s", () => {
    const tl = buildReelTimeline({ takes: takes(3), cta: "Peça já" });
    expect(tl.items).toEqual(buildTimeline(takes(3)).items);
    expect(tl.cta).toEqual({ from: 270, frames: 60 });
    expect(tl.total).toBe(330);
    expect(tl.characterFrames).toBe(0);
    expect(buildReelTimeline({ takes: takes(3), cta: "" }).total).toBe(270);
  });

  it("gancho abre em ≤ 3 s e o 1º corte dura a fala + a foto aparecer", () => {
    const long = line("gancho", "um dois três quatro cinco seis sete oito nove dez onze doze treze");
    const tl = buildReelTimeline({ takes: takes(8), cta: "Peça", lines: [long] });
    expect(tl.hook!.from).toBe(0);
    expect(tl.hook!.frames).toBeLessThanOrEqual((CHARACTER_HOOK_MAX_MS / 1000) * REEL_FPS);
    expect(tl.items[0].frames).toBeGreaterThanOrEqual(tl.hook!.frames + REEL_FPS);
  });

  it("gancho com áudio acima de 3 s sai inteiro (não corta a fala no meio)", () => {
    const tl = buildReelTimeline({ takes: takes(8), lines: [line("gancho", "fala longa demais", { audioStorageId: "s", audioMs: 3600 })] });
    expect(tl.hook).toBeNull();
  });

  it("nunca passa de 35% do vídeo: corta PiP, depois a fala do CTA", () => {
    const lines = [
      line("gancho", "Olha o smash saindo agora"),
      line("pip", "Crocante de verdade", { takeIndex: 1 }),
      line("pip", "E a batata então", { takeIndex: 2 }),
      line("cta", "Chama no Zap que eu separo"),
    ];
    for (const n of [3, 4, 6, 10, 16]) {
      const tl = buildReelTimeline({ takes: takes(n), cta: "Peça já", lines });
      expect(tl.characterFrames).toBeLessThanOrEqual(CHARACTER_MAX_SCREEN_SHARE * tl.total);
    }
    // Vídeo curto: o PiP sai antes do CTA, e o gancho fica.
    const short = buildReelTimeline({ takes: takes(4), cta: "Peça já", lines });
    expect(short.hook).not.toBeNull();
    expect(short.pips.length).toBeLessThan(2);
    // Vídeo longo: cabe tudo.
    const full = buildReelTimeline({ takes: takes(16), cta: "Peça já", lines });
    expect(full.pips).toHaveLength(2);
    expect(full.ctaLine).not.toBeNull();
  });

  it("PiP: 1 por corte, nunca no 1º corte, no máximo 2, com o lado pela dica da mídia", () => {
    const tl = buildReelTimeline({
      takes: [...takes(2), { start: 0, end: 3, hint: "prato à esquerda" }, ...takes(10)],
      lines: [line("pip", "um", { takeIndex: 0 }), line("pip", "dois", { takeIndex: 2 }), line("pip", "três", { takeIndex: 2 })],
    });
    expect(tl.pips.map((p) => p.takeIndex)).toEqual([1, 2]);
    expect(tl.pips[1].side).toBe("direita");
    for (const p of tl.pips) {
      expect(p.from).toBeGreaterThanOrEqual(tl.items[p.takeIndex].from);
      expect(p.from + p.frames).toBeLessThanOrEqual(tl.items[p.takeIndex].from + tl.items[p.takeIndex].frames);
    }
  });

  it("fala do CTA estica o cartão final, sem chamada não há fala de CTA", () => {
    const lines = [line("cta", "Chama no Zap que eu separo o seu agora")];
    const tl = buildReelTimeline({ takes: takes(20), cta: "Peça", lines });
    expect(tl.ctaLine).not.toBeNull();
    expect(tl.cta.frames).toBeGreaterThan(60);
    expect(tl.ctaLine!.from + tl.ctaLine!.frames).toBeLessThanOrEqual(tl.cta.from + tl.cta.frames);
    expect(buildReelTimeline({ takes: takes(20), cta: "", lines }).ctaLine).toBeNull();
  });
});

describe("estilo do Reel", () => {
  it("texto sobre a cor da marca sempre legível; cor inválida cai na padrão", () => {
    for (const brand of ["#c2410c", "#ffe08a", "#1d4ed8", "#f5f5f5", "#0f172a"]) {
      const t = reelTheme(brand);
      expect(contrast(hexToRgb(t.accent)!, hexToRgb(t.onAccent)!)).toBeGreaterThanOrEqual(3);
    }
    expect(reelTheme("azul").accent).toBe("#c2410c");
  });

  it("quebra balanceada sem palavra órfã e respeitando a largura", () => {
    expect(balanceLines("O smash mais crocante do bairro".split(" "), 2).map((l) => l.join(" "))).toEqual([
      "O smash mais",
      "crocante do bairro",
    ]);
    const lines = fitLines("Batata rústica de acompanhamento da casa", 18);
    expect(lines.every((l) => l.join(" ").length <= 18 || l.length === 1)).toBe(true);
    expect(lines.at(-1)!.length).toBeGreaterThan(1);
  });

  it("palavra-chave: a mais forte, nunca conectivo; número/preço ganha", () => {
    const words = "O smash mais crocante do bairro".split(" ");
    expect(words[keywordIndex("O smash mais crocante do bairro")]).toBe("crocante");
    expect("Combo por R$ 29".split(" ")[keywordIndex("Combo por R$ 29")]).toBe("29");
    expect(keywordIndex("e o da")).toBe(-1);
    expect(monogram("Bora Comer")).toBe("BC");
    expect(monogram("Padaria do Zé")).toBe("PZ");
  });
});

describe("Nina: quando o personagem aparece e o que ele fala", () => {
  const all = { gancho: true, pip: true, cta: true, ninaDecide: true };

  it("Nina decide: fora da vitrine pura; dentro de bastidores/educativo/tendência; só em Reel", () => {
    expect(characterSlots(all, "reel", "vitrine").slots).toEqual([]);
    expect(characterSlots(all, "reel", "bastidores").slots).toEqual(["gancho", "pip", "cta"]);
    expect(characterSlots({ ...all, ninaDecide: false }, "reel", "vitrine").slots).toEqual(["gancho", "pip", "cta"]);
    expect(characterSlots({ ...all, pip: false }, "reel", "tendencia").slots).toEqual(["gancho", "cta"]);
    expect(characterSlots(all, "carrossel", "bastidores").slots).toEqual([]);
    expect(characterSlots(all, "reel", "vitrine").reason).toMatch(/vitrine/i);
  });

  it("tipo de conteúdo pelo pedido, pelo texto e pelas mídias", () => {
    expect(contentKind({ sourceKind: "vera", text: "", mediaText: "" })).toBe("educativo");
    expect(contentKind({ text: "O smash mais crocante", mediaText: "cozinha bastidor, chapa quente" })).toBe("bastidores");
    expect(contentKind({ trend: true, text: "Trend do momento", mediaText: "burger no prato" })).toBe("tendencia");
    expect(contentKind({ text: "Combo da semana", mediaText: "burger no prato" })).toBe("vitrine");
  });

  it("falas da IA: limite de palavras, slots permitidos, PiP em corte válido, trava troca pela reserva", () => {
    const fallback = fallbackLines({ hook: "Olha o smash saindo 🔥", cta: "Peça no WhatsApp", overlays: ["a", "Crosta crocante", "b c"], bordoes: ["bora!"], allowed: ["gancho", "pip", "cta"] });
    expect(fallback.map((l) => l.slot)).toEqual(["gancho", "pip", "cta"]);
    expect(fallback[0].text).toBe("Olha o smash saindo");
    expect(fallback[2].text).toBe("Peça no WhatsApp, bora!");
    const lines = sanitizeLines(
      [
        { slot: "gancho", text: "um dois três quatro cinco seis sete oito nove dez onze doze treze catorze", expression: "surpreso" },
        { slot: "pip", text: "No primeiro corte não pode", takeIndex: 0 },
        { slot: "pip", text: "Olha essa crosta aqui", takeIndex: 1, expression: "bravo" },
        { slot: "pip", text: "Repetiu o mesmo corte", takeIndex: 1 },
        { slot: "cta", text: "Venha conferir com desconto" },
      ],
      ["gancho", "pip", "cta"],
      3,
      fallback,
      (t) => /venha conferir|desconto/i.test(t),
    );
    expect(lines[0]).toEqual({ slot: "gancho", text: "um dois três quatro cinco seis sete oito nove dez onze doze", expression: "surpreso" });
    expect(lines.filter((l) => l.slot === "pip")).toEqual([{ slot: "pip", text: "Olha essa crosta aqui", takeIndex: 1 }]);
    expect(lines.find((l) => l.slot === "cta")!.text).toBe("Peça no WhatsApp, bora!");
    expect(sanitizeLines([{ slot: "pip", text: "fala boa aqui", takeIndex: 1 }], ["gancho"], 3, [], () => false)).toEqual([]);
    expect(clampLine("a b c d e f g h i j k l", "cta").split(" ")).toHaveLength(10);
  });
});

describe("props do Reel com marca e personagem", () => {
  const post = { hook: "G", cta: { text: "Peça" }, takes: [{ url: "https://cdn/a.jpg", kind: "image" as const, start: 0, end: 2, overlay: "", hint: "prato à direita" }] };

  it("leva a dica da mídia, a marca e o personagem só quando existem", () => {
    const props = reelInputProps(post, "@bora", {
      brandName: "Bora",
      brandColor: undefined,
      character: { name: "Zé", lines: [{ slot: "gancho", text: "Oi", audioUrl: "https://cdn/a.wav", audioMs: 900 }] },
    });
    expect(props.takes[0].hint).toBe("prato à direita");
    expect(props.brandName).toBe("Bora");
    expect(props).not.toHaveProperty("brandColor");
    expect(props.character?.lines[0].audioUrl).toBe("https://cdn/a.wav");
    expect(reelInputProps(post, null, { character: { name: "Zé", lines: [] } })).not.toHaveProperty("character");
  });

  it("QR do CTA: wa.me com DDI; número de exemplo não vira QR", () => {
    expect(ctaLink("whatsapp", { whatsapp: "(41) 98888-7777" })).toBe("https://wa.me/5541988887777");
    expect(ctaLink("WhatsApp", { whatsapp: "+55 41 99999-0000" })).toBeUndefined();
    expect(ctaLink("ifood", { ifood: "https://www.ifood.com.br/loja" })).toBe("https://www.ifood.com.br/loja");
    expect(ctaLink("visita", { whatsapp: "(41) 98888-7777" })).toBeUndefined();
  });
});
