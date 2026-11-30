// (V1) Narração contínua do Reel: regra da voz, texto da tela → fala e encaixe na linha do tempo.
import { describe, expect, it } from "vitest";
import type { CharacterConfig, CharacterLine } from "../convex/lib/contracts/character";
import { DEFAULT_NARRATOR, narrationTargets, narrationVoice, numberToWords, sameScreenText, speakableText } from "../convex/lib/narration";
import {
  buildReelTimeline,
  duckVolume,
  DUCK_VOLUME,
  narrationTail,
  readingFloorFrames,
  REEL_FPS,
  REEL_MAX_SECONDS,
  voiceWindows,
  VOICE_PAUSE_FRAMES,
  type TimelineNarration,
  type TimelineTake,
} from "../convex/lib/reel";
import { reelInputProps } from "../convex/lib/render";
import { pcmToWav, trimWavSilence } from "../convex/lib/wav";

const voice = (v: CharacterConfig["voice"]) => ({ voice: v }) as Pick<CharacterConfig, "voice">;

describe("regra da voz da narração", () => {
  it("personagem com voz Gemini: a mesma voz e o mesmo estilo", () => {
    expect(narrationVoice(voice({ kind: "gemini", voiceName: "Kore", stylePrompt: "animada" })).voice).toEqual({ voiceName: "Kore", stylePrompt: "animada" });
  });
  it('voz "nenhuma": o Reel não fica mudo (voz do negócio ou a padrão)', () => {
    expect(narrationVoice(voice({ kind: "nenhuma" }), { voiceName: "Puck" }).voice).toEqual({ voiceName: "Puck" });
    expect(narrationVoice(voice({ kind: "nenhuma" })).voice).toEqual(DEFAULT_NARRATOR);
  });
  it("sem personagem: voz do negócio ou a padrão do narrador", () => {
    expect(narrationVoice(null).voice).toEqual(DEFAULT_NARRATOR);
    expect(narrationVoice(undefined, { voiceName: "Puck" }).voice).toEqual({ voiceName: "Puck" });
  });
});

describe("texto da tela → fala", () => {
  it("números por extenso (pt-BR)", () => {
    expect(numberToWords(0)).toBe("zero");
    expect(numberToWords(21)).toBe("vinte e um");
    expect(numberToWords(100)).toBe("cem");
    expect(numberToWords(129)).toBe("cento e vinte e nove");
    expect(numberToWords(1500)).toBe("mil e quinhentos");
    expect(numberToWords(1230)).toBe("mil duzentos e trinta");
    expect(numberToWords(2, true)).toBe("duas");
    expect(numberToWords(200, true)).toBe("duzentas");
  });

  it("tira hashtag, emoji e link; @perfil vira nome", () => {
    expect(speakableText("Smash duplo 🍔🔥 #burger #sp")).toBe("Smash duplo.");
    expect(speakableText("Chama a gente no @bora_comer https://wa.me/551199")).toBe("Chama a gente no bora comer.");
  });

  it("preço, hora, porcentagem, vezes, ordinal e unidade", () => {
    expect(speakableText("Combo por R$ 29,90")).toBe("Combo por vinte e nove reais e noventa centavos.");
    expect(speakableText("Só R$1")).toBe("Só um real.");
    expect(speakableText("Abre às 18h")).toBe("Abre às dezoito horas.");
    expect(speakableText("Até 22h30!")).toBe("Até vinte e duas e trinta!");
    expect(speakableText("10% na 2ª visita")).toBe("dez por cento na segunda visita.");
    expect(speakableText("Pague em 3x")).toBe("Pague em três vezes.");
    expect(speakableText("Hambúrguer de 180g")).toBe("Hambúrguer de cento e oitenta gramas.");
  });

  it("telefone e decimal ficam como estão; caixa alta vira minúscula; pontuação limpa", () => {
    expect(speakableText("Liga 11 99999-9999")).toBe("Liga onze 99999-9999.");
    expect(speakableText("Nota 4,8 no iFood")).toBe("Nota 4,8 no iFood.");
    expect(speakableText("OLHA ESSA CHAPA!!!")).toBe("olha essa chapa!");
    expect(speakableText("Pão BBQ")).toBe("Pão BBQ.");
  });

  it("só símbolo não vira fala; texto longo corta em palavra", () => {
    expect(speakableText("🔥🔥 #fds")).toBe("");
    const long = speakableText("palavra ".repeat(80), 60);
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.endsWith("palavra.")).toBe(true);
  });

  it("alvos: gancho, cada corte com texto e chamada; corte igual ao gancho não repete", () => {
    const t = narrationTargets({ hook: "O smash mais suculento", overlays: ["o smash mais  suculento", "", "Queijo derretendo 🧀"], cta: "Peça no WhatsApp" });
    expect(t.map((b) => [b.slot, b.takeIndex])).toEqual([
      ["gancho", undefined],
      ["corte", 2],
      ["cta", undefined],
    ]);
    expect(t[1]).toMatchObject({ source: "Queijo derretendo 🧀", text: "Queijo derretendo." });
    expect(sameScreenText(" Peça  no whatsapp", "Peça no WhatsApp")).toBe(true);
  });
});

// ---------- linha do tempo ----------

const img = (overlay: string, s = 3): TimelineTake => ({ start: 0, end: s, overlay, kind: "image" });
const narr = (slot: TimelineNarration["slot"], source: string, audioMs: number, takeIndex?: number): TimelineNarration => ({
  slot,
  source,
  audioMs,
  ...(takeIndex !== undefined ? { takeIndex } : {}),
});
const line = (slot: CharacterLine["slot"], text: string, extra: Partial<CharacterLine> = {}): CharacterLine => ({ slot, text, ...extra });

/** Nenhum trecho de voz sobrepõe outro e sempre há a pausa mínima entre eles. */
function expectNoOverlap(tl: ReturnType<typeof buildReelTimeline>) {
  const w = voiceWindows(tl);
  for (let i = 1; i < w.length; i++) expect(w[i].from - (w[i - 1].from + w[i - 1].frames)).toBeGreaterThanOrEqual(VOICE_PAUSE_FRAMES);
}

describe("linha do tempo com narração", () => {
  const takes = [img("Smash na chapa"), img("Queijo derretendo"), img("Batata crocante")];
  const narration = [
    narr("gancho", "Olha esse smash", 1500),
    narr("corte", "Smash na chapa", 1200, 0),
    narr("corte", "Queijo derretendo", 1100, 1),
    narr("corte", "Batata crocante", 1000, 2),
    narr("cta", "Peça no WhatsApp", 1300),
  ];

  it("sem narração a linha do tempo é a mesma de antes", () => {
    const tl = buildReelTimeline({ takes, cta: "Peça no WhatsApp" });
    expect(tl.items.map((i) => i.frames)).toEqual([90, 90, 90]);
    expect(tl.narration).toEqual([]);
    expect(tl.total).toBe(330);
  });

  it("sem personagem: lê gancho, cada corte e a chamada, em fila, sem buraco mudo", () => {
    const tl = buildReelTimeline({ takes, hook: "Olha esse smash", cta: "Peça no WhatsApp", narration });
    expect(tl.narration.map((w) => w.blockIndex)).toEqual([0, 1, 2, 3, 4]);
    expectNoOverlap(tl);
    // Foto narrada dura a fala (com o mínimo de leitura), não os 3 s fixos.
    expect(tl.items[1].frames).toBe(Math.max(readingFloorFrames("Queijo derretendo"), 4 + 33 + narrationTail(4)));
    // Maior pausa entre blocos ≤ 0,6 s.
    const w = voiceWindows(tl);
    for (let i = 1; i < w.length; i++) expect(w[i].from - (w[i - 1].from + w[i - 1].frames)).toBeLessThanOrEqual(0.6 * REEL_FPS);
    // A chamada cabe no cartão final.
    const cta = tl.narration[4];
    expect(cta.from + cta.frames).toBeLessThanOrEqual(tl.total);
  });

  it("personagem fala o gancho e a chamada: a narração fica com os cortes, depois dele", () => {
    const lines = [line("gancho", "Olha esse smash", { audioMs: 1500 }), line("cta", "Chama no zap", { audioMs: 1200 })];
    // Reel narrado fica mais curto (foto dura a fala): com 6 cortes o personagem cabe nos 35%.
    const six = [...takes, img("Molho da casa"), img("Pão na manteiga"), img("Sai quentinho")];
    const more = [...narration, narr("corte", "Molho da casa", 1000, 3), narr("corte", "Pão na manteiga", 1000, 4), narr("corte", "Sai quentinho", 1000, 5)];
    const tl = buildReelTimeline({ takes: six, hook: "Olha esse smash", cta: "Peça no WhatsApp", lines, narration: more });
    expect(tl.hook).not.toBeNull();
    expect(tl.ctaLine).not.toBeNull();
    expect(tl.narration.map((w) => w.slot)).toEqual(Array(6).fill("corte"));
    expect(tl.narration[0].from).toBe(tl.hook!.frames + VOICE_PAUSE_FRAMES);
    expectNoOverlap(tl);
  });

  it("PiP: o texto do corte é lido depois da fala do personagem; o corte cresce para caber", () => {
    const lines = [line("pip", "Isso aqui é outro nível", { takeIndex: 1, audioMs: 1400 })];
    const tl = buildReelTimeline({ takes, hook: "Olha esse smash", cta: "Peça no WhatsApp", lines, narration });
    const pip = tl.pips[0];
    const w = tl.narration.find((n) => n.takeIndex === 1)!;
    expect(w.from).toBe(pip.from + pip.frames + VOICE_PAUSE_FRAMES);
    expect(w.from + w.frames).toBeLessThanOrEqual(tl.items[1].from + tl.items[1].frames);
    // Antes do PiP o respiro não soma com a entrada dele (0,35 s): pausa ≤ 0,4 s.
    const before = tl.narration.find((n) => n.takeIndex === 0)!;
    expect(pip.from - (before.from + before.frames)).toBeLessThanOrEqual(0.4 * REEL_FPS);
    expectNoOverlap(tl);
  });

  it("texto editado depois da voz: aquele bloco não toca (nunca contradiz a tela)", () => {
    const edited = [img("Smash na chapa"), img("Cheddar escorrendo"), img("Batata crocante")];
    const tl = buildReelTimeline({ takes: edited, hook: "Outro gancho", cta: "Peça no WhatsApp", narration });
    expect(tl.narration.map((w) => w.blockIndex)).toEqual([1, 3, 4]);
  });

  it("vídeo narrado nunca encolhe; fala longa estica", () => {
    const vids: TimelineTake[] = [{ start: 0, end: 4, overlay: "Smash na chapa", kind: "video" }];
    expect(buildReelTimeline({ takes: vids, narration: [narr("corte", "Smash na chapa", 1000, 0)] }).items[0].frames).toBe(120);
    expect(buildReelTimeline({ takes: vids, narration: [narr("corte", "Smash na chapa", 5000, 0)] }).items[0].frames).toBe(4 + 150 + narrationTail(4));
  });

  it("teto de 60 s: sai a narração dos últimos cortes primeiro, gancho e chamada ficam", () => {
    const many = Array.from({ length: 12 }, (_, i) => img(`Corte ${i}`, 4.5));
    const blocks = [narr("gancho", "Gancho", 1000), ...many.map((t, i) => narr("corte", t.overlay!, 6000, i)), narr("cta", "Chama", 1000)];
    const tl = buildReelTimeline({ takes: many, hook: "Gancho", cta: "Chama", narration: blocks });
    expect(tl.total).toBeLessThanOrEqual(REEL_MAX_SECONDS * REEL_FPS);
    const slots = tl.narration.map((w) => w.slot);
    expect(slots[0]).toBe("gancho");
    expect(slots[slots.length - 1]).toBe("cta");
    const takeIdx = tl.narration.filter((w) => w.slot === "corte").map((w) => w.takeIndex!);
    // Os narrados são os primeiros (os do fim perderam a voz).
    expect(takeIdx).toEqual(takeIdx.map((_, i) => i));
    expect(takeIdx.length).toBeLessThan(12);
    expectNoOverlap(tl);
  });

  it("chamada longa demais para o cartão final não toca", () => {
    const tl = buildReelTimeline({ takes, cta: "Peça", narration: [narr("cta", "Peça", 7000)] });
    expect(tl.narration).toEqual([]);
    expect(tl.cta.frames).toBe(60);
  });

  it("ducking: o som do vídeo abaixa durante a voz e volta fora dela", () => {
    const w = [{ from: 30, frames: 30, kind: "narracao" as const }];
    expect(duckVolume(40, w)).toBe(DUCK_VOLUME);
    expect(duckVolume(10, w)).toBe(1);
    expect(duckVolume(28, w)).toBeGreaterThan(DUCK_VOLUME);
    expect(duckVolume(28, w)).toBeLessThan(1);
  });
});

describe("Reel curto com personagem", () => {
  it("narração encurta o Reel: o personagem pode perder a fala do CTA (35%), e a mesma voz cobre o trecho", () => {
    const takes = [img("Smash na chapa"), img("Queijo derretendo"), img("Batata crocante")];
    const lines = [line("gancho", "Olha esse smash", { audioMs: 1500 }), line("cta", "Chama no zap", { audioMs: 1200 })];
    const narration = [
      narr("corte", "Smash na chapa", 1200, 0),
      narr("corte", "Queijo derretendo", 1100, 1),
      narr("corte", "Batata crocante", 1000, 2),
      narr("cta", "Peça no WhatsApp", 1300),
    ];
    const tl = buildReelTimeline({ takes, hook: "Olha esse smash", cta: "Peça no WhatsApp", lines, narration });
    expect(tl.ctaLine).toBeNull();
    expect(tl.narration.some((w) => w.slot === "cta")).toBe(true);
    expectNoOverlap(tl);
  });
});

describe("silêncio do TTS", () => {
  const wavOf = (samples: number[]) => {
    const pcm = new Uint8Array(samples.length * 2);
    const view = new DataView(pcm.buffer);
    samples.forEach((s, i) => view.setInt16(i * 2, s, true));
    return pcmToWav(pcm, 1000);
  };
  it("corta o silêncio da ponta e mantém a margem; sem som, devolve como veio", () => {
    // 1000 Hz: 200 ms de silêncio + 300 ms de voz + 500 ms de silêncio.
    const samples = [...Array(200).fill(0), ...Array(300).fill(4000), ...Array(500).fill(10)];
    const out = trimWavSilence(wavOf(samples), 60);
    expect(out.ms).toBe(60 + 300 + 60);
    expect(trimWavSilence(wavOf(Array(400).fill(0))).ms).toBe(400);
  });
});

describe("inputProps com narração", () => {
  it("reindexa o corte quando um corte sem URL sai e preenche o início pela linha do tempo", () => {
    const post = {
      takes: [
        { url: null, kind: "image" as const, start: 0, end: 3, overlay: "Sem mídia" },
        { url: "https://x/a.jpg", kind: "image" as const, start: 0, end: 3, overlay: "Smash na chapa" },
      ],
      hook: "",
      cta: { text: "" },
    };
    const props = reelInputProps(post, null, {
      narration: [
        { slot: "corte", takeIndex: 0, source: "Sem mídia", text: "Sem mídia.", audioUrl: "https://x/0.wav", audioMs: 900 },
        { slot: "corte", takeIndex: 1, source: "Smash na chapa", text: "Smash na chapa.", audioUrl: "https://x/1.wav", audioMs: 1000 },
      ],
    });
    expect(props.narration).toEqual([
      { slot: "corte", takeIndex: 0, source: "Smash na chapa", text: "Smash na chapa.", audioUrl: "https://x/1.wav", audioMs: 1000, startMs: 133 },
    ]);
  });
});
