import { describe, expect, it } from "vitest";
import {
  absoluteThumbUrl,
  DEMO_THUMB,
  DEMO_THUMB_FELIZ,
  defaultConfig,
  demoConfig,
  lookChanged,
  mergeConfigPatch,
  normalizeConfig,
  partAllowed,
  thumbVariant,
} from "../convex/lib/characterCatalog";
import { drawableCharacter } from "../convex/lib/render";
import {
  characterUploadProblem,
  cleanTraits,
  hairPart,
  MAX_MODEL_AGE_MS,
  MAX_MODEL_BYTES,
  MAX_SELFIE_AGE_MS,
  MAX_SELFIE_BYTES,
  MAX_THUMB_AGE_MS,
  selfieVerdict,
  traitsToConfig,
} from "../convex/lib/characterSelfie";
import { ensureWav, pcmDurationMs, pcmToWav, rateFromMime, readWav } from "../convex/lib/wav";

describe("normalizeConfig", () => {
  it("preenche o que falta, prende sliders e descarta peças/cores inválidas", () => {
    const c = normalizeConfig({
      name: "  Dona   Cida  ",
      morphs: { altura: 3, corpo: -1, inventado: 0.2 },
      parts: { cabelo: "moicano", barba: "cheia" },
      colors: { pele: "#ABC", cabelo: "vermelho" },
      voice: { kind: "gemini", voiceName: "Inexistente", stylePrompt: "  animada  " },
    });
    expect(c.name).toBe("Dona Cida");
    expect(c.morphs.altura).toBe(1);
    expect(c.morphs.corpo).toBe(0);
    expect(c.morphs).not.toHaveProperty("inventado");
    expect(c.parts.cabelo).toBe("curto");
    expect(c.parts.barba).toBe("cheia");
    expect(c.colors.pele).toBe("#aabbcc");
    expect(c.colors.cabelo).toBe(defaultConfig().colors.cabelo);
    expect(c.voice).toEqual({ kind: "gemini", voiceName: "Puck", stylePrompt: "animada" });
    expect(normalizeConfig(c)).toEqual(c);
  });

  it("estilo vem do modelo-base: id fora do catálogo é GLB próprio (realista)", () => {
    expect(normalizeConfig({ baseModel: "mascote" }).style).toBe("mascote");
    expect(normalizeConfig({ baseModel: "kg2abc123storage" }).style).toBe("realista");
    expect(normalizeConfig(null).baseModel).toBe("boneco");
  });

  it("mergeConfigPatch mescla em profundidade e normaliza", () => {
    const base = demoConfig();
    const next = mergeConfigPatch(base, { colors: { avental: "#2f7d4f" }, appearances: { pip: false }, personality: { tom: "engraçado" } });
    expect(next.colors.avental).toBe("#2f7d4f");
    expect(next.colors.pele).toBe(base.colors.pele);
    expect(next.appearances).toEqual({ ...base.appearances, pip: false });
    expect(next.personality.bordoes).toEqual(base.personality.bordoes);
    expect(next.personality.tom).toBe("engraçado");
    expect(mergeConfigPatch(base, "lixo")).toEqual(base);
  });
});

describe("selfie → personagem", () => {
  it("escolhe a peça de cabelo pelo comprimento/textura/preso", () => {
    expect(hairPart({ comprimentoCabelo: "careca", texturaCabelo: "crespo", cabeloPreso: "solto" })).toBe("careca");
    expect(hairPart({ comprimentoCabelo: "longo", texturaCabelo: "liso", cabeloPreso: "rabo" })).toBe("rabo");
    expect(hairPart({ comprimentoCabelo: "medio", texturaCabelo: "crespo", cabeloPreso: "solto" })).toBe("black");
    expect(hairPart({ comprimentoCabelo: "curto", texturaCabelo: "cacheado", cabeloPreso: "solto" })).toBe("cacheado");
    expect(hairPart({ comprimentoCabelo: "medio", texturaCabelo: "liso", cabeloPreso: "solto" })).toBe("chanel");
  });

  it("mapeia traços para peças, cores e sliders mantendo nome e voz", () => {
    const current = demoConfig();
    const traits = cleanTraits({
      tomPele: "escuro",
      corCabelo: "grisalho",
      comprimentoCabelo: "curto",
      texturaCabelo: "crespo",
      cabeloPreso: "solto",
      barba: "cheia",
      oculos: "grau",
      formatoRosto: "quadrado",
      faixaEtaria: "idoso",
      corOlhos: "mel",
      sobrancelhas: "grossas",
      sorrindo: true,
      chapeu: "inventado",
    });
    expect(traits.chapeu).toBe("nenhum");
    const c = traitsToConfig(traits, current);
    expect(c.name).toBe(current.name);
    expect(c.voice).toEqual(current.voice);
    expect(c.baseModel).toBe("boneco");
    expect(c.parts).toMatchObject({ cabelo: "cacheado", barba: "cheia", oculos: "redondo", chapeu: "nenhum" });
    expect(c.colors.pele).toBe("#8a5233");
    expect(c.colors.cabelo).toBe("#9a9a9a");
    expect(c.morphs.queixo).toBeGreaterThan(0.7);
    expect(c.morphs.sobrancelhas).toBeGreaterThan(0.7);
    expect(c.morphs.sorriso).toBeGreaterThan(0.7);
  });

  it("usa o hex do cabelo quando o modelo estima um válido", () => {
    const c = traitsToConfig(cleanTraits({ corCabelo: "loiro", corCabeloHex: "#C9A06B" }), defaultConfig());
    expect(c.colors.cabelo).toBe("#c9a06b");
    expect(traitsToConfig(cleanTraits({ corCabelo: "loiro", corCabeloHex: "amarelo" }), defaultConfig()).colors.cabelo).toBe("#d9b27c");
  });
});

describe("PCM → WAV", () => {
  it("monta o cabeçalho RIFF certo e mede a duração", () => {
    const pcm = new Uint8Array(48000); // 1 s de 24 kHz mono 16-bit
    const wav = pcmToWav(pcm);
    expect(wav.byteLength).toBe(48044);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe("RIFF");
    expect(view.getUint32(4, true)).toBe(48036);
    expect(view.getUint32(24, true)).toBe(24000);
    expect(view.getUint32(28, true)).toBe(48000);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint32(40, true)).toBe(48000);
    expect(readWav(wav)).toEqual({ sampleRate: 24000, channels: 1, bitsPerSample: 16, dataBytes: 48000 });
    expect(pcmDurationMs(12000)).toBe(250);
  });

  it("ensureWav passa WAV direto e embrulha PCM cru (descartando byte ímpar)", () => {
    const wav = pcmToWav(new Uint8Array(24000), 16000);
    const same = ensureWav(wav);
    expect(same.wav).toBe(wav);
    expect(same.ms).toBe(750);
    const raw = ensureWav(new Uint8Array(4801));
    expect(raw.wav.byteLength).toBe(44 + 4800);
    expect(raw.ms).toBe(100);
    expect(rateFromMime("audio/L16;codec=pcm;rate=16000")).toBe(16000);
    expect(rateFromMime(undefined)).toBe(24000);
  });
});

describe("partAllowed", () => {
  it("lápis e colher só no boneco; o valor salvo continua no config do mascote", () => {
    expect(partAllowed("acessorio", "lapis", "boneco")).toBe(true);
    expect(partAllowed("acessorio", "lapis", "mascote")).toBe(false);
    expect(partAllowed("acessorio", "colher", "mascote")).toBe(false);
    expect(partAllowed("acessorio", "flor", "mascote")).toBe(true);
    expect(partAllowed("acessorio", "inventado", "boneco")).toBe(false);
    const c = normalizeConfig({ baseModel: "mascote", parts: { acessorio: "lapis" } });
    expect(c.parts.acessorio).toBe("lapis");
  });
});

describe("miniatura pronta (public/characters/thumbs)", () => {
  it("normalizeConfig só aceita caminho de public/characters/thumbs", () => {
    expect(normalizeConfig({ ...demoConfig(), thumbnailUrl: DEMO_THUMB }).thumbnailUrl).toBe(DEMO_THUMB);
    expect(normalizeConfig({ thumbnailUrl: "https://mal.example/x.png" }).thumbnailUrl).toBeUndefined();
    expect(normalizeConfig({ thumbnailUrl: "/characters/thumbs/../../x.png" }).thumbnailUrl).toBeUndefined();
    // Patch do copiloto preserva o campo (quem decide se ainda vale é o servidor, por lookChanged).
    expect(mergeConfigPatch({ ...demoConfig(), thumbnailUrl: DEMO_THUMB }, { name: "Bora" }).thumbnailUrl).toBe(DEMO_THUMB);
  });

  it("lookChanged: cor/peça muda a cara; nome e voz não", () => {
    const d = demoConfig();
    expect(lookChanged(d, mergeConfigPatch(d, { name: "Seu Zé", personality: { tom: "calmo" } }))).toBe(false);
    expect(lookChanged(d, mergeConfigPatch(d, { colors: { avental: "#2f7d4f" } }))).toBe(true);
  });

  it("absoluteThumbUrl: storage passa direto, caminho público ganha a base do site", () => {
    expect(absoluteThumbUrl("https://x.convex.cloud/api/storage/abc", undefined)).toBe("https://x.convex.cloud/api/storage/abc");
    expect(absoluteThumbUrl(DEMO_THUMB, "https://boca.app/")).toBe(`https://boca.app${DEMO_THUMB}`);
    expect(absoluteThumbUrl(DEMO_THUMB, undefined)).toBeUndefined();
    expect(absoluteThumbUrl(DEMO_THUMB, "boca.app")).toBeUndefined();
    expect(absoluteThumbUrl(DEMO_THUMB, "http://boca.app")).toBeUndefined();
    expect(absoluteThumbUrl(DEMO_THUMB, "https://localhost:3000")).toBeUndefined();
    expect(absoluteThumbUrl(null, "https://boca.app")).toBeUndefined();
    expect(thumbVariant(DEMO_THUMB)).toBe(DEMO_THUMB_FELIZ);
    expect(thumbVariant("/characters/thumbs/outro.png")).toBeUndefined();
  });

  it("drawableCharacter: sem 3D e sem miniatura, o Reel sai sem personagem", () => {
    const base = { name: "Seu Bora", lines: [] };
    expect(drawableCharacter({ ...base, mode: "2d" })).toBeUndefined();
    expect(drawableCharacter({ ...base, mode: "2d", config: demoConfig() })).toBeUndefined();
    expect(drawableCharacter({ ...base, mode: "2d", thumbnailUrl: "https://a/b.png" })?.name).toBe("Seu Bora");
    expect(drawableCharacter({ ...base, config: demoConfig() })?.name).toBe("Seu Bora");
    expect(drawableCharacter(undefined)).toBeUndefined();
  });
});

describe("selfieVerdict", () => {
  const now = 1_000_000_000;
  const foto = { contentType: "image/jpeg", size: 1000, createdAt: now - 1000 };

  it("aceita foto recém-enviada e pequena", () => {
    expect(selfieVerdict(foto, false, now)).toEqual({ ok: true, mime: "image/jpeg" });
  });

  it("nunca apaga mídia da biblioteca, arquivo antigo ou que não é foto (o id vem do cliente)", () => {
    expect(selfieVerdict(foto, true, now)).toMatchObject({ ok: false, apagar: false });
    expect(selfieVerdict({ ...foto, createdAt: now - MAX_SELFIE_AGE_MS - 1 }, false, now)).toMatchObject({ ok: false, apagar: false });
    expect(selfieVerdict({ ...foto, contentType: "video/mp4" }, false, now)).toMatchObject({ ok: false, apagar: false });
    expect(selfieVerdict(null, false, now)).toMatchObject({ ok: false, apagar: false });
  });

  it("foto recém-enviada grande demais é recusada e apagada", () => {
    expect(selfieVerdict({ ...foto, size: MAX_SELFIE_BYTES + 1 }, false, now)).toMatchObject({ ok: false, apagar: true });
  });
});

describe("characterUploadProblem", () => {
  const now = 1_000_000_000;
  const glb = { contentType: "model/gltf-binary", size: 5_000_000, createdAt: now - 60_000 };
  const png = { contentType: "image/png", size: 100_000, createdAt: now - 60_000 };

  it("aceita miniatura e GLB recém-enviados", () => {
    expect(characterUploadProblem(png, "imagem", false, now)).toBeNull();
    expect(characterUploadProblem(glb, "modelo", false, now)).toBeNull();
  });

  it("recusa arquivo antigo, de outro tipo ou da biblioteca (storageId alheio não vira avatar)", () => {
    expect(characterUploadProblem({ ...glb, contentType: "video/mp4" }, "modelo", false, now)).not.toBeNull();
    expect(characterUploadProblem({ ...glb, createdAt: now - MAX_MODEL_AGE_MS - 1 }, "modelo", false, now)).not.toBeNull();
    expect(characterUploadProblem({ ...glb, size: MAX_MODEL_BYTES + 1 }, "modelo", false, now)).not.toBeNull();
    expect(characterUploadProblem({ ...png, createdAt: now - MAX_THUMB_AGE_MS - 1 }, "imagem", false, now)).not.toBeNull();
    expect(characterUploadProblem({ ...png, contentType: "audio/wav" }, "imagem", false, now)).not.toBeNull();
    expect(characterUploadProblem(png, "imagem", true, now)).not.toBeNull();
    expect(characterUploadProblem(null, "modelo", false, now)).not.toBeNull();
  });
});
