// F2a (QA L19): a Agenda mostra os agendados e, separado, os sugeridos esperando o OK do dono.
import { describe, expect, it } from "vitest";
import { agendaWeek } from "../lib/agenda";

const br = (day: number, hh: number) => Date.UTC(2026, 10, day, hh + 3); // 30/11/2026 = segunda
const NOW = br(30, 9);

describe("agendaWeek", () => {
  it("15 esperando aprovação aparecem no dia/hora previstos; a semana não fica vazia", () => {
    const waiting = Array.from({ length: 15 }, (_, i) => ({ id: i, status: "aprovacao", scheduledFor: Date.UTC(2026, 11, 1 + (i % 5), 20) }));
    const posts = [...waiting, { id: 99, status: "agendado", scheduledFor: br(30, 20) }, { id: 98, status: "rejeitado", scheduledFor: br(30, 18) }];
    const w = agendaWeek(posts, "2026-11-30", NOW);
    expect(w.counts).toEqual({ scheduled: 1, waiting: 15 });
    expect(w.summary).toBe("1 agendado · 15 sugeridos esperando seu OK");
    expect(w.scheduled[0].items.map((x) => x.label)).toEqual(["20:00"]);
    expect(w.waiting.flatMap((d) => d.items)).toHaveLength(15);
  });

  it("sugestão que já passou não entra (o servidor recalcula); semana vazia diz 'Nada nesta semana'", () => {
    const w = agendaWeek([{ status: "aprovacao", scheduledFor: br(29, 11) }], "2026-11-30", NOW);
    expect(w.counts.waiting).toBe(0);
    expect(w.summary).toBe("Nada nesta semana");
  });
});
