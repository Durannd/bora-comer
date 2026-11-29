import { describe, expect, it } from "vitest";
import {
  NICHE_TIMES,
  SOURCES,
  hasOwnHourData,
  nicheCategory,
  postingPlan,
  slotLabel,
  suggestSlots,
  type NicheCategory,
} from "../convex/lib/postingTimes";

// Horário de Brasília = UTC-3.
const br = (y: number, mo: number, d: number, h: number, mi = 0) => Date.UTC(y, mo - 1, d, h + 3, mi);
const SUNDAY_22H = br(2026, 11, 29, 22); // domingo
const MONDAY_8H = br(2026, 11, 30, 8); // segunda

describe("nicheCategory", () => {
  const cases: Array<[string, NicheCategory]> = [
    ["Hamburgueria artesanal", "hamburgueria"],
    ["Smash burger delivery", "hamburgueria"],
    ["Lanchonete da Praça", "hamburgueria"],
    ["Restaurante self-service", "restaurante"],
    ["Marmitaria caseira", "restaurante"],
    ["Pizzaria delivery", "pizzaria"],
    ["Padaria e confeitaria", "padaria_cafe"],
    ["Café & Bistrô", "padaria_cafe"],
    ["Bar do Zé", "bar"],
    ["Boteco e petiscaria", "bar"],
    ["Barbearia do Zé", "salao_barbearia"],
    ["Salão de beleza", "salao_barbearia"],
    ["Doceria gourmet", "doceria"],
    ["Bolos caseiros da Vó", "doceria"],
    ["Açaí e sorvetes", "acai_sorveteria"],
    ["Supermercado do bairro", "mercado"],
    ["Hortifruti", "mercado"],
    ["Clínica de estética", "estetica"],
    ["Estúdio de pilates", "academia"],
    ["Academia 24h", "academia"],
    ["Pet shop e banho e tosa", "pet_shop"],
    ["Clínica veterinária", "pet_shop"],
    ["Loja de roupas femininas", "moda"],
    ["Ótica Visão", "otica"],
    ["Drogaria São João", "farmacia"],
    ["Oficina mecânica", "oficina"],
    ["Estética automotiva", "oficina"],
    ["Papelaria e presentes", "papelaria"],
    ["Floricultura", "floricultura"],
    ["Consultório odontológico", "saude"],
  ];
  it.each(cases)("%s → %s", (text, expected) => expect(nicheCategory(text)).toBe(expected));

  it("cai no comércio local sem pista", () => {
    expect(nicheCategory("")).toBe("comercio_local");
    expect(nicheCategory(undefined)).toBe("comercio_local");
    expect(nicheCategory("Loja de cosméticos")).toBe("comercio_local");
  });
});

describe("NICHE_TIMES", () => {
  it("cada nicho tem 2–3 janelas por dia, uma melhor, e só fontes cadastradas", () => {
    for (const [category, profile] of Object.entries(NICHE_TIMES)) {
      for (let day = 0; day < 7; day++) {
        const wins = profile.windows.filter((w) => w.days.includes(day));
        expect(wins.length, `${category} dia ${day}`).toBeGreaterThanOrEqual(2);
        expect(wins.length, `${category} dia ${day}`).toBeLessThanOrEqual(3);
        expect(wins.filter((w) => w.best).length, `${category} dia ${day}`).toBe(1);
      }
      expect(profile.sources.length).toBeGreaterThan(0);
      for (const s of profile.sources) expect(SOURCES[s], s).toBeTruthy();
    }
  });
});

describe("suggestSlots", () => {
  it("domingo à noite: as próximas são de amanhã, com o motivo do nicho", () => {
    const slots = suggestSlots("Hamburgueria artesanal", SUNDAY_22H);
    expect(slots.map((s) => s.label)).toEqual(["amanhã 10h30", "amanhã 17h30", "amanhã 20h"]);
    expect(slots[1].reason).toBe("melhor horário para hamburguerias: decisão do jantar");
    expect(slots[1].best).toBe(true);
    expect(slots[0].at).toBe(br(2026, 11, 30, 10, 30));
    expect(slots.every((s) => s.source === "nicho" && s.evidence === "nicho")).toBe(true);
  });

  it("segunda de manhã: começa hoje", () => {
    const slots = suggestSlots("Restaurante", MONDAY_8H);
    expect(slots.map((s) => s.label)).toEqual(["hoje 10h30", "hoje 17h30", "hoje 20h"]);
  });

  it("a 10 min de uma janela, pula para a próxima (mínimo de 30 min)", () => {
    const slots = suggestSlots("hamburgueria", br(2026, 11, 30, 17, 20));
    expect(slots.map((s) => s.label)).toEqual(["hoje 20h", "amanhã 10h30", "amanhã 17h30"]);
  });

  it("exatamente 30 min antes ainda vale", () => {
    expect(suggestSlots("hamburgueria", br(2026, 11, 30, 17, 0))[0].label).toBe("hoje 17h30");
  });

  it("respeita ocupados e prazo", () => {
    const occupied = [br(2026, 11, 30, 18)];
    const slots = suggestSlots("hamburgueria", MONDAY_8H, { occupied, minGapMs: 3 * 3600000, deadline: br(2026, 12, 1, 12) });
    expect(slots.map((s) => s.label)).toEqual(["hoje 10h30", "amanhã 10h30"]);
  });

  it("nicho desconhecido usa o comércio local e avisa que a evidência é geral", () => {
    const slots = suggestSlots("Loja de cosméticos", MONDAY_8H);
    expect(slots[0].label).toBe("hoje 12h");
    expect(slots[0].reason).toContain("o comércio local");
    expect(slots[0].evidence).toBe("geral");
  });

  it("rótulo com dia da semana e data", () => {
    expect(slotLabel(br(2026, 12, 2, 11), MONDAY_8H)).toBe("quarta 11h");
    expect(slotLabel(br(2026, 12, 10, 11), MONDAY_8H)).toBe("10/12 11h");
  });
});

describe("postingPlan", () => {
  it("com volume próprio, usa as horas da página", () => {
    expect(hasOwnHourData([19], 5)).toBe(false);
    const plan = postingPlan({ niche: "pizzaria", now: MONDAY_8H, preferredHours: [19, 12], mediaAnalyzed: 20 });
    expect(plan.source).toBe("perfil");
    expect(plan.slots.map((s) => s.label)).toEqual(["hoje 12h", "hoje 19h", "amanhã 12h"]);
    expect(plan.slots[0].reason).toContain("público mais ativo na sua página");
  });

  it("sem volume, cai na tabela do nicho", () => {
    const plan = postingPlan({ niche: "pizzaria", now: MONDAY_8H, preferredHours: [19], mediaAnalyzed: 4 });
    expect(plan.source).toBe("nicho");
    expect(plan.slots[0].label).toBe("hoje 17h30");
  });
});
