// F5: ritmo de publicação (3 h entre posts, 3 por dia), horário sugerido sem colisão e título repetido em 48 h.
import { describe, expect, it } from "vitest";
import { duplicateTitleOf, nextPacedTime, paceProblem, paceWarning, takenTimes } from "../convex/lib/publishPace";

const H = 3600000;
/** Horário de Brasília em 29/11/2026 (domingo). */
const br = (day: number, hh: number, mm = 0) => Date.UTC(2026, 10, day, hh + 3, mm);

describe("ritmo", () => {
  it("o domingo de 15 posts: o 2º a menos de 3 h vai para 3 h depois do anterior", () => {
    const taken = [br(29, 18, 34)];
    expect(paceProblem(br(29, 19, 25), taken)).toEqual({ kind: "intervalo", near: br(29, 18, 34) });
    expect(nextPacedTime(br(29, 19, 25), taken)).toBe(br(29, 21, 34));
  });

  it("dia com 3 publicados: vai para o dia seguinte, no mesmo horário", () => {
    const taken = [br(29, 10), br(29, 14), br(29, 18)];
    expect(paceProblem(br(29, 22), taken)).toEqual({ kind: "teto", count: 3 });
    expect(nextPacedTime(br(29, 22), taken)).toBe(br(30, 22));
  });

  it("o dia vira à meia-noite de Brasília, não à de UTC", () => {
    // 22h de Brasília já é dia seguinte em UTC: os 3 da tarde ainda contam para o mesmo dia.
    const taken = [br(29, 9), br(29, 13), br(29, 17)];
    expect(paceProblem(br(29, 22), taken)?.kind).toBe("teto");
    expect(paceProblem(br(30, 9), taken)).toBeUndefined();
  });

  it("respeita o horário da casa", () => {
    const isOpen = (t: number) => new Date(t - 3 * H).getUTCHours() >= 11 && new Date(t - 3 * H).getUTCHours() < 23;
    expect(nextPacedTime(br(29, 21, 30), [br(29, 21)], { isOpen })).toBe(br(30, 11));
  });

  it("sugeridos na fila disputam o horário, mas não enchem o dia", () => {
    const queue = [br(29, 10), br(29, 14), br(29, 18)];
    expect(paceProblem(br(29, 22), queue, [])).toBeUndefined();
    expect(paceProblem(br(29, 18), queue, [])?.kind).toBe("intervalo");
  });

  it("aviso do Publicar agora", () => {
    expect(paceWarning(br(29, 20), [br(29, 19, 59)])).toContain("19:59");
    expect(paceWarning(br(29, 23), [br(29, 9), br(29, 13), br(29, 17)])).toContain("3 posts");
    expect(paceWarning(br(29, 23), [br(29, 9)])).toBeUndefined();
  });
});

describe("horário ocupado", () => {
  const posts = [
    { _id: "a", status: "publicado", title: "A", scheduledFor: br(29, 18), publishedAt: br(29, 19) },
    { _id: "b", status: "agendado", title: "B", scheduledFor: br(30, 18) },
    { _id: "c", status: "aprovacao", title: "C", scheduledFor: br(31, 18) },
    { _id: "d", status: "rejeitado", title: "D", scheduledFor: br(31, 20) },
    { _id: "e", status: "publicando", title: "E", scheduledFor: br(29, 23) },
  ];
  it("publicado conta quando saiu; fila só com queue; rejeitado e o próprio post não contam", () => {
    expect(takenTimes(posts, "e")).toEqual([br(29, 19)]);
    expect(takenTimes(posts, "x", { queue: true }).sort()).toEqual([br(29, 19), br(29, 23), br(30, 18), br(31, 18)].sort());
  });
  it("dois sugeridos nunca no mesmo horário (qui 18:00 duas vezes)", () => {
    expect(nextPacedTime(br(31, 18), takenTimes(posts, "x", { queue: true }))).toBe(br(31, 21));
  });
});

describe("título repetido em 48 h", () => {
  const now = br(30, 12);
  const posts = [
    { _id: "p1", status: "publicado", title: "O favorito do Mercês", scheduledFor: br(29, 19, 59), publishedAt: br(29, 19, 59) },
    { _id: "p2", status: "publicado", title: "Seu pequeno luxo de sábado", scheduledFor: br(27, 10), publishedAt: br(27, 10) },
    { _id: "p3", status: "aprovacao", title: "Terça do smash", scheduledFor: br(30, 18) },
  ];
  it("pega o igual (sem acento/pontuação) publicado há menos de 48 h", () => {
    expect(duplicateTitleOf({ _id: "n", title: "O favorito do Merces!" }, posts, now)?._id).toBe("p1");
  });
  it("mais velho que 48 h, não publicado ou ele mesmo: passa", () => {
    expect(duplicateTitleOf({ _id: "n", title: "Seu pequeno luxo de sábado" }, posts, now)).toBeUndefined();
    expect(duplicateTitleOf({ _id: "n", title: "Terça do smash" }, posts, now)).toBeUndefined();
    expect(duplicateTitleOf({ _id: "p1", title: "O favorito do Mercês" }, posts, now)).toBeUndefined();
  });
});
