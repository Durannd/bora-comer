// Ordem de serviço (item 4): medição antes × depois, transições por papel, prazo e texto do WhatsApp.
import { describe, expect, it } from "vitest";
import { accusatoryTerms } from "../convex/lib/guards";
import {
  canTransition,
  deriveTheme,
  dueFromLabel,
  shareText,
  shortDate,
  summaryText,
  verdict,
  windowStats,
  type Role,
  type SignalForStats,
  type WorkOrderStatus,
} from "../convex/lib/workOrders";

const DAY = 86400000;
// Sexta, 27/11/2026, 15h em Brasília (18h UTC).
const NOW = Date.UTC(2026, 10, 27, 18, 0, 0);

const sig = (
  daysAgo: number,
  theme: string | null,
  sentiment: "positivo" | "negativo" | "neutro",
  extra: Partial<SignalForStats> = {},
) => ({
  analyzed: true,
  kind: "review",
  date: NOW - daysAgo * DAY,
  sentiment,
  themes: theme ? [theme] : ["geral"],
  ...extra,
});

describe("windowStats", () => {
  const signals: SignalForStats[] = [
    sig(2, "embalagem", "negativo"),
    sig(3, "embalagem", "positivo"),
    sig(4, "sabor", "positivo"),
    sig(5, "embalagem", "negativo", { competitorId: "c1" }), // concorrente: fora
    sig(6, "embalagem", "negativo", { analyzed: false }), // não analisada: fora
    sig(7, "embalagem", "negativo", { kind: "comment" }), // comentário: fora
    sig(20, "embalagem", "negativo"), // fora da janela
    sig(1, "sabor", "positivo", { collectedVia: "seed" }),
  ];
  it("conta só avaliações próprias analisadas na janela", () => {
    const w = windowStats(signals, NOW - 10 * DAY, NOW, "embalagem");
    expect(w).toMatchObject({ reviews: 4, mentions: 2, complaints: 1, includesExamples: true });
  });
});

describe("verdict + summaryText", () => {
  it("critério 5: 6/14 → 1/9 melhorou, com o texto certo", () => {
    const before = { reviews: 14, mentions: 8, complaints: 6 };
    const after = { reviews: 9, mentions: 3, complaints: 1 };
    const v = verdict(before, after, "embalagem");
    expect(v).toBe("melhorou");
    const text = summaryText("embalagem", before, after, v);
    expect(text).toBe("Reclamações de embalagem: 6 de 14 (43%) antes → 1 de 9 (11%) depois da mudança.");
    expect(text).not.toMatch(/por causa/);
    expect(accusatoryTerms(text)).toEqual([]);
  });

  it("piorou, igual e poucos dados", () => {
    expect(verdict({ reviews: 10, mentions: 4, complaints: 2 }, { reviews: 10, mentions: 5, complaints: 4 })).toBe("piorou");
    expect(verdict({ reviews: 10, mentions: 4, complaints: 3 }, { reviews: 10, mentions: 4, complaints: 3 })).toBe("igual");
    expect(verdict({ reviews: 14, mentions: 8, complaints: 6 }, { reviews: 3, mentions: 1, complaints: 0 })).toBe("poucos_dados");
    expect(verdict({ reviews: 14, mentions: 2, complaints: 2 }, { reviews: 9, mentions: 1, complaints: 0 })).toBe("poucos_dados");
    expect(verdict({ reviews: 14, mentions: 8, complaints: 6 }, { reviews: 9, mentions: 1, complaints: 1 }, "geral")).toBe("poucos_dados");
  });

  it("normaliza por volume: menos pedidos não é melhora", () => {
    // 4 de 10 → 2 de 5: mesma taxa (40%), só caiu o volume.
    expect(verdict({ reviews: 10, mentions: 5, complaints: 4 }, { reviews: 5, mentions: 3, complaints: 2 })).toBe("igual");
    // Queda relativa grande mas só 1 reclamação a menos no volume do antes: não basta.
    expect(verdict({ reviews: 5, mentions: 3, complaints: 1 }, { reviews: 50, mentions: 3, complaints: 0 })).toBe("igual");
  });

  it("poucos dados explica e avisa o reagendamento", () => {
    const text = summaryText(
      "embalagem",
      { reviews: 14, mentions: 8, complaints: 6 },
      { reviews: 3, mentions: 1, complaints: 0 },
      "poucos_dados",
      7,
    );
    expect(text).toBe("Só 3 avaliações desde a mudança (1 sobre embalagem): pouco para comparar. Reavaliamos de novo em 7 dias.");
  });
});

describe("canTransition (papel × status)", () => {
  const all: WorkOrderStatus[] = ["aberta", "em_andamento", "feita", "verificada"];
  it("critério 3: aberta → verificada e equipe → verificada dão erro", () => {
    expect(canTransition("dono", "aberta", "verificada", false).ok).toBe(false);
    expect(canTransition("equipe", "feita", "verificada", false).ok).toBe(false);
    expect(canTransition("dono", "feita", "verificada", false).ok).toBe(true);
  });
  it("convidado só opera na demo (onde faz o papel do dono)", () => {
    expect(canTransition("convidado", "feita", "verificada", true).ok).toBe(true);
    expect(canTransition("convidado", "aberta", "feita", false).ok).toBe(false);
  });
  it("matriz de transições", () => {
    const allowed = new Set([
      "aberta>em_andamento",
      "aberta>feita",
      "em_andamento>aberta",
      "em_andamento>feita",
      "feita>em_andamento",
      "feita>verificada",
    ]);
    for (const role of ["dono", "equipe"] as Role[])
      for (const from of all)
        for (const to of all) {
          const ok = canTransition(role, from, to, false).ok;
          const expected = allowed.has(`${from}>${to}`) && !(to === "verificada" && role !== "dono");
          expect(ok, `${role} ${from}→${to}`).toBe(expected);
        }
  });
});

describe("shareText", () => {
  const wo = {
    number: 12,
    title: "Trocar a embalagem da batata (chega murcha no delivery)",
    detail: "Testar embalagem com respiro.",
    why: "6 de 14 avaliações sobre embalagem são reclamações",
    owner: "cozinha" as const,
    shift: "jantar" as const,
    dueAt: Date.UTC(2026, 11, 4, 23, 0, 0),
    steps: [{ text: "Comprar a embalagem nova" }, { text: "Avisar a equipe do jantar" }],
    evidence: [{ source: "ifood", rating: 2, excerpt: "Batata chegou mole e fria, o hambúrguer estava bom. Embalagem precisa melhorar." }],
  };
  it("critério 7: sem nome de cliente e até 1.000 caracteres", () => {
    const text = shareText(wo);
    expect(text.startsWith("*OS #12 · Produção/operação · Turno da noite · até sex 04/12*")).toBe(true);
    expect(text).toContain("Por quê: 6 de 14");
    expect(text).toContain("Ao terminar, avise o dono.");
    expect(text).not.toContain("Ana P.");
    const long = shareText({ ...wo, detail: "x".repeat(5000), steps: Array.from({ length: 20 }, () => ({ text: "y".repeat(200) })) });
    expect(long.length).toBeLessThanOrEqual(1000);
  });
});

describe("deriveTheme e dueFromLabel", () => {
  it("moda dos temas da evidência; senão o título; senão geral", () => {
    expect(deriveTheme([["embalagem", "entrega"], ["embalagem"], ["geral"]])).toBe("embalagem");
    expect(deriveTheme([], "Atacar: Reclamações recorrentes de embalagem")).toBe("embalagem");
    expect(deriveTheme([], "Trocar o fornecedor de pão")).toBe("geral");
  });

  it("prazos numa sexta 27/11", () => {
    expect(shortDate(dueFromLabel("hoje", NOW))).toBe("sex 27/11");
    expect(shortDate(dueFromLabel("até sexta", NOW))).toBe("sex 27/11");
    expect(shortDate(dueFromLabel("esta semana", NOW))).toBe("dom 29/11");
    expect(shortDate(dueFromLabel("amanhã", NOW))).toBe("sáb 28/11");
    expect(shortDate(dueFromLabel("até terça", NOW))).toBe("ter 01/12");
    expect(shortDate(dueFromLabel("05/12", NOW))).toBe("sáb 05/12");
    expect(shortDate(dueFromLabel("quando der", NOW))).toBe("sex 04/12");
  });
});
