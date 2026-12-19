// Personagem simples: modelo pronto vira CharacterConfig sem perder o que o dono já tinha.
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { defaultConfig, demoConfig, normalizeConfig } from "../convex/lib/characterCatalog";
import { characterSlots } from "../convex/lib/reelCharacter";
import { buildSimpleCharacter, isDetailed, isOff, SIMPLE_MODELS, simpleModelOf, suggestedName, withAppearances } from "../lib/simple-character";

const shop = { name: "Tanaka Presentes", niche: "loja de presentes", brandKit: { colors: { primary: "#1D6FA5", secondary: "#F7C948" } } } as Parameters<typeof buildSimpleCharacter>[0];
const model = (id: string) => SIMPLE_MODELS.find((m) => m.id === id)!;

describe("personagem simples", () => {
  it("todo modelo tem foto, é reconhecido depois de salvo e nasce com voz, marca e aparições", () => {
    for (const m of SIMPLE_MODELS) {
      expect(existsSync(`public${m.image}`), m.image).toBe(true);
      const c = buildSimpleCharacter(shop, m, m.name);
      expect(normalizeConfig(c)).toEqual(c);
      expect(simpleModelOf(c)?.id).toBe(m.id);
      expect(isDetailed(c)).toBe(false);
      expect(c).toMatchObject({ name: m.name, logoText: "TANAKA", voice: m.voice });
      expect(c.colors.avental).toBe("#1d6fa5");
      expect(isOff(c)).toBe(false);
    }
  });
  it("comida usa avental; outro comércio, camisa polo na cor da casa", () => {
    expect(buildSimpleCharacter({ ...shop, niche: "padaria" }, model("rafa"), "Rafa").parts.roupa).toBe("avental");
    const c = buildSimpleCharacter(shop, model("rafa"), "Rafa");
    expect([c.parts.roupa, c.colors.roupa]).toEqual(["polo", "#1d6fa5"]);
  });
  it("trocar um personagem completo muda só a aparência", () => {
    const old = { ...demoConfig(), thumbnailStorageId: "foto", portraits: { neutro: "x" } };
    expect(isDetailed(old)).toBe(true);
    const c = buildSimpleCharacter({ ...shop, brandKit: null }, model("cris"), suggestedName(model("cris"), old), old);
    for (const k of ["name", "voice", "personality", "appearances", "logoText"] as const) expect(c[k]).toEqual(old[k]);
    expect([c.parts.roupa, c.colors.avental, c.colors.roupa]).toEqual([old.parts.roupa, old.colors.avental, old.colors.roupa]);
    expect(c.thumbnailStorageId ?? c.portraits).toBeUndefined();
    expect(simpleModelOf(c)?.id).toBe("cris");
  });
  it("de bicho para gente volta o uniforme, e as cores da casa entram se ainda não tinham entrado", () => {
    const pet = buildSimpleCharacter({ ...shop, brandKit: null }, model("gato"), "Mel");
    const c = buildSimpleCharacter(shop, model("seu-ze"), suggestedName(model("seu-ze"), pet), pet);
    expect(c).toMatchObject({ name: "Seu Zé", voice: model("seu-ze").voice });
    expect([c.parts.roupa, c.colors.avental, c.colors.detalhe]).toEqual(["polo", "#1d6fa5", "#f7c948"]);
  });
  it("personagem do editor completo e avatar por foto contam como detalhados", () => {
    expect(isDetailed({ ...defaultConfig(), baseModel: "kg2abc" })).toBe(true);
    const c = buildSimpleCharacter(shop, model("cachorro"), "Pipoca");
    expect(isDetailed({ ...c, morphs: { ...c.morphs, altura: 0.9 } })).toBe(true);
  });
  it("não usar desliga as aparições e mais nada; trocar liga de novo", () => {
    const c = buildSimpleCharacter(shop, model("gato"), "Mel");
    const off = withAppearances(c, false);
    expect({ ...off, appearances: c.appearances }).toEqual(c);
    expect(characterSlots(off.appearances, "reel", "bastidores").slots).toEqual([]);
    expect(withAppearances(off, true)).toEqual(c);
    expect(isOff(buildSimpleCharacter(shop, model("rafa"), "Rafa", off))).toBe(false);
  });
});
