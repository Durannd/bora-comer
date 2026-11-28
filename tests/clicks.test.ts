// Link rastreado: só clique real conta (bots, prévias, prefetch, duplicado e rajada ficam de fora) e
// o visitante é um hash diário (sem IP cru, muda a cada dia).
import { describe, expect, it } from "vitest";
import {
  brDay,
  clientIp,
  CODE_RE,
  dailySeries,
  deviceOf,
  isBot,
  isPrefetch,
  linkMessage,
  newCode,
  normalizePhone,
  safeEqual,
  shouldCount,
  visitorHash,
  waUrl,
} from "../convex/lib/clicks";

const BOTS = [
  "WhatsApp/2.23.20.0 A",
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  "TelegramBot (like TwitterBot)",
  "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
  "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "curl/8.4.0",
  "python-requests/2.31.0",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0.0.0 Safari/537.36",
];
const BROWSERS = [
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.144 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0",
  "Mozilla/5.0 (Linux; Android 13; moto g(60)) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.0",
];

describe("isBot", () => {
  it.each(BOTS)("bot: %s", (ua) => expect(isBot(ua)).not.toBeNull());
  it.each(BROWSERS)("navegador: %s", (ua) => expect(isBot(ua)).toBeNull());
  it("UA vazio não conta", () => expect(isBot("")).toBe("sem-ua"));
});

describe("isPrefetch", () => {
  it("HEAD e cabeçalhos de prefetch", () => {
    expect(isPrefetch({ method: "HEAD" })).toBe(true);
    expect(isPrefetch({ method: "GET", purpose: "prefetch" })).toBe(true);
    expect(isPrefetch({ method: "GET", secPurpose: "prefetch;prerender" })).toBe(true);
    expect(isPrefetch({ method: "GET", xMoz: "prefetch" })).toBe(true);
    expect(isPrefetch({ method: "GET" })).toBe(false);
  });
});

describe("shouldCount", () => {
  const now = 1_800_000_000_000;
  it("primeiro clique conta", () => expect(shouldCount({ countedLastMinute: 0, now })).toEqual({ counted: true }));
  it("mesmo visitante em menos de 30 min não conta", () =>
    expect(shouldCount({ lastSameVisitorAt: now - 29 * 60000, countedLastMinute: 0, now })).toEqual({ counted: false, reason: "dup<30min" }));
  it("depois de 30 min volta a contar", () =>
    expect(shouldCount({ lastSameVisitorAt: now - 31 * 60000, countedLastMinute: 0, now }).counted).toBe(true));
  it("rajada acima de 30/min para de contar", () => {
    expect(shouldCount({ countedLastMinute: 29, now }).counted).toBe(true);
    expect(shouldCount({ countedLastMinute: 30, now })).toEqual({ counted: false, reason: "rate" });
  });
});

describe("visitorHash", () => {
  it("determinístico no mesmo dia, muda no dia seguinte e não contém o IP", async () => {
    const ip = "177.10.20.30";
    const ua = BROWSERS[0];
    const d1 = brDay(Date.UTC(2026, 10, 30, 15));
    const d2 = brDay(Date.UTC(2026, 11, 1, 15));
    const a = await visitorHash(ip, ua, d1, "sal");
    expect(await visitorHash(ip, ua, d1, "sal")).toBe(a);
    expect(await visitorHash(ip, ua, d2, "sal")).not.toBe(a);
    expect(await visitorHash(ip, BROWSERS[1], d1, "sal")).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toContain("177");
  });
  it("dia em Brasília (UTC−3)", () => {
    expect(brDay(Date.UTC(2026, 10, 30, 2, 59))).toBe("2026-11-29");
    expect(brDay(Date.UTC(2026, 10, 30, 3, 0))).toBe("2026-11-30");
  });
});

describe("waUrl e telefone", () => {
  it("normaliza o número e encoda o texto", () => {
    const r = waUrl("+55 (41) 98765-4321", "Oi! Quero pedir (cód. abc1234)");
    expect(r).toEqual({ kind: "whatsapp", url: "https://wa.me/5541987654321?text=Oi!%20Quero%20pedir%20(c%C3%B3d.%20abc1234)" });
    expect(normalizePhone("(41) 98765-4321")).toBe("5541987654321");
  });
  it("número de exemplo vai para a página de exemplo", () => {
    expect(waUrl("+55 41 99999-0000", "x")).toEqual({ kind: "exemplo" });
    expect(waUrl(undefined, "x")).toEqual({ kind: "exemplo" });
  });
});

describe("newCode", () => {
  it("7 chars base62, sem colisão em 10k", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10000; i++) {
      const c = newCode();
      expect(c).toMatch(CODE_RE);
      seen.add(c);
    }
    expect(seen.size).toBe(10000);
  });
});

describe("demais helpers", () => {
  it("clientIp pega o primeiro de x-forwarded-for", () => {
    expect(clientIp("200.1.2.3, 10.0.0.1", "9.9.9.9")).toBe("200.1.2.3");
    expect(clientIp(null, "9.9.9.9")).toBe("9.9.9.9");
  });
  it("deviceOf", () => {
    expect(deviceOf(BROWSERS[0])).toBe("mobile");
    expect(deviceOf(BROWSERS[2])).toBe("desktop");
    expect(deviceOf("")).toBe("outro");
  });
  it("mensagem leva o código e não quebra com aspas", () => {
    expect(linkMessage({ origin: "post", title: 'Smash "duplo"', code: "k7Qx2pA" })).toBe('Oi! Vi o post "Smash duplo" e quero pedir (cód. k7Qx2pA)');
    expect(linkMessage({ origin: "bio", code: "k7Qx2pA" })).toContain("cód. k7Qx2pA");
  });
  it("safeEqual", () => {
    expect(safeEqual("segredo", "segredo")).toBe(true);
    expect(safeEqual("segredo", "segredx")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
  it("dailySeries inclui dias zerados e só conta os contados", () => {
    const now = Date.UTC(2026, 10, 30, 15);
    const s = dailySeries(
      [
        { day: "2026-11-30", counted: true },
        { day: "2026-11-30", counted: false },
        { day: "2026-11-28", counted: true },
      ],
      now,
      3,
    );
    expect(s).toEqual([
      { day: "2026-11-28", clicks: 1 },
      { day: "2026-11-29", clicks: 0 },
      { day: "2026-11-30", clicks: 1 },
    ]);
  });
});
