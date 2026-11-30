// F10 · N-10: pedido "pra sexta" sai na sexta.
import { describe, expect, it } from "vitest";
import { suggestSlots } from "../convex/lib/postingTimes";
import { bestSlot, nextWeekdayWindow, weekdayInText, weekdayLabel } from "../convex/lib/schedule";

// Segunda, 30/11/2026, 18h30 em Brasília.
const MONDAY = Date.UTC(2026, 10, 30, 21, 30);

describe("N-10: dia citado no pedido", () => {
  it("lê um dia só; faixa, vários dias e 'toda sexta' não contam", () => {
    expect(weekdayInText("carrossel do combo da casa com batata pra sexta")).toBe(5);
    expect(weekdayInText("promo de sábado à noite")).toBe(6);
    expect(weekdayInText("segunda a sexta tem almoço")).toBeNull();
    expect(weekdayInText("toda sexta tem rodízio")).toBeNull();
    expect(weekdayInText("post do smash")).toBeNull();
  });

  it("a janela é a próxima sexta, e o horário cai dentro dela", () => {
    expect(weekdayLabel(MONDAY)).toBe("segunda");
    const win = nextWeekdayWindow(MONDAY, 5);
    expect(weekdayLabel(win.start)).toBe("sexta");
    expect(weekdayLabel(win.end)).toBe("sexta");
    const slot = bestSlot(win.start - 3600000, win.end, [], [], true, null);
    expect(slot).toBeGreaterThanOrEqual(win.start);
    expect(slot).toBeLessThanOrEqual(win.end);
    expect(weekdayLabel(slot)).toBe("sexta");
    const niche = suggestSlots("hamburgueria", win.start - 3600000, { count: 1, deadline: win.end, horizonDays: 13 })[0];
    if (niche) expect(weekdayLabel(niche.at)).toBe("sexta");
  });

  it("hoje é o dia pedido: a janela é hoje", () => {
    const win = nextWeekdayWindow(MONDAY, 1);
    expect(win.start).toBeLessThanOrEqual(MONDAY);
    expect(win.end).toBeGreaterThan(MONDAY);
  });
});
