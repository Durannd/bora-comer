// P1 · "quando publicar?" em pt-BR: parser determinístico com o "agora" fixo (dom., 29/11/2026, 10:00 BRT).
import { describe, expect, it } from "vitest";
import { dayTimeBr, formatWhenBr, parseWhenPtBr, shortWhenBr, slotReason, whenRetryText } from "../convex/lib/schedule";

const NOW = Date.parse("2026-11-29T10:00:00-03:00"); // domingo
const at = (iso: string) => Date.parse(`${iso}:00-03:00`);

const cases: Array<[string, string]> = [
  ["hoje 19h", "2026-11-29T19:00"],
  ["hoje às 18:30", "2026-11-29T18:30"],
  ["amanhã às 12h", "2026-11-30T12:00"],
  ["amanha 9h", "2026-11-30T09:00"],
  ["depois de amanhã às 20h", "2026-12-01T20:00"],
  ["sexta à noite", "2026-12-04T19:00"],
  ["sexta-feira 18h", "2026-12-04T18:00"],
  ["sábado de manhã", "2026-12-05T09:00"],
  ["quarta à tarde", "2026-12-02T15:00"],
  ["segunda meio-dia", "2026-11-30T12:00"],
  ["domingo que vem 11h", "2026-12-06T11:00"],
  ["dia 3", "2026-12-03T18:00"],
  ["dia 30 às 19h", "2026-11-30T19:00"],
  ["3/12", "2026-12-03T18:00"],
  ["03/12 às 18h", "2026-12-03T18:00"],
  ["05/12 19:30", "2026-12-05T19:30"],
  ["18h", "2026-11-29T18:00"],
  ["18:30", "2026-11-29T18:30"],
  ["meio-dia", "2026-11-29T12:00"],
  ["meio dia e meia", "2026-11-29T12:30"],
  ["à noite", "2026-11-29T19:00"],
  ["de manhã", "2026-11-30T09:00"], // 9h de hoje já passou → amanhã
  ["à tarde", "2026-11-29T15:00"],
  ["às 7 da noite", "2026-11-29T19:00"],
  ["amanhã às 7", "2026-11-30T19:00"],
  ["9h", "2026-11-30T09:00"], // 9h já passou hoje → amanhã
  ["daqui a 2 horas", "2026-11-29T12:00"],
  ["em 30 min", "2026-11-29T10:30"],
  ["daqui a meia hora", "2026-11-29T10:30"],
  ["agenda pra sexta à noite", "2026-12-04T19:00"],
  ["quinta lá pelas oito da noite", "2026-12-03T20:00"],
  ["no fim de semana de tarde", "2026-12-05T15:00"],
];

describe("parseWhenPtBr", () => {
  it.each(cases)("%s → %s", (text, iso) => {
    expect(parseWhenPtBr(text, NOW)).toMatchObject({ kind: "at", at: at(iso) });
  });

  it("só o dia: usa a hora padrão (a do horário sugerido) e avisa que a hora não veio", () => {
    expect(parseWhenPtBr("amanhã", NOW, { defaultHour: 19 })).toEqual({ kind: "at", at: at("2026-11-30T19:00"), hasTime: false });
    expect(parseWhenPtBr("amanhã", NOW)).toMatchObject({ at: at("2026-11-30T18:00"), hasTime: false });
    expect(parseWhenPtBr("hoje 19h", NOW)).toMatchObject({ hasTime: true });
  });

  it("passado e longe demais são inválidos (com o motivo)", () => {
    expect(parseWhenPtBr("ontem", NOW)).toMatchObject({ kind: "invalido", reason: "passado" });
    expect(parseWhenPtBr("hoje às 8h", NOW)).toMatchObject({ kind: "invalido", reason: "passado" });
    expect(parseWhenPtBr("28/11 18h", NOW)).toMatchObject({ kind: "invalido", reason: "passado" });
    expect(parseWhenPtBr("15/03/2027", NOW)).toMatchObject({ kind: "invalido", reason: "longe" });
    expect(whenRetryText(parseWhenPtBr("ontem", NOW))).toMatch(/já passou/);
  });

  it("dia da semana de hoje com a hora já passada vai para a semana que vem", () => {
    expect(parseWhenPtBr("domingo 9h", NOW)).toMatchObject({ kind: "at", at: at("2026-12-06T09:00") });
    expect(parseWhenPtBr("domingo 20h", NOW)).toMatchObject({ kind: "at", at: at("2026-11-29T20:00") });
  });

  it("agora, sugerido e o que não é data", () => {
    for (const t of ["agora", "pode postar agora", "publica já", "agora mesmo"]) expect(parseWhenPtBr(t, NOW)).toEqual({ kind: "agora" });
    for (const t of ["sei lá, quando for melhor", "tanto faz", "no horário sugerido", "você escolhe"])
      expect(parseWhenPtBr(t, NOW)).toEqual({ kind: "sugerido" });
    expect(parseWhenPtBr("quantas avaliações eu tenho?", NOW)).toEqual({ kind: "nao_entendi", dateLike: false });
    expect(parseWhenPtBr("mais tarde, depois do jogo", NOW)).toEqual({ kind: "nao_entendi", dateLike: true });
    expect(parseWhenPtBr("no feriado", NOW)).toEqual({ kind: "nao_entendi", dateLike: true });
  });

  it("formata em pt-BR no fuso de Brasília", () => {
    expect(formatWhenBr(at("2026-12-04T19:00"))).toBe("sex., 04/12, 19:00");
    expect(shortWhenBr(at("2026-11-30T18:30"))).toBe("seg 18h30");
    expect(dayTimeBr(at("2026-12-03T17:30"))).toBe("qui., 17h30");
    expect(slotReason(at("2026-11-30T19:00"), [19])).toBe("seu público mais ativo");
    expect(slotReason(at("2026-11-30T18:00"), [])).toBe("pico antes do jantar");
  });
});
