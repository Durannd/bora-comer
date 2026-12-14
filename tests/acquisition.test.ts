// Sanitização do funil (pura), captura de aquisição no cliente (pura) e robots/sitemap — tudo em Node.
import { describe, expect, it } from "vitest";
import robots from "../app/robots";
import sitemap from "../app/sitemap";
import { cleanBusinessType, cleanReferrerDomain, cleanToken, sanitizeAcquisition } from "../convex/lib/funnel";
import { extractAcquisition } from "../lib/acquisition";

describe("cleanToken", () => {
  it("normaliza tokens de campanha para caracteres de máquina", () => {
    expect(cleanToken("Instagram Bio")).toBe("instagram-bio");
    expect(cleanToken("BlackFriday2026!!")).toBe("blackfriday2026");
    expect(cleanToken("google")).toBe("google");
    expect(cleanToken("cpc_brand.exato~v2+1")).toBe("cpc_brand.exato~v2+1");
  });
  it("descarta o valor inteiro quando tem cara de PII ou é grande demais", () => {
    expect(cleanToken("dono@exemplo.com")).toBeUndefined(); // "@" = cara de e-mail: fora inteiro
    expect(cleanToken("x".repeat(200))).toBeUndefined();
    expect(cleanToken("")).toBeUndefined();
    expect(cleanToken(undefined)).toBeUndefined();
    expect(cleanToken(42)).toBeUndefined();
    // Limite honesto do modelo: texto livre vira token com hífen ("maria silva" → "maria-silva") —
    // utm é inerentemente arbitrário; o corte de PII é estrutural ("@", tamanho), não semântico.
    expect(cleanToken("maria silva")).toBe("maria-silva");
  });
});

describe("cleanReferrerDomain", () => {
  it("fica só com o host, sem www., sem path, sem query", () => {
    expect(cleanReferrerDomain("https://www.Instagram.com/p/abc?utm=x")).toBe("instagram.com");
    expect(cleanReferrerDomain("google.com.br")).toBe("google.com.br");
    expect(cleanReferrerDomain("m.Facebook.com/post/1?ref=2")).toBe("m.facebook.com");
    expect(cleanReferrerDomain("t.co/xyz")).toBe("t.co");
  });
  it("rejeita IP, localhost, userinfo e lixo", () => {
    expect(cleanReferrerDomain("http://192.168.0.1/admin")).toBeUndefined();
    expect(cleanReferrerDomain("localhost:3000")).toBeUndefined();
    expect(cleanReferrerDomain("https://user:senha@site.com")).toBeUndefined();
    expect(cleanReferrerDomain("não é domínio")).toBeUndefined();
    expect(cleanReferrerDomain("")).toBeUndefined();
    expect(cleanReferrerDomain(undefined)).toBeUndefined();
    expect(cleanReferrerDomain("sem-tld")).toBeUndefined();
  });
});

describe("sanitizeAcquisition", () => {
  it("mantém só as chaves conhecidas e descarta o que não limpa", () => {
    const out = sanitizeAcquisition({
      utm_source: "Google",
      utm_medium: "cpc",
      utm_campaign: "eu@exemplo.com",
      ref: "parceiro-123", // capturado no cliente, mas fora das props do funil
      hacker: "drop table",
      referrerDomain: "https://www.google.com/search?q=alguma+coisa",
    });
    expect(out).toEqual({ utm_source: "google", utm_medium: "cpc", referrerDomain: "google.com" });
  });
  it("objeto vazio ou inválido vira undefined (não grava props à toa)", () => {
    expect(sanitizeAcquisition({})).toBeUndefined();
    expect(sanitizeAcquisition(null)).toBeUndefined();
    expect(sanitizeAcquisition(undefined)).toBeUndefined();
    expect(sanitizeAcquisition({ utm_source: "@" })).toBeUndefined();
  });
  it("nunca carrega e-mail nem IP, venha de onde vier", () => {
    const out = sanitizeAcquisition({ utm_source: "a@b.com", referrerDomain: "10.0.0.1" });
    expect(JSON.stringify(out ?? {})).not.toMatch(/@|\d+\.\d+\.\d+\.\d+/);
  });
});

describe("cleanBusinessType", () => {
  it("aceita só o vocabulário do produto", () => {
    expect(cleanBusinessType("alimentacao")).toBe("alimentacao");
    expect(cleanBusinessType("servicos")).toBe("servicos");
    expect(cleanBusinessType("restaurante")).toBeUndefined();
    expect(cleanBusinessType(undefined)).toBeUndefined();
  });
});

describe("extractAcquisition (cliente)", () => {
  it("extrai utm e ref da query e o domínio do referrer de outro site", () => {
    const out = extractAcquisition("?utm_source=instagram&utm_medium=bio&utm_campaign=lancamento&ref=parceiro", "https://www.instagram.com/profile", "boca-a-boca-ten.vercel.app");
    expect(out).toEqual({
      utm_source: "instagram",
      utm_medium: "bio",
      utm_campaign: "lancamento",
      ref: "parceiro",
      referrerDomain: "instagram.com",
    });
  });
  it("referrer do próprio site não conta (navegação interna)", () => {
    const out = extractAcquisition("", "https://boca-a-boca-ten.vercel.app/plano", "boca-a-boca-ten.vercel.app");
    expect(out).toBeNull();
  });
  it("acesso direto (sem utm nem referrer) devolve null — nada é gravado", () => {
    expect(extractAcquisition("", "", "boca-a-boca-ten.vercel.app")).toBeNull();
    expect(extractAcquisition("?next=/plano", "", "boca-a-boca-ten.vercel.app")).toBeNull();
  });
  it("utm sozinho já basta para capturar; referrer inválido não quebra", () => {
    const out = extractAcquisition("?utm_source=whatsapp", "::::", "boca-a-boca-ten.vercel.app");
    expect(out).toEqual({ utm_source: "whatsapp" });
  });
});

describe("robots.txt", () => {
  it("permite a home e bloqueia rotas privadas, redirects e utilitárias", () => {
    const out = robots();
    const rules = Array.isArray(out.rules) ? out.rules : [out.rules!];
    const main = rules[0] as { userAgent: string; allow?: string; disallow?: string[] };
    expect(main.userAgent).toBe("*");
    expect(main.allow).toBe("/");
    const blocked = main.disallow ?? [];
    for (const prefix of ["/plano", "/escuta", "/estudio", "/copiloto", "/configuracoes", "/ordens", "/mercado", "/tendencias", "/visibilidade", "/parcerias", "/novo-negocio", "/entrar", "/r/"]) {
      expect(blocked).toContain(prefix);
    }
    expect(out.sitemap).toMatch(/^https:\/\/[\w.-]+\/sitemap\.xml$/);
  });
});

describe("sitemap.xml", () => {
  it("lista só rotas públicas indexáveis — nada privado, nada de redirect rastreado", () => {
    const entries = sitemap();
    const urls = entries.map((e) => new URL(e.url).pathname);
    expect(urls).toEqual(["/", "/para-negocios-locais"]);
    const raw = JSON.stringify(entries);
    for (const forbidden of ["/plano", "/escuta", "/entrar", "/novo-negocio", "/r/", "/copiloto", "/ordens"]) {
      expect(raw).not.toContain(forbidden);
    }
  });
});
