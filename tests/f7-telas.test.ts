// F7 (QA2 da demo em produção): regras puras por trás das correções de telas e consistência.
import { describe, expect, it } from "vitest";
import { agendaWeek } from "../lib/agenda";
import { hasSearchSuggestions } from "../lib/search-entry-point";
import { keepLink, reachableLinks } from "../convex/lib/linkCheck";
import { threadInWebScope } from "../convex/lib/threadScope";
import { reportHtml } from "../convex/lib/reportHtml";

describe("hasSearchSuggestions (bloco do Google some quando vazio)", () => {
  it("só <style> ou carrossel sem link: esconde", () => {
    expect(hasSearchSuggestions(null)).toBe(false);
    expect(hasSearchSuggestions("<style>.chip{color:red}</style><div class=\"carousel\"></div>")).toBe(false);
    expect(hasSearchSuggestions('<style>a{}</style><a class="chip" href="https://www.google.com/search?q=x"> </a>')).toBe(false);
  });
  it("com sugestão clicável: mostra", () => {
    expect(hasSearchSuggestions('<style>x</style><a class="chip" href="https://www.google.com/search?q=burger">burger curitiba</a>')).toBe(true);
  });
});

describe("links de concorrente que não abrem", () => {
  it("resposta HTTP (até 403) fica; erro de rede/TLS e esquema estranho saem", () => {
    expect(keepLink("https://bemparana.com.br/x", { status: 403 })).toBe(true);
    expect(keepLink("https://brasaburguer.com.br/nosso-cardapio", { error: "certificate has expired" })).toBe(false);
    expect(keepLink("ftp://x.com/a", { status: 200 })).toBe(false);
    expect(keepLink("não é url", { status: 200 })).toBe(false);
  });
  it("testa em paralelo e devolve só os que abrem", async () => {
    const fake = async (url: string) => {
      if (url.includes("ruim")) throw new Error("SSL");
      return { status: 200 };
    };
    const ok = await reachableLinks(["https://bom.com", "https://ruim.com", "https://bom.com"], fake);
    expect([...ok]).toEqual(["https://bom.com"]);
  });
});

describe("conversas do Assistente na demo (conta compartilhada)", () => {
  it("com sessão, só a conversa desta sessão; sem sessão, como antes", () => {
    expect(threadInWebScope({ webSessionId: "s1" }, "s1")).toBe(true);
    expect(threadInWebScope({ webSessionId: "s2" }, "s1")).toBe(false);
    expect(threadInWebScope({}, "s1")).toBe(false);
    expect(threadInWebScope({ webSessionId: "s2" }, undefined)).toBe(true);
  });
});

describe("Agenda: publicado não conta como agendado", () => {
  const br = (day: number, hh: number) => Date.UTC(2026, 10, day, hh + 3); // 30/11/2026 = segunda
  it("separa agendados, publicados (com simulados) e sugeridos", () => {
    const posts = [
      { status: "agendado", scheduledFor: br(30, 20) },
      { status: "publicado", scheduledFor: br(30, 10), publishMode: "instagram" },
      { status: "publicado", scheduledFor: br(30, 11), publishMode: "simulado" },
      { status: "aprovacao", scheduledFor: br(30, 21) },
    ];
    const w = agendaWeek(posts, "2026-11-30", br(30, 9));
    expect(w.summary).toBe("1 agendado · 2 publicados (1 simulado) · 1 sugerido esperando seu OK");
  });
});

describe("resumo por e-mail", () => {
  it("nota com vírgula e status do post em português", () => {
    const html = reportHtml({
      businessName: "Bora",
      rating: 3.59,
      totalSignals: 1,
      insights: [],
      actions: [],
      trends: [],
      posts: [{ title: "Post", status: "aprovacao" }],
      appUrl: "https://x",
    });
    expect(html).toContain(">3,6<");
    expect(html).toContain("esperando sua aprovação");
    expect(html).not.toContain(">aprovacao<");
  });
});
