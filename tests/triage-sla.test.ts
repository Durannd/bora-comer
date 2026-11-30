// Triagem (mesma regra no servidor e no cliente), SLA "tempo até aprovar" e a seleção do lote de elogios.
import { describe, expect, it } from "vitest";
import { isPraise as isPraiseClient, signalUrgency as urgencyClient } from "../lib/agents";
import {
  firstSeenAt,
  formatHours,
  isOverdue,
  isPraise,
  median,
  overdueLabel,
  selectBatch,
  signalUrgency,
  slaHoursFor,
  slaStats,
} from "../convex/lib/triage";

const H = 3600000;
const NOW = Date.UTC(2026, 10, 30, 18);

const sig = (over: Record<string, unknown> = {}) => ({
  source: "google",
  kind: "review",
  text: "Muito bom!",
  rating: 5,
  sentiment: "positivo",
  date: NOW - 2 * H,
  _creationTime: NOW - 2 * H,
  collectedVia: "google_places_api",
  ...over,
});

describe("triagem", () => {
  it("regressão: mesmos casos de antes, e o cliente reexporta a mesma função", () => {
    expect(signalUrgency(sig({ rating: 1 }))).toBe(0);
    expect(signalUrgency(sig({ source: "reclameaqui" }))).toBe(0);
    expect(signalUrgency(sig({ themes: ["cobranca"], rating: 4, sentiment: "neutro" }))).toBe(1);
    expect(signalUrgency(sig({ kind: "comment", text: "Abre domingo?" }))).toBe(2);
    expect(signalUrgency(sig({ rating: 3, sentiment: "negativo" }))).toBe(3);
    expect(signalUrgency(sig({ rating: 4, sentiment: "neutro" }))).toBe(4);
    expect(isPraise(sig())).toBe(true);
    expect(isPraise(sig({ kind: "comment", text: "Lindo! Tem vegano?" }))).toBe(false);
    expect(isPraiseClient).toBe(isPraise);
    expect(urgencyClient).toBe(signalUrgency);
  });
  it("prazo por tipo", () => {
    expect(slaHoursFor(sig({ rating: 1 }))).toBe(24);
    expect(slaHoursFor(sig({ themes: ["cobranca"], rating: 4, sentiment: "neutro" }))).toBe(24);
    expect(slaHoursFor(sig({ rating: 3, sentiment: "negativo" }))).toBe(24);
    expect(slaHoursFor(sig({ kind: "comment", text: "Abre domingo?" }))).toBe(48);
    expect(slaHoursFor(sig({ rating: 4, sentiment: "neutro" }))).toBe(48);
    expect(slaHoursFor(sig())).toBe(72);
  });
});

describe("firstSeenAt e atraso", () => {
  it("seed e importado usam max(data, chegada): um prazo só para todos (L05)", () => {
    expect(firstSeenAt({ date: NOW - 100 * H, _creationTime: NOW, collectedVia: "seed" })).toBe(NOW);
    expect(firstSeenAt({ date: NOW - 100 * 24 * H, _creationTime: NOW - H, collectedVia: "apify:ifood" })).toBe(NOW - H);
  });
  it("negativa pendente há 30 h está atrasada; elogio de 30 h não", () => {
    const old = { date: NOW - 30 * H, _creationTime: NOW - 30 * H };
    expect(isOverdue(sig({ ...old, rating: 1, sentiment: "negativo" }), NOW)).toBe(true);
    expect(isOverdue(sig(old), NOW)).toBe(false);
    expect(isOverdue(sig({ ...old, rating: 1, replyStatus: "aprovada" }), NOW)).toBe(false);
    expect(isOverdue(sig({ ...old, rating: 1, competitorId: "c" }), NOW)).toBe(false);
  });
  it("rótulo do atraso", () => {
    expect(overdueLabel(50)).toBe("atrasada · 2 dias");
    expect(overdueLabel(5.5)).toBe("atrasada · 5 h");
  });
});

describe("slaStats", () => {
  it("1 h, 3 h e 30 h: mediana 3 h e 67% em até 24 h", () => {
    const rows = [1, 3, 30].map((h) => sig({ date: NOW - 40 * H, _creationTime: NOW - 40 * H, approvedAt: NOW - 40 * H + h * H }));
    const s = slaStats(rows, NOW, 30);
    expect(s.current.count).toBe(3);
    expect(s.current.medianHours).toBe(3);
    expect(Math.round(s.current.within24! * 100)).toBe(67);
    expect(s.previous.count).toBe(0);
  });
  it("sem approvedAt fica fora (aprovação antiga) e janela anterior compara", () => {
    const rows = [
      sig({ replyStatus: "aprovada" }), // antiga, sem approvedAt
      sig({ date: NOW - 40 * 24 * H, _creationTime: NOW - 40 * 24 * H, approvedAt: NOW - 40 * 24 * H + 10 * H }),
    ];
    const s = slaStats(rows, NOW, 30);
    expect(s.current.count).toBe(0);
    expect(s.current.medianHours).toBeNull();
    expect(s.previous.medianHours).toBe(10);
    expect(s.measuringSince).toBe(NOW - 40 * 24 * H + 10 * H);
  });
  it("mediana com par e ímpar", () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
  });
  it("formatHours", () => {
    expect(formatHours(3 + 40 / 60)).toBe("3 h 40");
    expect(formatHours(0.75)).toBe("45 min");
    expect(formatHours(52)).toBe("2 d 4 h");
    expect(formatHours(null)).toBe("—");
  });
});

describe("selectBatch", () => {
  const row = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    signal: { _id: id, businessId: "b1", replyDraft: "Obrigado pela visita!", replyStatus: "rascunho", ...sig(over) } as ReturnType<typeof sig> & {
      _id: string;
      businessId: string;
      replyDraft?: string;
      replyStatus?: string;
    },
  });
  it("aprova elogios e pula o resto com o motivo", () => {
    const { approve, skipped } = selectBatch(
      [
        row("ok"),
        row("neg", { rating: 1, sentiment: "negativo" }),
        row("conc", { competitorId: "c1" }),
        row("outro", { businessId: "b2" }),
        { id: "sumiu", signal: null },
        row("feita", { replyStatus: "aprovada" }),
        row("vazio", { replyDraft: "" }),
        row("promo", { replyDraft: "Volte e ganhe 10% de desconto!" }),
        row("pergunta", { kind: "comment", text: "Lindo! Abre domingo?" }),
        row("ok"), // repetido
      ],
      { businessId: "b1", profileText: "" },
    );
    expect(approve.map((s) => s._id)).toEqual(["ok"]);
    expect(Object.fromEntries(skipped.map((s) => [s.id, s.reason]))).toEqual({
      neg: "não é elogio",
      conc: "concorrente",
      outro: "não encontrado",
      sumiu: "não encontrado",
      feita: "já aprovada",
      vazio: "sem rascunho",
      promo: expect.stringMatching(/^promessa inventada/),
      pergunta: "não é elogio",
    });
  });
  it("respeita o filtro de canal", () => {
    const { approve, skipped } = selectBatch([row("g"), row("i", { source: "ifood" })], { businessId: "b1", profileText: "", source: "google" });
    expect(approve.map((s) => s._id)).toEqual(["g"]);
    expect(skipped).toEqual([{ id: "i", reason: "fora do filtro" }]);
  });
});
