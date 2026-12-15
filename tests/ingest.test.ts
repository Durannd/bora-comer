import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { base64ToBytes, decryptSecret, encryptSecret, last4 } from "../convex/lib/crypto";
import { arrayBufferToBase64 } from "../convex/lib/base64";
import {
  apifyGoogleMapsReputation,
  apifyIfoodReputation,
  apifyReclameAquiReputation,
  collectedViaLabel,
  namesMatch,
  normalizeApifyGoogleMaps,
  normalizeApifyIfood,
  normalizeApifyReclameAqui,
  normalizeInstagramComments,
  normalizePlaceReviews,
  parseDate,
  parsePageSpeed,
  placeReputation,
  seoChecklist,
  stableHash,
  type PlaceDetails,
} from "../convex/lib/ingest";

const fixture = <T = unknown>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as T;
const KEY = arrayBufferToBase64(new Uint8Array(32).map((_, i) => i * 7).buffer);

describe("cofre de chaves (AES-GCM)", () => {
  it("cifra e decifra com o mesmo contexto", async () => {
    const sealed = await encryptSecret("AIzaSy-segredo-123", KEY, "bora-comer:google_places");
    expect(sealed.cipherText).not.toContain("segredo");
    expect(await decryptSecret(sealed, KEY, "bora-comer:google_places")).toBe("AIzaSy-segredo-123");
  });
  it("IV novo a cada cifra", async () => {
    const a = await encryptSecret("x", KEY, "c");
    const b = await encryptSecret("x", KEY, "c");
    expect(a.iv).not.toBe(b.iv);
    expect(base64ToBytes(a.iv)).toHaveLength(12);
  });
  it("recusa contexto trocado (ciphertext copiado para outra linha)", async () => {
    const sealed = await encryptSecret("token", KEY, "bora-comer:apify");
    await expect(decryptSecret(sealed, KEY, "outro:apify")).rejects.toThrow(/Cole a chave de novo/);
  });
  it("sem INTEGRATIONS_KEY ou chave curta: erro claro em português", async () => {
    await expect(encryptSecret("x", undefined, "c")).rejects.toThrow(/INTEGRATIONS_KEY/);
    await expect(encryptSecret("x", arrayBufferToBase64(new Uint8Array(16).buffer), "c")).rejects.toThrow(/32 bytes/);
  });
  it("base64 ida e volta e last4", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 7]);
    expect(Array.from(base64ToBytes(arrayBufferToBase64(bytes.buffer)))).toEqual(Array.from(bytes));
    expect(last4("apify_api_abcdWXYZ")).toBe("WXYZ");
    expect(last4("abc")).toBe("••••");
  });
});

describe("normalização das fontes", () => {
  it("Google Places: até 5 avaliações, texto original, sem nome nem telefone", () => {
    const place = fixture<PlaceDetails>("places-details.json");
    const rows = normalizePlaceReviews(place);
    expect(rows).toHaveLength(2); // a avaliação sem texto vira só nota
    expect(rows[0]).toMatchObject({ source: "google", kind: "review", rating: 5, collectedVia: "google_places_api" });
    expect(rows[0].externalId).toBe("gplaces:places/ChIJFAKEplaceIdBoraComer01/reviews/AAA111");
    expect(rows[0].text).toContain("[telefone]");
    expect(rows[0].author).toMatch(/^Cliente #/);
    expect(JSON.stringify(rows)).not.toMatch(/Maria|João|googleusercontent/);
    expect(rows[1].url).toBe(place.googleMapsUri);
    expect(placeReputation(place)).toEqual({ source: "google", rating: 4.6, count: 812, scale: 5 });
  });

  it("Apify Google Maps: dedupe por reviewId ou hash, e-mail/@ removidos", () => {
    const items = fixture<unknown[]>("apify-google-maps.json");
    const rows = normalizeApifyGoogleMaps(items);
    expect(rows).toHaveLength(2);
    expect(rows[0].externalId).toBe("gmaps:ChZDSUhNMG9nS0VJQ0FnSUR");
    expect(rows[0].text).toContain("[e-mail]");
    expect(rows[1].text).toContain("@[perfil]");
    expect(rows[1].externalId).toMatch(/^gmaps:[a-z0-9]+$/);
    expect(rows[1].date).toBe(Date.parse("2026-11-25T09:00:00.000Z"));
    expect(rows[0].collectedVia).toBe("apify:compass~google-maps-reviews-scraper");
    expect(apifyGoogleMapsReputation(items)).toEqual({ source: "google", rating: 4.6, count: 812, scale: 5 });
  });

  it("Apify Reclame Aqui: reclamações com título + relato, reputação 0–10", () => {
    const items = fixture<unknown[]>("apify-reclameaqui.json");
    const rows = normalizeApifyReclameAqui(items);
    expect(rows).toHaveLength(2);
    expect(rows[0].text).toMatch(/^Cobrança duplicada da taxa de entrega\. /);
    expect(rows[0].text).toContain("[telefone]");
    expect(rows[0].externalId).toBe("ra:Xyz123AbC");
    expect(rows[1].text).toContain("resolvida");
    expect(rows[1].date).toBe(Date.UTC(2026, 10, 5, 12));
    expect(apifyReclameAquiReputation(items)).toEqual({ source: "reclameaqui", rating: 7.8, count: 41, scale: 10 });
  });

  it("Apify iFood: ignora avaliação oculta, chave por data+texto estável", () => {
    const items = fixture<unknown[]>("apify-ifood.json");
    const a = normalizeApifyIfood(items);
    const b = normalizeApifyIfood(items);
    expect(a).toHaveLength(2);
    expect(a.map((r) => r.externalId)).toEqual(b.map((r) => r.externalId));
    expect(a[0].url).toContain("ifood.com.br/delivery/");
    expect(apifyIfoodReputation(items)).toEqual({ source: "ifood", rating: 4.4, count: 803, scale: 5 });
  });

  it("Instagram Graph: comentários de clientes, sem as respostas da própria casa", () => {
    const rows = normalizeInstagramComments(fixture("instagram-media.json"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: "instagram",
      kind: "comment",
      externalId: "ig:18000000000000001",
      collectedVia: "instagram_graph",
    });
    expect(rows[0].url).toBe("https://www.instagram.com/p/FAKE001/");
  });

  it("datas e hash", () => {
    expect(parseDate(1700000000)).toBe(1700000000000);
    expect(parseDate("lixo", 42)).toBe(42);
    expect(stableHash("a")).toBe(stableHash("a"));
    expect(stableHash("a")).not.toBe(stableHash("b"));
  });
});

describe("SEO local", () => {
  it("PageSpeed em 0–100", () => {
    expect(parsePageSpeed(fixture("pagespeed.json"))).toEqual({ performance: 42, seo: 91, strategy: "mobile" });
    expect(parsePageSpeed({})).toEqual({ performance: null, seo: null, strategy: "mobile" });
  });

  it("checklist do perfil: fotos e velocidade reprovam, resto aprovado", () => {
    const place = fixture<PlaceDetails>("places-details.json");
    const out = seoChecklist({ place, competitorRatings: [4.5, 4.7], pageSpeed: parsePageSpeed(fixture("pagespeed.json")) });
    const byKey = Object.fromEntries(out.items.map((i) => [i.key, i.ok]));
    expect(byKey).toMatchObject({
      horario: true,
      site: true,
      telefone: true,
      fotos: false,
      categoria: true,
      nota: true,
      volume: true,
      velocidade: false,
      seo_site: true,
    });
    expect(out.score).toBeGreaterThan(70);
    expect(out.score).toBeLessThan(100);
  });

  it("sem perfil encontrado: score 0", () => {
    expect(seoChecklist({ place: null, competitorRatings: [], pageSpeed: null }).score).toBe(0);
  });
});

describe("rótulo de origem", () => {
  it("API oficial, coleta automática e exemplo", () => {
    expect(collectedViaLabel("google", "google_places_api")).toEqual({ label: "Google · API oficial", real: true });
    expect(collectedViaLabel("reclameaqui", "apify:blackfalcondata~reclameaqui-scraper")).toEqual({
      label: "Reclame Aqui · coleta automática",
      real: true,
    });
    expect(collectedViaLabel("instagram", "instagram_graph").label).toBe("Instagram · API oficial");
    expect(collectedViaLabel("ifood", "seed")).toEqual({ label: "exemplo", real: false });
    expect(collectedViaLabel("ifood", undefined).real).toBe(false);
  });
});

describe("dedupe entre API oficial e coleta automática", () => {
  it("mesma avaliação pelos dois caminhos gera o mesmo texto normalizado", () => {
    const viaApi = normalizePlaceReviews({
      reviews: [
        {
          name: "places/X/reviews/R1",
          rating: 5,
          originalText: { text: "Ótimo  burger!\nVolto sim" },
          publishTime: "2026-11-20T10:00:00Z",
        },
      ],
    });
    const viaScrape = normalizeApifyGoogleMaps([
      { reviewId: "R1", text: "Ótimo burger! Volto sim", stars: 5, publishedAtDate: "2026-11-20T10:00:00.000Z" },
    ]);
    expect(viaApi[0].text).toBe(viaScrape[0].text);
    expect(Math.abs(viaApi[0].date - viaScrape[0].date)).toBeLessThan(86400000);
  });
});

describe("conferência do perfil achado pela busca", () => {
  it("aceita variações do nome e recusa outro restaurante", () => {
    expect(namesMatch("Bora Comer Hamburgueria", "Bora Comer")).toBe(true);
    expect(namesMatch("BORÁ COMER", "bora comer")).toBe(true);
    expect(namesMatch("Bora Bora Sushi", "Bora Comer")).toBe(false);
    expect(namesMatch("Grill House da Esquina", "Grill")).toBe(false);
    expect(namesMatch("Grill", "Grill House da Esquina")).toBe(false);
    expect(namesMatch("", "Bora Comer")).toBe(false);
  });
});
