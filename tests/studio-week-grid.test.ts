import { describe, expect, it } from "vitest";
import { brtParts, bucketWeek, weekStart } from "../components/studio/week-grid";

// Brasília é UTC-3 (sem horário de verão desde 2019).
const brt = (iso: string) => Date.parse(`${iso}-03:00`);

describe("grade da semana do Estúdio (fuso de Brasília)", () => {
  it("post às 23:30 de Brasília fica no dia de Brasília, não no dia UTC seguinte", () => {
    const ts = brt("2026-11-25T23:30:00"); // 02:30Z do dia 26
    expect(brtParts(ts)).toEqual({ key: "2026-11-25", hour: 23, minute: 30 });
    const days = bucketWeek([{ status: "agendado", scheduledFor: ts }], "2026-11-23");
    expect(days[2].key).toBe("2026-11-25");
    expect(days[2].items.map((i) => i.label)).toEqual(["23:30"]);
    expect(days[3].items).toHaveLength(0);
  });

  it("domingo à noite em Brasília ainda é a semana que começou na segunda anterior", () => {
    const sundayNight = brt("2026-11-29T22:00:00"); // já é segunda 01:00Z
    expect(weekStart(sundayNight)).toBe("2026-11-23");
    expect(weekStart(sundayNight, 1)).toBe("2026-11-30");
    expect(weekStart(sundayNight, -1)).toBe("2026-11-16");
  });

  it("publicado usa a hora em que saiu; ordena por horário e ignora outras semanas", () => {
    const days = bucketWeek(
      [
        { id: "tarde", status: "agendado", scheduledFor: brt("2026-11-24T18:00:00") },
        { id: "manha", status: "publicado", scheduledFor: brt("2026-11-20T09:00:00"), publishedAt: brt("2026-11-24T08:15:00") },
        { id: "fora", status: "agendado", scheduledFor: brt("2026-12-01T10:00:00") },
      ],
      "2026-11-23",
    );
    expect(days[1].items.map((i) => i.post.id)).toEqual(["manha", "tarde"]);
    expect(days.flatMap((d) => d.items)).toHaveLength(2);
  });
});
