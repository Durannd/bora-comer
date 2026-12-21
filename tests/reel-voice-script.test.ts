// (V2) Locução contínua do Reel: orçamento de palavras, roteiro sem fato novo, divisão por silêncio e
// encaixe na linha do tempo.
import { describe, expect, it } from "vitest";
import { buildReelTimeline, voiceWindows, type TimelineTake } from "../convex/lib/reel";
import { findSilences, pcmToWav, sentenceBoundaries, splitSpeech } from "../convex/lib/wav";
import {
  applyGrounding,
  CONTINUOUS_STYLE,
  fallbackSentence,
  joinForSpeech,
  newFactsIn,
  PAUSE_TAG,
  parseTimings,
  postTextOf,
  sanitizeVoiceScript,
  scriptToVoice,
  sentenceWeights,
  tidySentence,
  voiceSlots,
  vozForaDoRoteiro,
  wordBudget,
  type VoiceDraft,
  type VoiceScriptInput,
} from "../convex/lib/voiceScript";

const input = (over: Partial<VoiceScriptInput> = {}): VoiceScriptInput => ({
  hook: "O segredo do nosso burger, piá!",
  overlays: ["Carne moída na hora", "Pão brioche seladinho", "O campeão da casa"],
  takeSeconds: [3, 3, 2],
  cta: "Pedir pelo WhatsApp",
  caption: "Bastidor da chapa: carne moída na hora e pão brioche selado. R$ 29 o campeão.",
  media: ["Chapa com carne", "Pão na chapa", "Burger montado"],
  slots: ["gancho", "pip", "cta"],
  ...over,
});

describe("orçamento de palavras", () => {
  it("~2,6 palavras/s com folga, entre 3 e 14", () => {
    expect(wordBudget(3)).toBe(7);
    expect(wordBudget(2)).toBe(4);
    expect(wordBudget(0.5)).toBe(3);
    expect(wordBudget(30)).toBe(14);
  });

  it("frase acima do orçamento (+2 de folga) corta na vírgula ou cai fora; nunca pela metade", () => {
    expect(tidySentence("a carne é moída aqui na hora todo dia", 7)).toBe("a carne é moída aqui na hora todo dia");
    expect(tidySentence("e olha só, a carne é moída aqui na hora todo santo dia", 7)).toBe("e olha só.");
    expect(tidySentence("bora comer que aqui é tudo feito na hora meu povo", 7)).toBe("");
    expect(fallbackSentence({ role: "gancho", source: "O Mundial nem chegou mas o treino pesado pra reunir a galera já começou aqui no Mercês", maxWords: 7, speaker: "narrador" })).toBe(
      "O Mundial nem chegou mas o treino pesado pra reunir a galera já começou.",
    );
  });

  it("travessão e marca de pausa saem", () => {
    expect(tidySentence("carne na hora — e pão [short pause] brioche", 10)).toBe("carne na hora, e pão brioche");
  });
});

describe("slots do roteiro", () => {
  it("gancho, frase por corte (PiP antes, do 2º corte em diante, até 2) e chamada", () => {
    const s = voiceSlots(input());
    expect(s.map((x) => [x.role, x.takeIndex, x.speaker])).toEqual([
      ["gancho", undefined, "personagem"],
      ["corte", 0, "narrador"],
      ["pip", 1, "personagem"],
      ["corte", 1, "narrador"],
      ["pip", 2, "personagem"],
      ["corte", 2, "narrador"],
      ["cta", undefined, "personagem"],
    ]);
    expect(s.find((x) => x.role === "corte" && x.takeIndex === 2)!.maxWords).toBe(wordBudget(2));
  });

  it("sem aparições: tudo na voz do narrador; corte vazio e corte igual ao gancho ficam sem frase", () => {
    const s = voiceSlots(input({ slots: [], overlays: ["o segredo do nosso burger, piá", "", "O campeão da casa"] }));
    expect(s.map((x) => [x.role, x.takeIndex, x.speaker])).toEqual([
      ["gancho", undefined, "narrador"],
      ["corte", 2, "narrador"],
      ["cta", undefined, "narrador"],
    ]);
  });
});

const goodDraft: VoiceDraft = {
  gancho: { texto: "Vou te contar o segredo, piá.", expressao: "surpreso" },
  frases: [
    { takeIndex: 0, papel: "corte", texto: "A carne é moída aqui na hora." },
    { takeIndex: 1, papel: "pip", texto: "Olha esse pão, meu povo!", expressao: "feliz" },
    { takeIndex: 1, papel: "corte", texto: "e o brioche sai seladinho." },
    { takeIndex: 2, papel: "pip", texto: "Esse é o campeão da casa." },
    { takeIndex: 2, papel: "corte", texto: "então, o campeão." },
  ],
  cta: { texto: "Bora? Pede pelo WhatsApp!", expressao: "piscadinha" },
};

describe("roteiro sem fato novo (trava)", () => {
  it("frase da IA passa quando só usa o que o post diz", () => {
    const slots = voiceSlots(input());
    const out = sanitizeVoiceScript(goodDraft, slots, postTextOf(input()));
    expect(out.by).toBe("gemini");
    expect(out.lines.map((l) => l.text)).toEqual([
      "Vou te contar o segredo, piá.",
      "A carne é moída aqui na hora.",
      "Olha esse pão, meu povo!",
      "e o brioche sai seladinho.",
      "Esse é o campeão da casa.",
      "então, o campeão.",
      "Bora? Pede pelo WhatsApp!",
    ]);
    expect(out.lines[0]).toMatchObject({ expression: "surpreso", source: "O segredo do nosso burger, piá!" });
    expect(out.lines[1].expression).toBeUndefined();
  });

  it("número, preço ou promessa fora do post: a frase volta para o texto da tela", () => {
    expect(newFactsIn("Hoje tem 2 burgers por R$ 39!", postTextOf(input()))).toEqual([expect.stringContaining("39")]);
    expect(newFactsIn("O campeão sai por R$ 29.", postTextOf(input()))).toEqual([]);
    expect(newFactsIn("E o frete é grátis!", postTextOf(input())).some((w) => w.includes("grátis"))).toBe(true);
    const slots = voiceSlots(input());
    const bad: VoiceDraft = {
      ...goodDraft,
      frases: [{ takeIndex: 0, papel: "corte", texto: "Carne na hora com 20% de desconto." }, ...goodDraft.frases!.slice(1)],
      cta: { texto: "Peça já, entrega grátis no WhatsApp." },
    };
    const out = sanitizeVoiceScript(bad, slots, postTextOf(input()));
    expect(out.lines[1].text).toBe("Carne moída na hora.");
    expect(out.lines[6].text).toBe("Pedir pelo WhatsApp.");
  });

  it("trava do negócio e frase repetida também caem na reserva", () => {
    const slots = voiceSlots(input());
    const rep: VoiceDraft = { ...goodDraft, frases: goodDraft.frases!.map((f) => (f.papel === "corte" && f.takeIndex === 1 ? { ...f, texto: "Olha esse pão, meu povo" } : f)) };
    const out = sanitizeVoiceScript(rep, slots, postTextOf(input()), (t) => /campeão da casa/.test(t));
    expect(out.lines[3].text).toBe("Pão brioche seladinho.");
    expect(out.lines[4].text).toBe(""); // PiP recusado sai (não repete o texto do corte)
    expect(scriptToVoice(out, []).lines.some((l) => l.slot === "pip" && l.takeIndex === 2)).toBe(false);
  });

  it("2ª etapa: frase marcada pelo juiz (fato sem base no post) volta para o texto da tela", () => {
    const slots = voiceSlots(input());
    const script = sanitizeVoiceScript(goodDraft, slots, postTextOf(input()));
    const out = applyGrounding(script, [1, 2, 99, -1, "x"], slots);
    expect(out.lines[1].text).toBe("Carne moída na hora.");
    expect(out.lines[2].text).toBe("");
    expect(out.lines.filter((l, i) => l.text !== script.lines[i].text)).toHaveLength(2);
    expect(applyGrounding(script, undefined, slots)).toBe(script);
  });

  it("sem IA: roteiro inteiro de reserva (texto da tela falado)", () => {
    const out = sanitizeVoiceScript(null, voiceSlots(input()), postTextOf(input()));
    expect(out.by).toBe("reserva");
    expect(out.lines[0].text).toBe("O segredo do nosso burger, piá!");
  });
});

// ---------- divisão por silêncio ----------

const RATE = 8000;
/** Fala sintética: trechos de "voz" (onda) separados pelos silêncios pedidos (ms). */
function speech(chunks: Array<{ voice: number; pause: number }>): Uint8Array {
  const samples: number[] = [];
  for (const c of chunks) {
    for (let i = 0; i < (c.voice * RATE) / 1000; i++) samples.push(Math.round(8000 * Math.sin(i / 3)));
    for (let i = 0; i < (c.pause * RATE) / 1000; i++) samples.push(0);
  }
  const pcm = new Uint8Array(samples.length * 2);
  const view = new DataView(pcm.buffer);
  samples.forEach((s, i) => view.setInt16(i * 2, s, true));
  return pcmToWav(pcm, RATE);
}

describe("divisão da locução pelos silêncios", () => {
  // 3 frases; a 2ª tem uma vírgula que pausa MAIS que o fim da 1ª frase.
  const wav = speech([
    { voice: 1500, pause: 180 },
    { voice: 600, pause: 330 },
    { voice: 1100, pause: 300 },
    { voice: 1600, pause: 0 },
  ]);

  it("acha os silêncios", () => {
    expect(findSilences(wav).map((s) => Math.round((s.toMs - s.fromMs) / 10) * 10)).toEqual([180, 330, 300]);
  });

  it("com os tempos ouvidos pelo Gemini: corta no fim da frase, não na vírgula", () => {
    const parts = splitSpeech(wav, [15, 17, 16], [1450, 3700])!;
    // 1ª frase = 1,5 s de voz; 2ª = 0,6 + vírgula + 1,1 s; 3ª = 1,6 s (+ margem do corte de silêncio).
    const [a, b, c] = parts.map((p) => p.ms);
    expect(a).toBeGreaterThan(1450);
    expect(a).toBeLessThan(1750);
    expect(b).toBeGreaterThan(2000);
    expect(b).toBeLessThan(2300);
    expect(c).toBeGreaterThan(1550);
    expect(c).toBeLessThan(1800);
  });

  it("sem os tempos: usa a proporção do texto", () => {
    const parts = splitSpeech(wav, [15, 17, 16])!;
    expect(parts).toHaveLength(3);
  });

  it("silêncios de menos ou trecho fora da proporção: null (fallback de 1 TTS por frase)", () => {
    expect(splitSpeech(speech([{ voice: 3000, pause: 0 }]), [10, 10])).toBeNull();
    const s = findSilences(wav);
    expect(sentenceBoundaries(s, 5800, [1, 1, 30])).toBeNull();
  });

  it("uma frase só: o WAV inteiro", () => {
    expect(splitSpeech(wav, [10])).toHaveLength(1);
  });

  it("tempos ouvidos: só aceita lista em ordem", () => {
    expect(parseTimings({ fins: [1.2, 3.45, 5] }, 3)).toEqual([1200, 3450]);
    expect(parseTimings({ fins: [3, 1] }, 3)).toBeNull();
    expect(parseTimings({ nada: 1 }, 3)).toBeNull();
  });

  it("locução: frases com a marca de pausa entre elas; peso pelo tamanho", () => {
    expect(joinForSpeech(["Oi.", "Tudo bem?"])).toBe(`Oi. ${PAUSE_TAG} Tudo bem?`);
    expect(sentenceWeights(["a b", "abcd"])).toEqual([2, 4]);
  });
});

// ---------- roteiro → falas + narração → linha do tempo ----------

describe("roteiro na linha do tempo", () => {
  const slots = voiceSlots(input());
  const script = sanitizeVoiceScript(goodDraft, slots, postTextOf(input()));
  const takes: TimelineTake[] = input().overlays.map((overlay, i) => ({ start: 0, end: input().takeSeconds[i], overlay, kind: "image" }));
  const parts = script.lines.map((_, i) => ({ storageId: `s${i}`, ms: 1800, mouthCues: [{ t: 0, s: "aberta" as const }] }));

  it("gancho e chamada do personagem viram fala E narração com o mesmo áudio; PiP é só fala", () => {
    const { lines, narration } = scriptToVoice(script, parts);
    expect(lines.map((l) => [l.slot, l.takeIndex, l.audioStorageId])).toEqual([
      ["gancho", undefined, "s0"],
      ["pip", 1, "s2"],
      ["pip", 2, "s4"],
      ["cta", undefined, "s6"],
    ]);
    expect(lines[0].mouthCues).toHaveLength(1);
    expect(narration.map((b) => [b.slot, b.takeIndex, b.audioStorageId])).toEqual([
      ["gancho", undefined, "s0"],
      ["corte", 0, "s1"],
      ["corte", 1, "s3"],
      ["corte", 2, "s5"],
      ["cta", undefined, "s6"],
    ]);
    expect(narration[1].source).toBe("Carne moída na hora");
  });

  it("vozes em fila, sem sobreposição; a narração do gancho só entra se a fala dele sair", () => {
    const { lines, narration } = scriptToVoice(script, parts);
    const tl = buildReelTimeline({ takes, cta: input().cta, hook: input().hook, lines, narration });
    expect(tl.hook).not.toBeNull();
    expect(tl.narration.some((w) => w.slot === "gancho")).toBe(false);
    const w = voiceWindows(tl);
    for (let i = 1; i < w.length; i++) expect(w[i].from).toBeGreaterThanOrEqual(w[i - 1].from + w[i - 1].frames);
    // Gancho do personagem com mais de 3 s sai: a mesma frase toca como narração (o trecho não fica mudo).
    const long = parts.map((p, i) => (i === 0 ? { ...p, ms: 3600 } : p));
    const v2 = scriptToVoice(script, long);
    const tl2 = buildReelTimeline({ takes, cta: input().cta, hook: input().hook, lines: v2.lines, narration: v2.narration });
    expect(tl2.hook).toBeNull();
    expect(tl2.narration[0]).toMatchObject({ slot: "gancho", from: 0 });
  });

  it("sem áudio (TTS falhou): falas viram legenda e a narração não toca", () => {
    const { lines, narration } = scriptToVoice(script, []);
    expect(lines.every((l) => !l.audioStorageId && !l.audioMs)).toBe(true);
    const tl = buildReelTimeline({ takes, cta: input().cta, hook: input().hook, lines, narration });
    expect(tl.narration).toEqual([]);
  });
});

describe("a voz só diz o roteiro", () => {
  const roteiro = "Sabe o que a vizinhança pede sempre? Olha esse molho que todo mundo ama. Chama no WhatsApp e peça o seu.";
  it("aprova a leitura certa, com pequenos erros de escuta e número em algarismo", () => {
    expect(vozForaDoRoteiro(roteiro, roteiro)).toBeNull();
    expect(vozForaDoRoteiro(roteiro, "Sabe o que a vizinhanca pede sempre? Olha esse molho que todo mundo ama! Chama no whatsap e peça o seu")).toBeNull();
    expect(vozForaDoRoteiro("O combo sai por vinte e cinco reais hoje", "O combo sai por 25 reais hoje")).toBeNull();
  });
  it("reprova a instrução de tom lida em voz alta, inteira ou em pedaço", () => {
    expect(vozForaDoRoteiro(roteiro, `Fale de forma ${CONTINUOUS_STYLE} ${roteiro}`)).not.toBeNull();
    expect(vozForaDoRoteiro("Olha só esse preparo.", "Pausa breve só entre as frases. Olha só esse preparo.")).not.toBeNull();
    expect(vozForaDoRoteiro(roteiro, roteiro.replace("Olha", "short pause Olha"))).toBe("leu a instrução de voz");
    expect(vozForaDoRoteiro(roteiro, `Você é o personagem animado da marca. ${roteiro}`)).not.toBeNull();
  });
  it("reprova silêncio e fala pela metade", () => {
    expect(vozForaDoRoteiro(roteiro, "")).not.toBeNull();
    expect(vozForaDoRoteiro(roteiro, "Sabe o que a vizinhança")).not.toBeNull();
  });
});
