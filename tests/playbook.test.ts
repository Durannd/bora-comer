import { describe, expect, it } from "vitest";
import { learnings, type Metrics, type PostFeatures } from "../convex/lib/learning";
import {
  goalFromText,
  PRINCIPLES,
  playbookBlock,
  principleById,
  selectPrinciples,
  validPrincipleIds,
} from "../convex/lib/playbook";

describe("playbook: catálogo", () => {
  it("tem ids únicos e entradas curtas", () => {
    expect(PRINCIPLES.length).toBeGreaterThanOrEqual(25);
    // O catálogo total é multivertical; a seleção filtra antes de entrar no prompt.
    expect(PRINCIPLES.length).toBeLessThanOrEqual(50);
    expect(new Set(PRINCIPLES.map((p) => p.id)).size).toBe(PRINCIPLES.length);
    for (const p of PRINCIPLES) {
      expect(p.comoAplicar.length).toBeLessThanOrEqual(130);
      expect(p.evitar.length).toBeGreaterThan(0);
      expect(principleById(p.id)).toBe(p);
    }
  });
});

describe("playbook: seleção", () => {
  it("é determinística e respeita o formato", () => {
    const opts = { format: "reel" as const, goal: "pedido" as const, trendKind: "clima", max: 6 };
    const a = selectPrinciples(opts).map((p) => p.id);
    const b = selectPrinciples(opts).map((p) => p.id);
    expect(a).toEqual(b);
    expect(a).toHaveLength(6);
    for (const id of a) {
      const f = principleById(id)!.formatos;
      expect(f.length === 0 || f.includes("reel")).toBe(true);
    }
    expect(a).toContain("gancho_1_5s");
    expect(a).toContain("vapor_queijo");
  });

  it("carrossel puxa a estrutura de carrossel; plano foca reputação", () => {
    expect(selectPrinciples({ format: "carrossel", goal: "alcance" }).map((p) => p.id)).toContain("carrossel_estrutura");
    const plano = selectPrinciples({
      format: "plano",
      goal: "reputacao",
      insightKind: "gap",
      focus: ["reputacao_resposta", "horario_frequencia", "cta"],
      max: 5,
    }).map((p) => p.id);
    expect(plano[0]).toBe("responder_avaliacao");
    expect(plano.every((id) => principleById(id)!.formatos.includes("plano") || principleById(id)!.formatos.length === 0)).toBe(true);
  });


  it("filtra o vocabulário por vertical", () => {
    const services = selectPrinciples({ format: "reel", goal: "pedido", vertical: "servicos", max: 6 }).map((p) => p.id);
    expect(services).toContain("v_gancho_resultado");
    expect(services).not.toContain("vapor_queijo");
    expect(services).not.toContain("gancho_1_5s");
    const products = selectPrinciples({ format: "reel", goal: "pedido", vertical: "produtos_fisicos", max: 6 }).map((p) => p.id);
    expect(products).toContain("v_produto_em_uso");
    expect(products).not.toContain("horario_fome");
  });

  it("infere objetivo de serviços e varejo", () => {
    expect(goalFromText("Receber mais pedidos de orçamento pelo WhatsApp")).toBe("pedido");
    expect(goalFromText("Lotar a agenda de agendamentos")).toBe("pedido");
    expect(goalFromText("Trazer mais gente para a loja")).toBe("salao");
  });

  it("no máximo 2 princípios por categoria", () => {
    const sel = selectPrinciples({ format: "reel", goal: "alcance", max: 10 });
    const counts = new Map<string, number>();
    sel.forEach((p) => counts.set(p.categoria, (counts.get(p.categoria) ?? 0) + 1));
    expect(Math.max(...counts.values())).toBeLessThanOrEqual(2);
  });

  it("deriva o objetivo do texto do dono", () => {
    expect(goalFromText("Aumentar pedidos diretos pelo WhatsApp")).toBe("pedido");
    expect(goalFromText("Encher o salão", "gap")).toBe("reputacao");
    expect(goalFromText("Ser conhecido")).toBe("alcance");
  });
});

describe("playbook: bloco do prompt", () => {
  it("cabe no orçamento e não corta entradas pela metade", () => {
    for (const format of ["reel", "carrossel", "foto", "plano"] as const) {
      const sel = selectPrinciples({ format, goal: "pedido", trendKind: "clima", max: 5 });
      const block = playbookBlock(sel);
      expect(block.length).toBeLessThanOrEqual(900);
      expect(block.length).toBeGreaterThan(450);
      expect(block).toContain("Ética");
      // Todas as entradas selecionadas cabem; limites éticos explícitos nas categorias de risco.
      expect(block.split("\n- ").length - 1).toBe(sel.length);
      for (const p of sel) if (["prova_social", "escassez_etica", "aversao_perda"].includes(p.categoria)) expect(block).toContain(p.evitar);
    }
    const tight = playbookBlock(selectPrinciples({ format: "reel", goal: "pedido" }), 400);
    expect(tight.length).toBeLessThanOrEqual(400);
    // Entradas inteiras: cada linha traz o comoAplicar completo do princípio.
    for (const line of tight.split("\n").filter((l) => l.startsWith("- "))) {
      const id = line.slice(2, line.indexOf(":"));
      expect(line).toContain(principleById(id)!.comoAplicar);
    }
    expect(playbookBlock([])).toBe("");
    // Configuração real da Maya: todas as entradas selecionadas cabem em 850 caracteres.
    const maya = selectPrinciples({
      format: "plano",
      goal: "pedido",
      insightKind: "gap",
      focus: ["reputacao_resposta", "horario_frequencia", "cta"],
      max: 5,
    });
    const mayaBlock = playbookBlock(maya, 850, "cite o id no detail da ação que o aplicar");
    expect(mayaBlock.length).toBeLessThanOrEqual(850);
    expect(mayaBlock.split("\n- ").length - 1).toBe(maya.length);
  });
});

describe("playbook: ids devolvidos pela IA", () => {
  it("descarta ids desconhecidos, repetidos e lixo", () => {
    expect(validPrincipleIds(["gancho_1_5s", "inventado", " CLOSE_MACRO ", "gancho_1_5s", 42])).toEqual(["gancho_1_5s", "close_macro"]);
    expect(validPrincipleIds("gancho_1_5s")).toEqual([]);
    expect(validPrincipleIds(undefined)).toEqual([]);
    expect(validPrincipleIds(PRINCIPLES.map((p) => p.id), 4)).toHaveLength(4);
  });
});

describe("aprendizado por princípio", () => {
  it("agrupa métricas por princípio usado", () => {
    const m = (reach: number, likes: number): Metrics => ({ reach, likes, comments: 0, saves: 0, shares: 0, whatsappClicks: 0 });
    const base: Omit<PostFeatures, "id" | "principles"> = {
      format: "reel",
      audioKind: "original",
      origin: "manual",
      ctaChannel: "whatsapp",
      hook: "curto",
      scheduledFor: Date.parse("2026-11-20T18:00:00-03:00"),
      takes: 4,
    };
    const posts = [
      { ...base, id: "a", principles: ["vapor_queijo"], metrics: m(1000, 120) },
      { ...base, id: "b", principles: ["vapor_queijo", "cta_unico"], metrics: m(1000, 110) },
      { ...base, id: "c", principles: ["cta_unico"], metrics: m(1000, 40) },
      { ...base, id: "d", metrics: m(1000, 40) },
      { ...base, id: "e", principles: ["desconhecido"], metrics: m(1000, 40) },
    ];
    const ls = learnings(posts);
    const vapor = ls.find((l) => l.text.includes("Vapor e queijo puxando"));
    expect(vapor?.positive).toBe(true);
    expect(vapor?.n).toBe(2);
    expect(ls.some((l) => l.text.includes("desconhecido"))).toBe(false);
  });
});
