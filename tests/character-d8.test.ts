// Frente D8: catálogo de mascotes (espécies, cores-padrão, aliases) e peças novas de gente.
import { describe, expect, it } from "vitest";
import {
  browColorOf,
  defaultConfig,
  isFoodSpecies,
  mergeConfigPatch,
  normalizeConfig,
  PARTS,
  SPECIES,
  speciesOf,
  withSpecies,
} from "../convex/lib/characterCatalog";
import { faceKitKind } from "../convex/lib/faceKit";
import { describeCharacter, PART_PROMPTS } from "../convex/lib/portraitPrompt";
import { hairPart } from "../convex/lib/characterSelfie";

describe("mascotes do catálogo", () => {
  it("tem pelo menos 14 espécies, ids únicos, bichos e comidas pedidos", () => {
    expect(SPECIES.length).toBeGreaterThanOrEqual(14);
    expect(new Set(SPECIES.map((s) => s.id)).size).toBe(SPECIES.length);
    for (const id of ["cachorro", "gato", "papagaio", "arara", "tucano", "coruja", "urso", "coelho", "porquinho", "vaca", "pintinho", "capivara", "macaco"])
      expect(speciesOf(id).group).toBe("bicho");
    for (const id of ["coxinha", "hamburguer", "pizza", "sorvete", "cafe", "paodequeijo", "brigadeiro", "acai"]) expect(speciesOf(id).group).toBe("comida");
    expect(PARTS.especie.options.map((o) => o.id)).toEqual(SPECIES.map((s) => s.id));
  });

  it("cada espécie tem descrição própria na prompt do retrato", () => {
    const seen = new Set<string>();
    for (const s of SPECIES) {
      const d = describeCharacter(normalizeConfig({ baseModel: "mascote", parts: { especie: s.id } }), "mascote");
      expect(d).toContain(s.prompt);
      seen.add(s.prompt);
    }
    expect(seen.size).toBe(SPECIES.length);
  });

  it("passarinho antigo abre como papagaio, com as cores salvas", () => {
    const c = normalizeConfig({ baseModel: "mascote", parts: { especie: "passaro" }, colors: { pele: "#facc15" } });
    expect(c.parts.especie).toBe("papagaio");
    expect(c.colors.pele).toBe("#facc15");
  });

  it("trocar de espécie leva as cores dela (criador e copiloto), mas não pinta a pele do boneco", () => {
    const m = normalizeConfig({ baseModel: "mascote", parts: { especie: "gato" } });
    expect(withSpecies(m, "papagaio").colors.pele).toBe(speciesOf("papagaio").pele);
    const viaPatch = mergeConfigPatch(m, { parts: { especie: "vaca" } });
    expect(viaPatch.colors).toMatchObject({ pele: speciesOf("vaca").pele, detalhe: speciesOf("vaca").detalhe });
    expect(mergeConfigPatch(m, { parts: { especie: "vaca" }, colors: { pele: "#123456" } }).colors.pele).toBe("#123456");
    const boneco = defaultConfig();
    expect(mergeConfigPatch(boneco, { parts: { especie: "vaca" } }).colors.pele).toBe(boneco.colors.pele);
  });

  it("comida vira objeto no kit de rosto; bicho, mascote", () => {
    for (const s of SPECIES) {
      expect(isFoodSpecies(s.id)).toBe(s.group === "comida");
      expect(faceKitKind({ style: "mascote", parts: { especie: s.id } }, "mascote")).toBe(s.group === "comida" ? "objeto" : "mascote");
    }
  });
});

describe("peças de gente", () => {
  it("toda peça do catálogo tem descrição na prompt (nada cai num padrão errado)", () => {
    for (const slot of ["cabelo", "barba", "oculos", "chapeu", "roupa", "acessorio"] as const) {
      const table = PART_PROMPTS[slot] as Record<string, string>;
      for (const o of PARTS[slot].options) if (o.id !== "nenhum" && o.id !== "nenhuma") expect(table[o.id], `${slot}.${o.id}`).toBeTruthy();
    }
  });

  it("tem os cortes pedidos", () => {
    const ids = PARTS.cabelo.options.map((o) => o.id);
    for (const id of ["cacheado", "crespo", "black", "careca", "coque", "franja", "raspado"]) expect(ids).toContain(id);
  });

  it("sobrancelha sem cor própria segue o cabelo; com cor, fica a dela", () => {
    const c = normalizeConfig({ colors: { cabelo: "#a5432a" } });
    expect(c.colors.sobrancelha).toBeUndefined();
    expect(browColorOf(c.colors)).toBe("#a5432a");
    const d = normalizeConfig({ colors: { cabelo: "#a5432a", sobrancelha: "#2B1D16" } });
    expect(browColorOf(d.colors)).toBe("#2b1d16");
    expect(normalizeConfig({ colors: { sobrancelha: "marrom" } }).colors.sobrancelha).toBeUndefined();
  });

  it("selfie com cabelo crespo curto vira o corte crespo", () => {
    expect(hairPart({ comprimentoCabelo: "curto", texturaCabelo: "crespo", cabeloPreso: "solto" })).toBe("crespo");
  });
});
