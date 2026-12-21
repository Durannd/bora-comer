// Quando o story sai e por quê, a arte e a retomada sem duplicar. Lógica pura.
import { describe, expect, it } from "vitest";
import { comporArte } from "../convex/lib/arte";
import { assuntoNaJanela, enquadrar } from "../convex/lib/direcao";
import { comporStory } from "../convex/lib/storyArte";
import { slideTexts, type Slide } from "../convex/lib/slides";
import {
  coverForStory, decideStory, horaEscrita, storyExpira, mvhdSeconds, STORY_IMAGE_ID, STORY_SAFE, storyErrorText, storyLine, storyPayload, storyPhrase, storyRecovery, storySlide, type StoryInput,
} from "../convex/lib/stories";

const at = (s: string) => Date.parse(`${s}:00-03:00`);
const H = 3600000;
// Quarta, 16/12/2026. Restaurante: janela de stories de segunda a quinta às 20h.
const base: StoryInput = { now: at("2026-12-16T17:30"), niche: "restaurante", texto: "Novo prato no cardápio", format: "foto", recentes: [] };

describe("decideStory", () => {
  it("espera a próxima janela de stories do ramo", () => {
    expect(decideStory(base)).toMatchObject({ quando: "depois", at: at("2026-12-16T20:00") });
  });
  it("já está na janela: agora", () => {
    expect(decideStory({ ...base, now: at("2026-12-16T20:10") })).toMatchObject({ quando: "agora" });
  });
  it("nas horas boas da própria conta: agora", () => {
    const d = decideStory({ ...base, horasBoas: [17] });
    expect(d).toMatchObject({ quando: "agora" });
    expect(d.motivo).toMatch(/seus posts/);
  });
  it("fala de hoje ou tem prazo perto: agora", () => {
    expect(decideStory({ ...base, texto: "Só hoje tem feijoada" })).toMatchObject({ quando: "agora" });
    expect(decideStory({ ...base, deadline: base.now + 2 * H })).toMatchObject({ quando: "agora" });
    expect(decideStory({ ...base, texto: "Combo (válido até 16/12/2026)" })).toMatchObject({ quando: "agora" });
  });
  it("prazo vencido: não publica", () => {
    expect(decideStory({ ...base, deadline: base.now - 1 }).quando).toBe("nao");
    expect(decideStory({ ...base, texto: "Combo (válido até 15/12/2026)" }).quando).toBe("nao");
  });
  it("nunca de madrugada; post de hoje que sai tarde demais não vira story amanhã", () => {
    const d = decideStory({ ...base, now: at("2026-12-17T01:00") });
    expect(d.quando).toBe("depois");
    if (d.quando === "depois") expect(new Date(d.at - 3 * H).getUTCHours()).toBeGreaterThanOrEqual(7);
    expect(decideStory({ ...base, now: at("2026-12-16T23:30"), texto: "Hoje tem música ao vivo" }).quando).toBe("nao");
  });
  it("não cola em outro story e respeita a casa fechada", () => {
    const d = decideStory({ ...base, recentes: [at("2026-12-16T19:30")] });
    expect(d.quando === "nao" || Math.abs(d.at - at("2026-12-16T19:30")) >= 2 * H).toBe(true);
    const day = [{ open: 11 * 60, close: 15 * 60 }];
    const closed = decideStory({ ...base, hours: { 0: [], 1: day, 2: day, 3: day, 4: day, 5: day, 6: [] } });
    expect(closed).toMatchObject({ quando: "depois" });
    if (closed.quando === "depois") expect(closed.at).toBeGreaterThan(at("2026-12-17T07:00"));
  });
  it("vídeo fora de 3 a 60 segundos: não publica e diz por quê", () => {
    expect(decideStory({ ...base, format: "reel", segundos: 72 })).toEqual({ quando: "nao", motivo: "o vídeo tem 72 segundos, e story aceita até 60" });
    expect(decideStory({ ...base, format: "reel", segundos: 2 }).quando).toBe("nao");
    expect(decideStory({ ...base, format: "reel", segundos: 20 }).quando).not.toBe("nao");
  });
  it("a linha para o dono diz quando e por quê, sem travessão nem promessa", () => {
    const line = storyLine(decideStory(base), base.now);
    expect(line).toMatch(/^Vai também para os stories, hoje 20h: /);
    expect(line).not.toMatch(/[—–]|alcance|garant/);
    expect(storyLine({ quando: "nao", motivo: "x" }, base.now)).toBe("Este post não vai para os stories: x.");
  });
});

describe("story avulso: a hora combina com o que está escrito", () => {
  // Sábado, 19/12/2026, almoço até as 15h.
  const sabado: StoryInput = { ...base, avulso: true, now: at("2026-12-19T11:00"), texto: "" };
  it("“até as 15h” sai com tempo de a pessoa chegar", () => {
    const d = decideStory({ ...sabado, texto: "Feijoada no almoço\nAberto até as 15h" });
    expect(d.quando === "nao" ? Infinity : d.at).toBeLessThanOrEqual(at("2026-12-19T14:00"));
    expect(decideStory({ ...sabado, now: at("2026-12-19T14:20"), texto: "Aberto até as 15h" })).toMatchObject({ quando: "agora" });
  });
  it("dia que não é hoje não vira “fala de hoje”; o dia de hoje e amanhã saem hoje", () => {
    expect(JSON.stringify(decideStory({ ...sabado, texto: "Sexta é dia de smash" }))).not.toMatch(/fala de hoje/);
    expect(decideStory({ ...sabado, texto: "Sábado é dia de smash" })).toMatchObject({ quando: "agora", motivo: expect.stringContaining("fala de hoje") });
    expect(decideStory({ ...sabado, texto: "Amanhã tem feijoada" })).toMatchObject({ quando: "agora", motivo: expect.stringContaining("fala de amanhã") });
  });
  it("casa fechada hoje e amanhã de dia: espera abrir, e o OK sempre tem uma hora", () => {
    // Segunda, 21/12/2026, 14h21: a casa só abre na terça às 18h, mais de 20 horas depois.
    const noite = [{ open: 18 * 60, close: 23 * 60 + 30 }];
    const segunda: StoryInput = { ...sabado, now: at("2026-12-21T14:21"), texto: "Burger de costela", hours: { 0: noite, 1: [], 2: noite, 3: noite, 4: noite, 5: noite, 6: noite } };
    expect(decideStory(segunda)).toEqual({ quando: "depois", at: at("2026-12-22T15:00"), motivo: "é perto da hora em que a casa volta a abrir" });
    expect(decideStory({ ...segunda, avulso: false }).quando).toBe("nao");
    const nunca = { 0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] };
    expect(decideStory({ ...segunda, hours: nunca }).quando).toBe("agora");
    expect(decideStory({ ...segunda, now: at("2026-12-21T23:00"), texto: "Hoje tem música ao vivo" })).toMatchObject({ quando: "agora" });
    expect(decideStory({ ...segunda, deadline: segunda.now - 1 }).quando).toBe("nao");
  });
  it("prazo e hora escrita", () => {
    expect(horaEscrita("só hoje até 22h30", sabado.now)).toBe(at("2026-12-19T22:30"));
    expect(horaEscrita("até 15:00", sabado.now)).toBe(at("2026-12-19T15:00"));
    expect(horaEscrita("até 50 reais", sabado.now)).toBeNull();
    expect(storyExpira("Hoje até as 15h", sabado.now)).toBe(at("2026-12-19T15:00"));
    expect(storyExpira("Amanhã tem feijoada", sabado.now)).toBeLessThan(at("2026-12-20T00:00"));
    expect(storyExpira("Aberto até as 15h", sabado.now)).toBeNull();
  });
});

describe("arte", () => {
  const slide = comporArte({ estilo: "cartaz", cenas: [{ mediaId: "a", texto: "Três bolsas" }, { mediaId: "b", texto: "Azul" }], marca: "Loja", semente: 3 })[0];
  const boxOf = (l: Slide["layers"][number]) => (l.kind === "imagem" ? l.h : l.kind === "texto" ? (l.estilo?.h ?? 0) : 0);
  it.each(["4:5", "1:1", "9:16"] as const)("%s: tudo na área que o Instagram não cobre, imagem sem corte", (aspect) => {
    for (const s of [slide, { mediaId: "a", layers: [] } as Slide]) {
      const art = storySlide({ slide: s, aspect, caption: "Bolsa azul feita à mão. Vem ver!", marca: "Casa Nova", imagens: 2 });
      for (const l of art.layers) {
        expect(l.y - boxOf(l) / 2).toBeGreaterThanOrEqual(STORY_SAFE.top - 1e-9);
        expect(l.y + boxOf(l) / 2).toBeLessThanOrEqual(STORY_SAFE.bottom + 1e-9);
      }
      const img = art.layers.find((l) => l.kind === "imagem");
      expect(img).toMatchObject({ mediaId: STORY_IMAGE_ID });
      const [w, h] = aspect.split(":").map(Number);
      if (img?.kind === "imagem") expect((img.h * 1920) / (img.w * 1080)).toBeCloseTo(h / w, 5);
    }
  });
  it("foto sem nada escrito ganha a primeira frase da legenda; com texto, não repete", () => {
    expect(slideTexts(storySlide({ slide: { layers: [] }, aspect: "4:5", caption: "Bolsa azul 💙. Vem!", marca: "Loja", imagens: 1 }))).toContain("Bolsa azul.");
    expect(slideTexts(storySlide({ slide, aspect: "4:5", caption: "Outra coisa.", marca: "Casa", imagens: 2 }))).toEqual(["Casa", "Mais fotos no nosso perfil"]);
    expect(storyPhrase("x".repeat(200))).toBe("");
  });
  it("o convite para arrastar não vai para o story", () => {
    expect(slideTexts(slide).join(" ")).toMatch(/Arrasta/);
    expect(slideTexts(coverForStory(slide)!).join(" ")).not.toMatch(/Arrasta/);
    expect(coverForStory({ layers: [] })).toBeNull();
  });
});

describe("publicação", () => {
  it("sem legenda no envio", () => {
    expect(storyPayload({ imageUrl: "a" })).toEqual({ media_type: "STORIES", image_url: "a" });
    expect(storyPayload({ videoUrl: "a" })).toEqual({ media_type: "STORIES", video_url: "a" });
  });
  it("retomada nunca publica duas vezes", () => {
    expect(storyRecovery("PUBLISHED", 0, H)).toBe("feito");
    expect(storyRecovery("FINISHED", 0, H)).toBe("publicar");
    expect(storyRecovery("ERROR", 0, H)).toBe("recriar");
    expect(storyRecovery("IN_PROGRESS", 0, H)).toBe("esperar");
    expect(storyRecovery(undefined, 0, H)).toBe("esperar");
  });
  it("lê a duração do cabeçalho do vídeo", () => {
    const b = new Uint8Array(60);
    b.set([0x6d, 0x76, 0x68, 0x64], 12);
    const v = new DataView(b.buffer);
    v.setUint32(16 + 12, 1000);
    v.setUint32(16 + 16, 72500);
    expect(mvhdSeconds(b)).toBe(72.5);
    expect(mvhdSeconds(new Uint8Array(40))).toBeUndefined();
  });
  it("o motivo da falha não traz termo técnico nem manda mexer no post", () => {
    for (const raw of ['Instagram HTTP 400: {"error":{"code":190}}', "Instagram HTTP 500", "x", "Arte do story: HTTP 502"]) expect(storyErrorText(raw)).not.toMatch(/HTTP|code|post|[—–]/);
  });
});

describe("rosto na arte do story avulso", () => {
  // Medida real da foto que saiu com a frase em cima do rosto (19/12).
  const foto = { w: 3072, h: 4096, foco: { x: 0.105, y: 0.508, w: 0.79, h: 0.467 }, rosto: { x: 0.34, y: 0.21, w: 0.22, h: 0.2 } };
  it.each([
    ["uma pessoa atrás do produto", foto],
    ["rosto grande no centro", { w: 3, h: 4, foco: { x: 0.1, y: 0.1, w: 0.8, h: 0.85 }, rosto: { x: 0.2, y: 0.2, w: 0.6, h: 0.45 } }],
    ["grupo deitado", { w: 4, h: 3, foco: { x: 0.3, y: 0.5, w: 0.4, h: 0.4 }, rosto: { x: 0.1, y: 0.1, w: 0.8, h: 0.3 } }],
  ])("%s: nenhuma frase cai no rosto", (_, f) => {
    const vistas = new Set<string>();
    for (let semente = 0; semente < 60; semente++) {
      const { slide, composicao } = comporStory({ frase: "Vinho tinto na loja", apoio: "Peça pelo WhatsApp", foto: f, nicho: "loja", semente });
      vistas.add(composicao);
      const img = slide.layers.find((l) => l.kind === "imagem")! as { x: number; y: number; w: number; h: number; modo: "medio"; foco: typeof f.foco };
      const r = assuntoNaJanela(enquadrar(f, { w: img.w * 1080, h: img.h * 1920 }, img.foco, img.modo), f.rosto);
      const topo = img.y - img.h / 2 + r.y / 1920;
      const base = topo + r.h / 1920;
      for (const l of slide.layers) {
        if (l.kind !== "texto") continue;
        const h = l.estilo!.h!;
        expect(l.y + h / 2 <= topo + 0.001 || l.y - h / 2 >= base - 0.02, `${composicao} ${semente}`).toBe(true);
      }
    }
    expect(vistas.size).toBeGreaterThan(0);
  });
  it("a foto com uma pessoa ainda varia de desenho", () => {
    const usadas = new Set(Array.from({ length: 60 }, (_, semente) => comporStory({ frase: "Vinho tinto na loja", foto, nicho: "loja", semente }).composicao));
    expect(usadas.size).toBeGreaterThan(1);
  });
});
