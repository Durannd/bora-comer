// F2a (QA L03/L16/L17): horário sugerido só com a casa aberta, antes do pico e nunca no passado.
import { describe, expect, it } from "vitest";
import { fitsOpeningHours, openingHoursFromFacts, parseOpeningHours } from "../convex/lib/openingHours";
import { suggestSlots } from "../convex/lib/postingTimes";
import { bestSlot, keepsSlot } from "../convex/lib/schedule";

const SEED = "Abre de terça a domingo, 18h às 23h30; sábado e domingo também no almoço (11h30 a 15h)";
const H = 3600000;
/** Horário de Brasília → ms UTC. 30/11/2026 é segunda-feira. */
const br = (day: number, hh: number, mm = 0) => Date.UTC(2026, 10, day, hh + 3, mm);
const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const label = (at: number) => {
  const d = new Date(at - 3 * H);
  return `${WEEK[d.getUTCDay()]} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

describe("parseOpeningHours", () => {
  it("lê o fato da demo: fecha segunda, almoço só sábado e domingo", () => {
    const h = parseOpeningHours(SEED)!;
    expect(h[1]).toBeUndefined();
    expect(h[2]).toEqual([{ open: 18 * 60, close: 23 * 60 + 30 }]);
    expect(h[6]).toEqual([
      { open: 11 * 60 + 30, close: 15 * 60 },
      { open: 18 * 60, close: 23 * 60 + 30 },
    ]);
    expect(h[0]).toHaveLength(2);
  });

  it("outros jeitos de escrever (meia-risca, hífen, dois-pontos, fechado)", () => {
    const a = parseOpeningHours("Seg a sex 11h-15h e 18h–23h. Fechado aos domingos")!;
    expect(a[1]).toEqual([
      { open: 660, close: 900 },
      { open: 1080, close: 1380 },
    ]);
    expect(a[0]).toBeUndefined();
    expect(a[6]).toBeUndefined();
    const b = parseOpeningHours("Todos os dias das 10:00 às 22:00")!;
    expect(Object.keys(b)).toHaveLength(7);
    expect(b[3]).toEqual([{ open: 600, close: 1320 }]);
    const c = parseOpeningHours("Quinta a sábado, 19h à 1h")!;
    expect(c[4]).toEqual([{ open: 1140, close: 1500 }]);
  });

  it("sem horário legível: null (sem filtro)", () => {
    expect(parseOpeningHours("Abrimos em 2019 no Mercês")).toBeNull();
    expect(openingHoursFromFacts(["Aceita Pix e cartão", SEED])).not.toBeNull();
    expect(openingHoursFromFacts(["Aceita Pix e cartão"])).toBeNull();
  });
});

describe("sugestão no horário da casa", () => {
  const hours = parseOpeningHours(SEED);

  it("segunda 10h30 (fechado) e terça 10h30 (só abre às 18h) não servem; terça 17h30 e sábado 10h30 sim", () => {
    expect(fitsOpeningHours(br(30, 10, 30), hours)).toBe(false);
    expect(fitsOpeningHours(br(1 + 30, 10, 30) - 0, hours)).toBe(false);
    expect(fitsOpeningHours(Date.UTC(2026, 11, 1, 13, 30), hours)).toBe(false); // ter 10h30
    expect(fitsOpeningHours(Date.UTC(2026, 11, 1, 20, 30), hours)).toBe(true); // ter 17h30
    expect(fitsOpeningHours(Date.UTC(2026, 11, 5, 13, 30), hours)).toBe(true); // sáb 10h30
  });

  it("hamburgueria na segunda de manhã: nada na segunda, a primeira é terça 17h30 (antes do pico)", () => {
    const slots = suggestSlots("hamburgueria", br(30, 8), { count: 3, hours });
    expect(slots.map((s) => label(s.at))).toEqual(["ter 17:30", "ter 20:00", "qua 17:30"]);
    // Sem o horário da casa (antes): segunda 10h30, "decisão do almoço".
    expect(label(suggestSlots("hamburgueria", br(30, 8), { count: 1 })[0].at)).toBe("seg 10:30");
  });

  it("nenhuma janela do nicho cabe: 1 h antes de abrir", () => {
    const night = parseOpeningHours("Abre só sexta, das 23h30 às 4h")!;
    const [slot] = suggestSlots("hamburgueria", br(30, 8), { count: 1, hours: night });
    expect(label(slot.at)).toBe("sex 22:30");
    expect(slot.reason).toMatch(/antes de abrir/);
  });

  it("bestSlot (dados próprios) também respeita a casa", () => {
    expect(label(bestSlot(br(30, 8), undefined, [], [10], true, hours))).not.toMatch(/^seg/);
    expect(fitsOpeningHours(bestSlot(br(30, 8), undefined, [], [], true, hours), hours)).toBe(true);
  });
});

describe("card e 'Quando publicar?' com o mesmo horário (L16/L17)", () => {
  const hours = parseOpeningHours(SEED);
  const now = br(30, 8);

  it("o horário do post vale se é futuro, com a casa aberta e sem colar em outro agendado", () => {
    const tue = Date.UTC(2026, 11, 1, 20, 30);
    expect(keepsSlot(tue, { now, hours })).toBe(true);
    expect(keepsSlot(tue, { now, hours, occupied: [tue + H], minGapMs: 3 * H })).toBe(false);
  });

  it("horário que já passou é recalculado; com a casa fechada também", () => {
    expect(keepsSlot(br(29, 11), { now, hours })).toBe(false);
    expect(keepsSlot(br(30, 10, 30) + 24 * H * 7, { now, hours })).toBe(false);
  });
});
