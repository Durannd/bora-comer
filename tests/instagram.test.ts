import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  aggregateMedia,
  carouselChildPayload,
  carouselPayload,
  DEFAULT_PUBLISH_QUOTA,
  graphBase,
  mediaFormat,
  parseAccountInsights,
  parseMediaInsights,
  parsePublishingLimit,
  preferredHours,
  profileTextOf,
  publishGate,
  publishPlan,
  reelPayload,
  toMediaStat,
  type MediaStat,
} from "../convex/lib/instagram";
import { bestSlot } from "../convex/lib/schedule";

const fixture = <T = unknown>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as T;

describe("parsing de insights", () => {
  it("lê insights da conta no formato total_value", () => {
    expect(parseAccountInsights(fixture("instagram-account-insights.json"))).toEqual({ reach: 12840, engaged: 932, interactions: 2104, views: 0 });
  });

  it("lê insights da mídia no formato values[] e mapeia saved → saves", () => {
    expect(parseMediaInsights(fixture("instagram-media-insights.json"))).toEqual({
      reach: 3120,
      likes: 210,
      comments: 18,
      saves: 44,
      shares: 12,
      interactions: 284,
      views: 7400,
    });
  });

  it("resposta vazia ou estranha vira zeros (nunca lança)", () => {
    expect(parseAccountInsights(null)).toEqual({ reach: 0, engaged: 0, interactions: 0, views: 0 });
    const m = parseMediaInsights({ data: [{ name: "likes", total_value: { value: 5 } }, { name: "comments", values: [{ value: "x" }] }] });
    expect(m.likes).toBe(5);
    expect(m.comments).toBe(0);
    expect(m.interactions).toBe(5); // soma quando total_interactions não veio
  });

  it("limite de publicação: usa o config da API e cai para 50", () => {
    expect(parsePublishingLimit(fixture("instagram-publishing-limit.json"))).toEqual({ used: 3, total: 100 });
    expect(parsePublishingLimit(null)).toEqual({ used: 0, total: DEFAULT_PUBLISH_QUOTA });
  });

  it("escolhe o host pelo tipo de token", () => {
    expect(graphBase("EAAB123")).toBe("https://graph.facebook.com/v23.0");
    expect(graphBase("IGAAxyz")).toBe("https://graph.instagram.com/v23.0");
  });
});

describe("agregação por formato e horário", () => {
  it("classifica o formato por media_product_type antes de media_type", () => {
    expect(mediaFormat("VIDEO", "REELS")).toBe("reel");
    expect(mediaFormat("CAROUSEL_ALBUM", "FEED")).toBe("carrossel");
    expect(mediaFormat("IMAGE", "FEED")).toBe("foto");
  });

  // 21:00 UTC = 18h em Brasília; 15:00 UTC = 12h.
  const at = (day: number, utcHour: number) => Date.UTC(2026, 10, day, utcHour);
  const media: MediaStat[] = [
    { id: "a", caption: "", format: "reel", at: at(1, 21), reach: 1000, interactions: 100, hasInsights: true },
    { id: "b", caption: "", format: "reel", at: at(2, 21), reach: 3000, interactions: 300, hasInsights: true },
    { id: "c", caption: "", format: "reel", at: at(3, 21), reach: 0, interactions: 200, hasInsights: false },
    { id: "d", caption: "", format: "carrossel", at: at(4, 15), reach: 800, interactions: 60, hasInsights: true },
    { id: "e", caption: "", format: "foto", at: at(5, 15), reach: 500, interactions: 20, hasInsights: true },
  ];

  it("médias por formato ignoram alcance desconhecido", () => {
    const { byFormat } = aggregateMedia(media);
    expect(byFormat.reel).toEqual({ count: 3, avgReach: 2000, avgInteractions: 200 });
    expect(byFormat.carrossel).toEqual({ count: 1, avgReach: 800, avgInteractions: 60 });
    expect(byFormat.foto.count).toBe(1);
  });

  it("agrupa por hora local de Brasília e ordena o top por interações", () => {
    const { byHour, topMedia } = aggregateMedia(media);
    expect(byHour).toEqual([
      { hour: 12, avgInteractions: 40, count: 2 },
      { hour: 18, avgInteractions: 200, count: 3 },
    ]);
    expect(topMedia.map((m) => m.id)).toEqual(["b", "c", "a", "d", "e"]);
  });

  it("horário preferido só com amostra mínima", () => {
    const { byHour } = aggregateMedia(media);
    expect(preferredHours(byHour)).toEqual([18]);
    // 12h não passa da média da página por folga suficiente: não vira "melhor horário".
    expect(preferredHours(byHour, 2)).toEqual([18]);
    expect(preferredHours(undefined)).toEqual([]);
  });

  it("horário na média da página não vira melhor horário, nem com amostra boa", () => {
    // Página real: as 13h têm 6 posts, mas rendem um pouco abaixo da média (60). As 11h só têm 2 posts.
    const byHour = [
      { hour: 9, avgInteractions: 55.5, count: 2 },
      { hour: 11, avgInteractions: 131, count: 2 },
      { hour: 12, avgInteractions: 40.3, count: 3 },
      { hour: 13, avgInteractions: 57.7, count: 6 },
      { hour: 20, avgInteractions: 127, count: 1 },
      { hour: 21, avgInteractions: 27, count: 3 },
      { hour: 22, avgInteractions: 37, count: 2 },
      { hour: 23, avgInteractions: 88, count: 1 },
    ];
    expect(preferredHours(byHour)).toEqual([]);
    // Com 3 posts às 13h rendendo bem acima da média, aí sim.
    expect(preferredHours([...byHour.filter((h) => h.hour !== 13), { hour: 13, avgInteractions: 90, count: 3 }])).toEqual([13]);
  });

  it("bestSlot usa o horário real quando há; sem ele mantém a regra padrão", () => {
    const now = Date.UTC(2026, 10, 25, 18); // quarta 15h em Brasília
    const slot = bestSlot(now, undefined, [], [20]);
    expect(new Date(slot - 3 * 3600000).getUTCHours()).toBe(20);
    expect(bestSlot(now)).toBe(bestSlot(now, undefined, [], []));
  });

  it("toMediaStat corta a legenda em 140 e usa curtidas+comentários sem insights", () => {
    const s = toMediaStat(
      { id: "x", caption: "a".repeat(300), media_type: "IMAGE", like_count: 7, comments_count: 3, timestamp: "2026-11-20T21:00:00+0000" },
      null,
    );
    expect(s.caption.length).toBe(140);
    expect(s.interactions).toBe(10);
    expect(s.hasInsights).toBe(false);
    expect(s.at).toBe(Date.UTC(2026, 10, 20, 21));
  });
});

describe("montagem da publicação", () => {
  const base = { render: { status: "preview" } };
  const url = (i: number) => `https://exemplo.convex.cloud/api/storage/${i}`;

  it("2+ slides viram CAROUSEL com filhos is_carousel_item", () => {
    const plan = publishPlan({ ...base, format: "carrossel", slides: [{}, {}, {}], aspect: "4:5", slideImageUrls: [url(1), url(2), url(3)] });
    expect(plan).toEqual({ kind: "carousel", imageUrls: [url(1), url(2), url(3)] });
    expect(carouselChildPayload(url(1))).toEqual({ image_url: url(1), is_carousel_item: true });
    expect(carouselPayload(["c1", "c2", "c3"], "legenda")).toEqual({ media_type: "CAROUSEL", children: "c1,c2,c3", caption: "legenda" });
  });

  it("1 slide vira IMAGE", () => {
    expect(publishPlan({ ...base, format: "foto", slides: [{}], aspect: "1:1", slideImageUrls: [url(1)] })).toEqual({
      kind: "image",
      imageUrl: url(1),
    });
  });

  it("slides sem imagens geradas, 9:16 no feed ou URL não pública bloqueiam com motivo", () => {
    expect(publishPlan({ ...base, format: "carrossel", slides: [{}, {}], aspect: "4:5", slideImageUrls: [url(1)] }).kind).toBe("none");
    expect(publishPlan({ ...base, format: "carrossel", slides: [{}, {}], aspect: "9:16", slideImageUrls: [url(1), url(2)] })).toMatchObject({
      kind: "none",
      reason: expect.stringContaining("9:16"),
    });
    expect(publishPlan({ ...base, format: "foto", imageTakeUrls: ["/demo/burger.jpg"] }).kind).toBe("none");
  });

  it("capa do Reel sai de um quadro com o texto já na tela (não do quadro 0)", () => {
    expect(reelPayload("https://cdn/x.mp4", "oi")).toMatchObject({ media_type: "REELS", thumb_offset: "1200" });
  });

  it("feed sem slides gerados não publica a foto crua quando há texto (gancho ou texto do corte)", () => {
    const photo = "https://cdn/burger.jpg";
    expect(publishPlan({ ...base, format: "foto", imageTakeUrls: [photo], hook: "Hoje tem!", takes: [{ overlay: "" }] })).toMatchObject({
      kind: "none",
      reason: expect.stringContaining("texto"),
    });
    expect(publishPlan({ ...base, format: "foto", imageTakeUrls: [photo], hook: " ", takes: [{ overlay: "Batata nova" }] }).kind).toBe("none");
    expect(publishPlan({ ...base, format: "foto", imageTakeUrls: [photo], hook: "", takes: [{ overlay: " " }] })).toEqual({ kind: "image", imageUrl: photo });
  });

  it("Reel usa o MP4 renderizado e nunca os slides", () => {
    expect(publishPlan({ format: "reel", render: { status: "pronto", url: "https://cdn/x.mp4" }, slides: [{}] })).toEqual({
      kind: "reel",
      videoUrl: "https://cdn/x.mp4",
    });
    expect(publishPlan({ format: "reel", render: { status: "preview" } }).kind).toBe("none");
  });

  it("carrossel recusa menos de 2 ou mais de 20 filhos", () => {
    expect(() => carouselPayload(["c1"], "x")).toThrow();
    expect(() => carouselPayload(Array.from({ length: 21 }, (_, i) => `c${i}`), "x")).toThrow();
  });
});

describe("trava antes de publicar", () => {
  const business = { goal: "Mais pedidos no WhatsApp", ctas: { whatsapp: "5541999999999" } };
  const post = (caption: string, slideText = "") => ({
    caption,
    hook: "Smash na chapa",
    hashtags: ["#curitiba"],
    takes: [{ overlay: "" }],
    slides: [{ layers: [{ text: slideText }] }],
  });

  it("bloqueia promessa não cadastrada, inclusive em texto de slide", () => {
    const profile = profileTextOf(business, []);
    expect(publishGate(post("Hoje tem desconto!"), profile)).toContain("desconto");
    expect(publishGate(post("Burger na brasa", "Frete grátis hoje"), profile)).toMatch(/grátis|sem taxa/);
  });

  it("libera quando a oferta está na base de conhecimento ou não há promessa", () => {
    const profile = profileTextOf(business, [{ kind: "oferta", text: "Quinta: 10% de desconto no combo" }]);
    expect(publishGate(post("Quinta tem desconto no combo"), profile)).toBeNull();
    expect(publishGate(post("Burger na brasa, do jeito da casa"), profileTextOf(business, []))).toBeNull();
  });

  it("post com slides checa só o que vai ao ar (legenda + slides), não os textos dos cortes", () => {
    const p = { ...post("Burger na brasa"), takes: [{ overlay: "50% off hoje" }] };
    expect(publishGate(p, profileTextOf(business, []))).toBeNull();
    expect(publishGate({ ...p, slides: undefined }, profileTextOf(business, []))).toContain("% off");
  });

  it("clichê não bloqueia (é só aviso no editor)", () => {
    expect(publishGate(post("Venha conferir nosso burger"), profileTextOf(business, []))).toBeNull();
  });
});
