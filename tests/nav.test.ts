import { describe, expect, it } from "vitest";
import { sectionFor, showsCycle } from "../lib/nav";

const at = (p: string) => {
  const r = sectionFor(p);
  return r && { section: r.section.label, tab: r.tab?.label ?? null };
};

describe("sectionFor: rota → item do menu e aba ativa", () => {
  it.each([
    ["/", "Hoje", "Resumo"],
    ["/agentes", "Hoje", "Agentes"],
    ["/escuta", "Reputação", null],
    ["/estudio", "Conteúdo", "Estúdio"],
    ["/estudio/biblioteca", "Conteúdo", "Estúdio"],
    ["/tendencias", "Conteúdo", "Ideias"],
    ["/parcerias", "Conteúdo", "Parcerias"],
    ["/visibilidade", "Ser encontrado", "Nas IAs"],
    ["/mercado", "Ser encontrado", "Concorrentes"],
    ["/plano", "Plano", "Semana"],
    ["/ordens", "Plano", "Ordens de serviço"],
    ["/copiloto", "Copiloto", null],
    ["/configuracoes", "Ajustes", "Negócio"],
    ["/equipe", "Ajustes", "Equipe"],
  ])("%s → %s / %s", (path, section, tab) => {
    expect(at(path)).toEqual({ section, tab });
  });

  it("fora do app não há seção (sem abas nem item ativo)", () => {
    for (const p of ["/entrar", "/novo-negocio", "/r/abc123", "/escutas", "/planos"]) expect(sectionFor(p)).toBeNull();
  });
});

describe("showsCycle: onde aparece “Atualizar análise”", () => {
  it("nas telas de análise", () => {
    for (const p of ["/", "/agentes", "/escuta", "/mercado", "/tendencias", "/plano"]) expect(showsCycle(p)).toBe(true);
  });
  it("não nas de ajuste, equipe, copiloto, ordens e parcerias", () => {
    for (const p of ["/configuracoes", "/equipe", "/copiloto", "/ordens", "/parcerias"]) expect(showsCycle(p)).toBe(false);
  });
});
