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
    ["/escuta", null, "Avaliações", null],
    ["/estudio", null, "Posts", "Posts"],
    ["/estudio", "fila", "Posts", "Posts"],
    ["/estudio", "calendario", "Posts", "Posts"],
    ["/estudio", "biblioteca", "Posts", "Fotos e vídeos"],
    ["/estudio", "identidade", "Posts", "Identidade da Casa"],
    ["/estudio", "parcerias", "Posts", "Parcerias"],
    ["/estudio", "personagem", "Posts", "Personagem"],
    ["/estudio/biblioteca", null, "Posts", "Posts"],
    ["/inteligencia", null, "Oportunidades", "Resumo"],
    ["/inteligencia", "ias", "Oportunidades", "Presença nas IAs"],
    ["/inteligencia", "concorrentes", "Oportunidades", "Concorrentes"],
    ["/inteligencia", "tendencias", "Oportunidades", "Assuntos em alta"],
    ["/inteligencia", "qualquer", "Oportunidades", "Resumo"],
    ["/vendas", null, "Vendas", null],
    ["/copiloto", null, "Assistente", null],
    ["/configuracoes", null, "Ajustes", "Meu negócio"],
    ["/configuracoes", "equipe", "Ajustes", "Equipe"],
    ["/configuracoes", "agentes", "Ajustes", "Agentes de IA"],
  ])("%s ?aba=%s → %s / %s", (path, aba, section, tab) => {
    expect(at(path, aba)).toEqual({ section, tab });
  });

  it("fora do app não há seção (sem abas nem item ativo)", () => {
    // /loja e /checkout são públicos (vitrine e pagamento do Ravi Close), fora do shell — não acendem Vendas.
    for (const p of ["/entrar", "/novo-negocio", "/r/abc123", "/n/bora-comer", "/loja/bora-comer", "/agente/bora-comer", "/checkout/abc123", "/escutas", "/inteligencias"])
      expect(sectionFor(p)).toBeNull();
  });

  it("menu enxuto: 7 seções", () => {
    expect(SECTIONS.map((s) => s.label)).toEqual(["Hoje", "Avaliações", "Posts", "Oportunidades", "Vendas", "Assistente", "Ajustes"]);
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
    expect(tab("/visibilidade")).toBe("Presença nas IAs");
    expect(tab("/tendencias")).toBe("Assuntos em alta");
    expect(tab("/parcerias")).toBe("Parcerias");
    expect(tab("/equipe")).toBe("Equipe");
    expect(tab("/agentes")).toBe("Agentes de IA");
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
