// Cadastro do negócio (QA N05/N06): o horário escolhido na tela vira um "fato" que o parser da Nina lê de volta igual.
import { describe, expect, it } from "vitest";
import { openingHoursFromFacts, parseOpeningHours, type OpeningHours } from "../convex/lib/openingHours";
import {
  formatOpeningHours,
  hhmmToMinutes,
  hoursFormFrom,
  hoursPayload,
  minutesToHHMM,
  normalizeRange,
  openingHoursFromGoogle,
} from "../convex/lib/openingHoursText";
import { mapsLinkOf } from "../convex/lib/mapsLink";

const roundTrip = (h: OpeningHours) => {
  const text = formatOpeningHours(h);
  expect(text).not.toBeNull();
  expect(text!.length).toBeLessThanOrEqual(240);
  expect(openingHoursFromFacts([text!])).toEqual(h);
  return text!;
};

describe("formatOpeningHours: ida e volta pelo parser", () => {
  it("terça a domingo à noite, segunda fechado", () => {
    const night = [{ open: 18 * 60, close: 23 * 60 + 30 }];
    const text = roundTrip({ 2: night, 3: night, 4: night, 5: night, 6: night, 0: night });
    expect(text).toBe("Horário de funcionamento: terça a domingo, 18h às 23h30; fechado segunda");
  });

  it("almoço e jantar em dias úteis, sábado até depois da meia-noite", () => {
    const week = [
      { open: 11 * 60, close: 15 * 60 },
      { open: 18 * 60, close: 23 * 60 },
    ];
    roundTrip({ 1: week, 2: week, 3: week, 4: week, 5: week, 6: [{ open: 18 * 60, close: 26 * 60 }] });
  });

  it("todos os dias, fecha à meia-noite", () => {
    const d = [{ open: 10 * 60, close: 1440 }];
    const text = roundTrip({ 0: d, 1: d, 2: d, 3: d, 4: d, 5: d, 6: d });
    expect(text).toBe("Horário de funcionamento: todos os dias, 10h às 0h");
  });

  it("dias soltos e horários diferentes em cada dia", () => {
    roundTrip({
      1: [{ open: 9 * 60, close: 12 * 60 }, { open: 13 * 60 + 30, close: 18 * 60 }],
      2: [{ open: 9 * 60 + 15, close: 12 * 60 + 45 }, { open: 14 * 60, close: 19 * 60 + 30 }],
      3: [{ open: 8 * 60, close: 11 * 60 }, { open: 15 * 60, close: 20 * 60 + 15 }],
      4: [{ open: 7 * 60 + 30, close: 11 * 60 + 30 }, { open: 16 * 60, close: 21 * 60 }],
      5: [{ open: 10 * 60, close: 13 * 60 }, { open: 17 * 60 + 45, close: 23 * 60 + 15 }],
      6: [{ open: 9 * 60, close: 14 * 60 }, { open: 18 * 60, close: 25 * 60 }],
      0: [{ open: 11 * 60 + 30, close: 15 * 60 + 30 }, { open: 18 * 60 + 30, close: 22 * 60 + 30 }],
    });
  });

  it("nenhum dia aberto: sem fato", () => {
    expect(formatOpeningHours({})).toBeNull();
  });
});

describe("helpers de hora", () => {
  it("converte HH:MM e vira a noite quando fecha antes de abrir", () => {
    expect(hhmmToMinutes("18:30")).toBe(1110);
    expect(hhmmToMinutes("25:00")).toBeNull();
    expect(minutesToHHMM(26 * 60)).toBe("02:00");
    expect(normalizeRange(18 * 60, 2 * 60)).toEqual({ open: 1080, close: 1560 });
  });
});

describe("openingHoursFromGoogle", () => {
  it("lê os períodos do Places, inclusive o que fecha no dia seguinte", () => {
    const h = openingHoursFromGoogle([
      { open: { day: 5, hour: 18, minute: 0 }, close: { day: 6, hour: 1, minute: 0 } },
      { open: { day: 2, hour: 11, minute: 30 }, close: { day: 2, hour: 15, minute: 0 } },
    ]);
    expect(h).toEqual({ 5: [{ open: 1080, close: 1500 }], 2: [{ open: 690, close: 900 }] });
    expect(parseOpeningHours(formatOpeningHours(h!)!)).toEqual(h);
  });

  it("período sem fechamento é 24 horas", () => {
    const h = openingHoursFromGoogle([{ open: { day: 0, hour: 0, minute: 0 } }]);
    expect(h?.[3]).toEqual([{ open: 0, close: 1440 }]);
    expect(openingHoursFromFacts([formatOpeningHours(h!)!])).toEqual(h);
  });
});

describe("formulário da tela", () => {
  it("24 horas do Google passa pelo formulário sem sumir", () => {
    const payload = hoursPayload(hoursFormFrom([{ day: 3, open: 0, close: 1440 }]));
    expect(payload).toEqual([{ day: 3, open: 0, close: 0 }]);
    const h = { 3: payload.map((r) => normalizeRange(r.open, r.close)) };
    expect(openingHoursFromFacts([formatOpeningHours(h)!])).toEqual({ 3: [{ open: 0, close: 1440 }] });
  });

  it("dia fechado não vai; turno que vira a noite vai como digitado", () => {
    const form = hoursFormFrom([{ day: 5, open: 18 * 60, close: 26 * 60 }]);
    expect(form[1].open).toBe(false);
    expect(hoursPayload(form)).toEqual([{ day: 5, open: 1080, close: 120 }]);
  });
});

describe("mapsLinkOf", () => {
  it("aceita só links do Google Maps", () => {
    expect(mapsLinkOf("https://maps.app.goo.gl/abc123")).toBe("https://maps.app.goo.gl/abc123");
    expect(mapsLinkOf(" https://www.google.com/maps/place/Bora+Comer ")).toBe("https://www.google.com/maps/place/Bora+Comer");
    expect(mapsLinkOf("https://g.page/r/xyz")).toBe("https://g.page/r/xyz");
    expect(mapsLinkOf("https://google.com.evil.com/maps")).toBeNull();
    expect(mapsLinkOf("javascript:alert(1)")).toBeNull();
    expect(mapsLinkOf("http://maps.app.goo.gl/abc")).toBe("https://maps.app.goo.gl/abc");
  });
});
