import { describe, expect, it } from "vitest";
import { FEATURES } from "../convex/lib/features";
import { hiddenRedirect, homeHref, mobileNav, navFor, OLD_ROUTES, SECTIONS, sectionFor, showsCycle, SIMPLE_HOME } from "../lib/nav";
import { asRavi } from "../lib/ravi-voice";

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

describe("menu por flag", () => {
  const demo = { isDemo: true };
  const tudo = { isDemo: true, features: { personagem: true } };
  const labels = (b: Parameters<typeof navFor>[0]) => navFor(b).map((s) => s.label);

  it("dono real: 3 seções, Posts primeiro, sem “Mais” no celular", () => {
    expect(labels({})).toEqual(["Posts", "Falar com o Ravi", "Ajustes"]);
    expect(navFor({})[0].tabs.map((t) => t.label)).toEqual(["Posts", "Fotos e vídeos"]);
    expect(navFor({}).at(-1)!.tabs).toHaveLength(1);
    expect(mobileNav(navFor({})).main).toHaveLength(3);
    expect(mobileNav(navFor({})).more).toEqual([]);
  });

  it("tudo ligado: igual ao mapa completo, com “Mais” no celular", () => {
    const strip = (xs: typeof SECTIONS) => xs.map((s) => [s.key, s.label, s.tabs.map((t) => t.href)]);
    expect(strip(navFor(tudo))).toEqual(strip(SECTIONS));
    const { main, more } = mobileNav(navFor(tudo));
    expect(main.map((s) => s.key)).toEqual(["hoje", "reputacao", "estudio", "inteligencia"]);
    expect(more.map((s) => s.key)).toEqual(["vendas", "copiloto", "ajustes"]);
  });

  it("Personagem fora do menu e do endereço, também na demo; a exceção do negócio devolve", () => {
    const abas = (b: Parameters<typeof navFor>[0]) => navFor(b).find((s) => s.key === "estudio")!.tabs.map((t) => t.label);
    for (const b of [{}, demo]) {
      expect(abas(b)).not.toContain("Personagem");
      expect(hiddenRedirect(b, "/estudio", "personagem")).toBe(SIMPLE_HOME);
    }
    expect(abas({ features: { personagem: true } })).toContain("Personagem");
    expect(hiddenRedirect({ features: { personagem: true } }, "/estudio", "personagem")).toBeNull();
  });

  it("uma exceção do negócio devolve só aquela seção", () => {
    expect(labels({ features: { vendas: true } })).toContain("Vendas");
    expect(labels({ features: { vendas: true } })).not.toContain("Hoje");
    expect(labels({ features: { avaliacoes: true } })).toEqual(["Posts", "Avaliações", "Falar com o Ravi", "Ajustes"]);
  });

  it("tela escondida leva para Posts, e Posts nunca redireciona (sem laço)", () => {
    const hidden: Array<[string, string?]> = [
      ["/"],
      ["/ordens/abc/imprimir"],
      ["/vendas"],
      ["/escuta"],
      ["/inteligencia"],
      ["/inteligencia", "ias"],
      ["/estudio", "identidade"],
      ["/estudio", "parcerias"],
      ["/configuracoes", "equipe"],
      ["/configuracoes", "agentes"],
    ];
    for (const [path, aba] of hidden) {
      expect(hiddenRedirect({}, path, aba)).toBe(SIMPLE_HOME);
      expect(hiddenRedirect(demo, path, aba)).toBeNull();
    }
    for (const [path, aba] of [["/estudio"], ["/estudio", "fila"], ["/copiloto"], ["/configuracoes"], ["/configuracoes", "perfil"]] as Array<[string, string?]>)
      expect(hiddenRedirect({}, path, aba)).toBeNull();
    const allOff = { isDemo: true, features: Object.fromEntries(FEATURES.map((f) => [f, false])) };
    expect(hiddenRedirect(allOff, SIMPLE_HOME)).toBeNull();
  });

  it("páginas públicas não dependem de flag", () => {
    for (const p of ["/loja/x", "/checkout/x", "/n/x"]) expect(hiddenRedirect({}, p)).toBeNull();
  });

  it("links antigos terminam numa tela que o dono vê", () => {
    for (const target of Object.values(OLD_ROUTES)) {
      const url = new URL(target, "https://x.test");
      expect(hiddenRedirect({}, url.pathname, url.searchParams.get("aba"))).toBe(SIMPLE_HOME);
    }
  });

  it("início: Hoje na demo, Posts no dono real", () => {
    expect(homeHref(demo)).toBe("/");
    expect(homeHref({})).toBe("/estudio");
  });
});

describe("asRavi: quem fala é o Ravi", () => {
  it.each([
    ["A Lia deixa a resposta pronta.", "O Ravi deixa a resposta pronta."],
    ["Peça um à Nina", "Peça um ao Ravi"],
    ["Sugestões da Nina", "Sugestões do Ravi"],
    ["Formato escolhido pela Vera", "Formato escolhido pelo Ravi"],
    ["Nina roteirizando…", "Ravi roteirizando…"],
    ["Liana pediu a vera do radar", "Liana pediu a vera do radar"],
  ])("%s → %s", (from, to) => expect(asRavi(from)).toBe(to));
});
