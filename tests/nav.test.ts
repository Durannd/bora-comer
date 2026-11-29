import { describe, expect, it } from "vitest";
import { OLD_ROUTES, SECTIONS, sectionFor, showsCycle } from "../lib/nav";

const at = (p: string, aba?: string | null) => {
  const r = sectionFor(p, aba);
  return r && { section: r.section.label, tab: r.tab?.label ?? null };
};

describe("sectionFor: rota (+ ?aba=) → item do menu e aba ativa", () => {
  it.each([
    ["/", null, "Hoje", null],
    ["/ordens/abc/imprimir", null, "Hoje", null],
    ["/escuta", null, "Reputação", null],
    ["/estudio", null, "Estúdio", "Conteúdo"],
    ["/estudio", "biblioteca", "Estúdio", "Conteúdo"],
    ["/estudio", "parcerias", "Estúdio", "Parcerias"],
    ["/estudio", "personagem", "Estúdio", "Personagem"],
    ["/estudio/biblioteca", null, "Estúdio", "Conteúdo"],
    ["/inteligencia", null, "Inteligência", "Oportunidades"],
    ["/inteligencia", "ias", "Inteligência", "Nas IAs"],
    ["/inteligencia", "concorrentes", "Inteligência", "Concorrentes"],
    ["/inteligencia", "tendencias", "Inteligência", "Tendências"],
    ["/inteligencia", "qualquer", "Inteligência", "Oportunidades"],
    ["/copiloto", null, "Copiloto", null],
    ["/configuracoes", null, "Ajustes", "Negócio"],
    ["/configuracoes", "equipe", "Ajustes", "Equipe"],
    ["/configuracoes", "agentes", "Ajustes", "Agentes"],
  ])("%s ?aba=%s → %s / %s", (path, aba, section, tab) => {
    expect(at(path, aba)).toEqual({ section, tab });
  });

  it("fora do app não há seção (sem abas nem item ativo)", () => {
    for (const p of ["/entrar", "/novo-negocio", "/r/abc123", "/n/bora-comer", "/escutas", "/inteligencias"]) expect(sectionFor(p)).toBeNull();
  });

  it("menu enxuto: 6 seções", () => {
    expect(SECTIONS.map((s) => s.label)).toEqual(["Hoje", "Reputação", "Estúdio", "Inteligência", "Copiloto", "Ajustes"]);
  });
});

describe("rotas antigas redirecionam para um lugar que existe no menu", () => {
  it.each(Object.entries(OLD_ROUTES))("%s → %s", (_old, target) => {
    const url = new URL(target, "https://x.test");
    expect(sectionFor(url.pathname, url.searchParams.get("aba"))).not.toBeNull();
  });
  it("cada aba ?aba= antiga cai na aba certa", () => {
    const tab = (old: keyof typeof OLD_ROUTES) => {
      const url = new URL(OLD_ROUTES[old], "https://x.test");
      return sectionFor(url.pathname, url.searchParams.get("aba"))?.tab?.label;
    };
    expect(tab("/mercado")).toBe("Concorrentes");
    expect(tab("/visibilidade")).toBe("Nas IAs");
    expect(tab("/tendencias")).toBe("Tendências");
    expect(tab("/parcerias")).toBe("Parcerias");
    expect(tab("/equipe")).toBe("Equipe");
    expect(tab("/agentes")).toBe("Agentes");
  });
});

describe("showsCycle: onde aparece “Atualizar análise”", () => {
  it("nas telas de análise", () => {
    for (const p of ["/", "/escuta", "/inteligencia", "/estudio"]) expect(showsCycle(p)).toBe(true);
  });
  it("não nas de ajuste e copiloto", () => {
    for (const p of ["/configuracoes", "/copiloto"]) expect(showsCycle(p)).toBe(false);
  });
});
