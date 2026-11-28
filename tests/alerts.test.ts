// Alerta de avaliação negativa: quem alerta, quando o e-mail sai (janela, silêncio, teto) e o que o cron coleta.
import { describe, expect, it } from "vitest";
import { alertHtml, alertSubject, snippet } from "../convex/lib/alertHtml";
import { consecutiveErrorsByKey, emailDecision, inQuiet, isAlertWorthy, nextBrHour, providersDue } from "../convex/lib/alerts";

const H = 3600000;
// 30/11/2026 15:00 em Brasília = 18:00 UTC.
const NOW = Date.UTC(2026, 10, 30, 18);

const base = {
  _creationTime: NOW - 10 * 60000,
  kind: "review",
  source: "ifood",
  rating: 1,
  date: NOW - H,
  collectedVia: "apify:ifood",
  externalId: "x1",
  alertEligible: true,
};

describe("isAlertWorthy", () => {
  it("1★ nova e elegível alerta", () => expect(isAlertWorthy(base, NOW)).toBe(true));
  it("nota 3 não alerta; 2 alerta", () => {
    expect(isAlertWorthy({ ...base, rating: 3 }, NOW)).toBe(false);
    expect(isAlertWorthy({ ...base, rating: 2 }, NOW)).toBe(true);
  });
  it("Reclame Aqui negativo sem nota alerta", () =>
    expect(isAlertWorthy({ ...base, source: "reclameaqui", rating: undefined, sentiment: "negativo" }, NOW)).toBe(true));
  it("negativo sem nota fora do RA não alerta", () => expect(isAlertWorthy({ ...base, rating: undefined, sentiment: "negativo" }, NOW)).toBe(false));
  it("concorrente não alerta", () => expect(isAlertWorthy({ ...base, competitorId: "c1" }, NOW)).toBe(false));
  it("comentário não alerta", () => expect(isAlertWorthy({ ...base, kind: "comment" }, NOW)).toBe(false));
  it("avaliação antiga importada agora não alerta (date > 72 h)", () => expect(isAlertWorthy({ ...base, date: NOW - 73 * H }, NOW)).toBe(false));
  it("sinal guardado há mais de 2 h não alerta", () => expect(isAlertWorthy({ ...base, _creationTime: NOW - 3 * H }, NOW)).toBe(false));
  it("alertEligible indefinido (ou backfill) não alerta", () => {
    expect(isAlertWorthy({ ...base, alertEligible: undefined }, NOW)).toBe(false);
    expect(isAlertWorthy({ ...base, alertEligible: false }, NOW)).toBe(false);
  });
  it("seed nunca alerta, exceto o botão de simular (demo-alert-*)", () => {
    expect(isAlertWorthy({ ...base, collectedVia: "seed", externalId: "seed-12", alertEligible: true }, NOW)).toBe(false);
    expect(isAlertWorthy({ ...base, collectedVia: "seed", externalId: "demo-alert-123", alertEligible: undefined }, NOW)).toBe(true);
  });
});

describe("emailDecision", () => {
  const quiet = { start: 22, end: 7 };
  it("primeiro e-mail sai", () => expect(emailDecision({ emailsToday: 0, now: NOW, quiet })).toEqual({ kind: "enviar" }));
  it("menos de 2 h depois do último: agrupa para o fim da janela", () =>
    expect(emailDecision({ lastEmailAt: NOW - 30 * 60000, emailsToday: 1, now: NOW, quiet })).toEqual({ kind: "agrupar", at: NOW + 90 * 60000 }));
  it("23h em Brasília: adia para as 7h", () => {
    const night = Date.UTC(2026, 11, 1, 2); // 23:00 de 30/11 em Brasília
    const d = emailDecision({ emailsToday: 0, now: night, quiet });
    expect(d).toEqual({ kind: "adiar", at: Date.UTC(2026, 11, 1, 10) }); // 7:00 de 01/12 em Brasília
  });
  it("teto de 6 por dia", () => expect(emailDecision({ emailsToday: 6, now: NOW, quiet })).toEqual({ kind: "teto" }));
  it("sem horário silencioso (demo) e janela curta", () =>
    expect(emailDecision({ lastEmailAt: NOW - 11 * 60000, emailsToday: 1, now: NOW, quiet: null, windowMs: 10 * 60000 })).toEqual({
      kind: "enviar",
    }));
  it("horas silenciosas", () => {
    expect(inQuiet(Date.UTC(2026, 10, 30, 9, 59), 22, 7)).toBe(true); // 6:59
    expect(inQuiet(Date.UTC(2026, 10, 30, 10), 22, 7)).toBe(false); // 7:00
    expect(nextBrHour(Date.UTC(2026, 10, 30, 9), 7)).toBe(Date.UTC(2026, 10, 30, 10));
  });
});

describe("providersDue", () => {
  const rows = [
    { provider: "google_places", status: "ok", lastSyncAt: NOW - 7 * H },
    { provider: "apify", status: "ok", lastSyncAt: NOW - 7 * H },
    { provider: "instagram", status: "pendente" },
  ];
  it("padrão: Google a cada 6 h, Apify a cada 24 h, pendente fica de fora", () => expect(providersDue(null, rows, NOW)).toEqual(["google_places"]));
  it("off desliga e 24 h vencido entra", () => {
    expect(providersDue({ google_places: "off" }, rows, NOW)).toEqual([]);
    expect(providersDue(null, [{ provider: "apify", status: "ok", lastSyncAt: NOW - 25 * H }], NOW)).toEqual(["apify"]);
  });
  it("erro na última tentativa tenta de novo; 3 seguidos param", () => {
    const err = [{ provider: "google_places", status: "erro", lastSyncAt: NOW - 7 * H }];
    expect(providersDue(null, err, NOW)).toEqual(["google_places"]);
    expect(providersDue(null, err, NOW, { google_places: 3 })).toEqual([]);
  });
  it("conta erros seguidos por fonte", () => {
    const key = (p: string) => (p.startsWith("apify") ? "apify" : p === "google_places" ? "google_places" : null);
    const runs = [
      { provider: "google_places", status: "erro" },
      { provider: "apify_ifood", status: "erro" },
      { provider: "google_places", status: "erro" },
      { provider: "apify_reclameaqui", status: "ok" },
      { provider: "google_places", status: "erro" },
      { provider: "apify_ifood", status: "erro" },
    ];
    expect(consecutiveErrorsByKey(runs, key)).toEqual({ google_places: 3, apify: 1 });
  });
});

describe("alertHtml", () => {
  const item = { source: "ifood", rating: 1, author: "Cliente 3f2a", text: "<script>alert(1)</script> " + "frio ".repeat(80), signalId: "s1", draft: "Oi! <b>Sentimos</b>" };
  it("escapa HTML e corta o trecho em 200", () => {
    const html = alertHtml({ businessName: "Casa <Teste>", items: [item], appUrl: "https://app.exemplo/" });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>Sentimos");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Casa &lt;Teste&gt;");
    expect(html).toContain("https://app.exemplo/escuta?sinal=s1");
    expect(snippet(item.text).length).toBeLessThanOrEqual(200);
  });
  it("assunto único e resumo", () => {
    expect(alertSubject("Bora Comer", [item])).toBe("Bora Comer: nova avaliação 1★ no iFood");
    expect(alertSubject("Bora Comer", [item, item, item])).toBe("Bora Comer: 3 avaliações negativas novas");
  });
});
