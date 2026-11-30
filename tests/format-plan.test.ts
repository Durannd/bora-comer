import { describe, expect, it } from "vitest";
import { objectiveOf, planFormat, type FormatInput } from "../convex/lib/formatPlan";
import { applyFormatChoice } from "../convex/nina";

const photos = (n: number, own = true) => Array.from({ length: n }, () => ({ kind: "image" as const, own }));
const base: FormatInput = { origin: "manual", businessGoal: "alcance", media: photos(6), weekFormats: [] };

describe("planFormat (funil: Reels alcançam, carrossel/foto engajam)", () => {
  it("tendência = alcance → Reel", () => {
    const p = planFormat({ ...base, origin: "tendencia" });
    expect(p.objective).toBe("alcance");
    expect(p.format).toBe("reel");
    expect(p.reason).toMatch(/quem ainda não segue/);
  });

  it("reclamação (gap) = engajamento → carrossel", () => {
    const p = planFormat({ ...base, origin: "insight", insightKind: "gap" });
    expect(p).toMatchObject({ objective: "engajamento", format: "carrossel" });
  });

  it("destaque do diário = vender hoje → carrossel com 3+ fotos, foto com menos, e sugere Stories", () => {
    expect(planFormat({ ...base, origin: "diario" }).format).toBe("carrossel");
    const one = planFormat({ ...base, origin: "diario", media: photos(1) });
    expect(one.format).toBe("foto");
    expect(one.suggestions.join(" ")).toMatch(/Stories/);
  });

  it("objetivo do perfil mapeia o manual", () => {
    expect(objectiveOf({ origin: "manual", businessGoal: "pedido" })).toBe("venda");
    expect(objectiveOf({ origin: "manual", businessGoal: "fidelizar" })).toBe("engajamento");
  });

  it("biblioteca curta não vira Reel", () => {
    expect(planFormat({ ...base, origin: "tendencia", media: photos(2) }).format).toBe("carrossel");
    expect(planFormat({ ...base, origin: "tendencia", media: photos(1) }).format).toBe("foto");
  });

  it("explicação do mix concorda em número (1 carrossel, não \"1 carrosséis\")", () => {
    const p = planFormat({ ...base, origin: "insight", insightKind: "gap", weekFormats: ["carrossel"] });
    expect(p.reason).toMatch(/já saiu 1 carrossel nesta semana/);
  });

  it("mix da semana: Reels acima da meta cedem lugar ao carrossel", () => {
    const p = planFormat({ ...base, origin: "tendencia", weekFormats: ["reel", "reel", "reel"] });
    expect(p.format).toBe("carrossel");
    expect(p.reason).toMatch(/equilibrar/);
  });

  it("Reel de teste só com 1 mil+ seguidores; banco de imagens gera aviso de originalidade", () => {
    expect(planFormat({ ...base, origin: "tendencia", followers: 500 }).trialReel).toBe(false);
    expect(planFormat({ ...base, origin: "tendencia", followers: 2500 }).trialReel).toBe(true);
    const stock = planFormat({ ...base, origin: "tendencia", media: photos(6, false) });
    expect(stock.suggestions.join(" ")).toMatch(/banco/);
  });
});

describe("applyFormatChoice (formato pedido pelo dono)", () => {
  it("o motivo não contradiz o formato pedido (caso do dev: Reel pedido, motivo dizia carrossel)", () => {
    const plan = planFormat({ ...base, origin: "diario" });
    expect(plan.format).toBe("carrossel");
    const forced = applyFormatChoice(plan, "reel", undefined, 6);
    expect(forced.format).toBe("reel");
    expect(forced.reason).toBe("Formato pedido por você: Reel (para vender hoje, o plano sugeria carrossel).");
    // L25: o contra-ataque escolheu, não o dono.
    expect(applyFormatChoice(plan, "reel", undefined, 6, "contra_ataque").reason).toMatch(/^Formato escolhido pelo contra-ataque/);
  });

  it("pedido que a biblioteca não comporta fica no plano", () => {
    const plan = planFormat({ ...base, origin: "diario", media: photos(1) });
    expect(applyFormatChoice(plan, "reel", undefined, 1)).toBe(plan);
  });
});
