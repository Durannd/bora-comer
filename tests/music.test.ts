// M2: música nos Reels pela Instagram Audio API. Escolha/pontuação, volume, ajuste à batida, pedido do chat,
// conexão (só demo usa a do servidor) e o caminho sem credencial (nada é buscado, o Reel segue sem música).
import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { envFallback } from "../convex/integrations";
import {
  audioConfiguration,
  cutStepSec,
  gatherCandidates,
  isAudioRefusal,
  moodFor,
  musicDecision,
  parseIgAudio,
  pickFbCreds,
  pickOptions,
  publishVia,
  reelHasVoice,
  sanitizeBpm,
  scoreCandidate,
  searchQueries,
  snapTakesToBeat,
  volumesFor,
  voicedTakes,
  type Candidate,
  type IgTrack,
} from "../convex/lib/music";

const modules = import.meta.glob("../convex/**/*.ts");

const cand = (over: Partial<Candidate> & { audioId: string }): Candidate => ({
  title: `Faixa ${over.audioId}`,
  artist: `Artista ${over.audioId}`,
  trending: false,
  mood: "animada",
  originalSound: false,
  durationMs: 60000,
  ...over,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("clima e buscas", () => {
  it("objetivo, etapa e conteúdo decidem o clima", () => {
    expect(moodFor({ objective: "venda" })).toBe("animada");
    expect(moodFor({ objective: "alcance", text: "Bastidor: como a gente prepara o pão" })).toBe("calma");
    expect(moodFor({ etapa: "prova_social", objective: "alcance" })).toBe("emotiva");
    expect(moodFor({ etapa: "educacao" })).toBe("calma");
  });

  it("começa pelas em alta e busca pelo gênero do negócio; com fala pede instrumental", () => {
    const burger = searchQueries({ niche: "Hamburgueria", objective: "venda" });
    expect(burger[0]).toEqual({ query: null, mood: "animada" });
    expect(burger.map((q) => q.query)).toContain("hip hop beat");
    expect(burger.length).toBeGreaterThanOrEqual(3);
    expect(burger.length).toBeLessThanOrEqual(4);
    const cafe = searchQueries({ niche: "Café", objective: "engajamento", text: "bastidor da torra", hasVoice: true });
    expect(cafe[1].query).toBe("lofi instrumental");
    expect(new Set(cafe.map((q) => q.query)).size).toBe(cafe.length);
  });
});

describe("pontuação e as 3 opções", () => {
  const ctx = { mood: "animada" as const, reelMs: 20000 };

  it("em alta ganha bônus; curta demais perde; som original vem depois", () => {
    expect(scoreCandidate(cand({ audioId: "1", trending: true }), ctx).score).toBeGreaterThan(scoreCandidate(cand({ audioId: "2" }), ctx).score);
    expect(scoreCandidate(cand({ audioId: "3", durationMs: 10000 }), ctx).score).toBeLessThan(scoreCandidate(cand({ audioId: "4" }), ctx).score);
    expect(scoreCandidate(cand({ audioId: "5", originalSound: true }), ctx).score).toBeLessThan(scoreCandidate(cand({ audioId: "6" }), ctx).score);
  });

  it("com o personagem falando, instrumental vence música com voz", () => {
    const voice = { ...ctx, hasVoice: true };
    const inst = scoreCandidate(cand({ audioId: "a", title: "Sunny Beat (Instrumental)" }), voice);
    const sung = scoreCandidate(cand({ audioId: "b", title: "Amor de Verão (feat. MC Fulano)" }), voice);
    expect(inst.score).toBeGreaterThan(sung.score);
    expect(inst.why).toContain("sem letra");
  });

  it("3 opções sem repetir artista, com pelo menos uma em alta", () => {
    const p = "https://cdn.example/p.mp3";
    const cands = [
      cand({ audioId: "1", artist: "X", title: "Party Groove", previewUrl: p }),
      cand({ audioId: "2", artist: "X", title: "Happy Dance", previewUrl: p }),
      cand({ audioId: "3", artist: "Y", title: "Summer Vibe", previewUrl: p }),
      cand({ audioId: "4", artist: "Z", title: "Upbeat Pop", previewUrl: p }),
      // Em alta mas com clima de outra faixa: nota menor, entra mesmo assim (preferência pelas em alta).
      cand({ audioId: "5", artist: "W", title: "Slow Piano", trending: true }),
      // Em alta e curta demais: nota negativa, nunca é forçada.
      cand({ audioId: "6", artist: "V", trending: true, durationMs: 5000 }),
    ];
    const out = pickOptions(cands, ctx);
    expect(out).toHaveLength(3);
    expect(new Set(out.map((s) => s.track.artist)).size).toBe(3);
    expect(out.map((s) => s.track.audioId)).toContain("5");
    expect(out.map((s) => s.track.audioId)).not.toContain("6");
  });

  it("o mesmo áudio em alta e numa busca conta uma vez, como em alta", () => {
    const out = pickOptions([cand({ audioId: "1" }), cand({ audioId: "1", trending: true })], ctx);
    expect(out).toHaveLength(1);
    expect(out[0].track.trending).toBe(true);
  });
});

describe("volume", () => {
  it("com fala a música fica baixa e a voz cheia; sem fala, música alta", () => {
    expect(volumesFor(true)).toEqual({ audio_volume: 35, video_volume: 100 });
    expect(volumesFor(false).audio_volume).toBe(80);
    expect(volumesFor(false).video_volume).toBeLessThan(50);
    expect(JSON.parse(audioConfiguration("123", true))).toEqual({ audio_id: "123", audio_volume: 35, video_volume: 100 });
  });

  it("narração com áudio também é voz", () => {
    expect(reelHasVoice(undefined)).toBe(false);
    expect(reelHasVoice({ lines: [], narration: [{ audioMs: 1200 }] })).toBe(true);
    expect(reelHasVoice({ lines: [{ text: "  " }] })).toBe(false);
  });
});

describe("ritmo", () => {
  it("BPM fora da faixa vira o dobro ou a metade", () => {
    expect(sanitizeBpm(240)).toBe(120);
    expect(sanitizeBpm(45)).toBe(90);
    expect(sanitizeBpm("x")).toBeUndefined();
  });

  it("fim de cada corte cai na grade da batida; corte com fala não mexe; foto fica entre 1,2 e 4 s", () => {
    const bpm = 120; // passo de 2 batidas = 1 s
    expect(cutStepSec(bpm)).toBe(1);
    const takes = [
      { kind: "image" as const, start: 0, end: 2.4 },
      { kind: "video" as const, start: 3, end: 5.3, durationSec: 10, locked: true },
      { kind: "image" as const, start: 0, end: 1.3 },
      { kind: "video" as const, start: 1, end: 2.2, durationSec: 30 },
    ];
    const out = snapTakesToBeat(takes, bpm);
    expect(out[1]).toBe(takes[1]);
    let t = 0;
    for (const [i, take] of out.entries()) {
      t += take.end - take.start;
      if (i !== 1 && i !== 0) expect(Math.abs(t - Math.round(t))).toBeLessThan(0.02);
      if (take.kind === "image") {
        expect(take.end - take.start).toBeGreaterThanOrEqual(1.2);
        expect(take.end - take.start).toBeLessThanOrEqual(4);
      }
    }
    expect(out[0].end).toBe(2);
  });

  it("vídeo nunca passa do que a cena tem", () => {
    const out = snapTakesToBeat([{ kind: "video" as const, start: 4, end: 5.4, durationSec: 5.5 }], 70);
    expect(out[0].end).toBeLessThanOrEqual(5.5);
  });

  it("cortes com fala: gancho do personagem, PiP e narração", () => {
    const set = voicedTakes({
      lines: [
        { slot: "gancho", text: "Oi" },
        { slot: "pip", text: "Olha", takeIndex: 2 },
      ],
      narration: [{ slot: "corte", takeIndex: 3, audioMs: 900 }],
    });
    expect([...set].sort()).toEqual([0, 2, 3]);
  });
});

describe("pedido do chat", () => {
  const t = (id: string, mood: IgTrack["mood"]): IgTrack => ({ audioId: id, title: `T${id}`, artist: "A", trending: false, mood });
  const audio = { ig: t("1", "calma"), options: [t("1", "calma"), t("2", "calma"), t("3", "animada")] };

  it('"troca a música" vai para a próxima opção', () => {
    expect(musicDecision(audio, "proxima")).toMatchObject({ kind: "option", track: { audioId: "2" } });
  });
  it('"põe uma mais animada" usa a opção animada; sem ela, busca de novo', () => {
    expect(musicDecision(audio, "animada")).toMatchObject({ kind: "option", track: { audioId: "3" } });
    expect(musicDecision(audio, "emotiva")).toEqual({ kind: "search", mood: "emotiva" });
  });
  it('"sem música" tira; repetir dá erro', () => {
    expect(musicDecision(audio, "sem_musica")).toEqual({ kind: "off" });
    expect(musicDecision({ ...audio, off: true }, "sem_musica").kind).toBe("erro");
  });
  it("clique com audio_id fora das opções dá erro", () => {
    expect(musicDecision(audio, "proxima", "999").kind).toBe("erro");
  });
});

describe("publicação", () => {
  it("retomada usa a mesma conexão da tentativa anterior", () => {
    expect(publishVia({ hasMusic: true, fbAvailable: true })).toBe("facebook");
    expect(publishVia({ hasMusic: false, fbAvailable: true })).toBe("instagram");
    expect(publishVia({ hasMusic: true, fbAvailable: false })).toBe("instagram");
    // Tentativa anterior pelo Instagram Login: não troca para o Facebook no meio (o container é de lá).
    expect(publishVia({ hasMusic: true, fbAvailable: true, previous: {} })).toBe("instagram");
    expect(publishVia({ hasMusic: false, fbAvailable: true, previous: { via: "facebook" } })).toBe("facebook");
  });

  it("só recusa explícita tira a música; demora não", () => {
    expect(isAudioRefusal("Instagram recusou a mídia (ERROR)")).toBe(true);
    expect(isAudioRefusal("O Instagram ainda está processando a mídia. Tente publicar de novo em alguns minutos.")).toBe(false);
  });
});

describe("conexão da Página do Facebook", () => {
  it("a do servidor só vale para a demo; a do dono vai com o ID dele", () => {
    const env = { IG_FB_ACCESS_TOKEN: "EAAxyz", IG_FB_USER_ID: "1784" };
    expect(pickFbCreds({ hasClientRow: false, isDemo: true }, env)).toEqual({ token: "EAAxyz", igUserId: "1784", source: "servidor" });
    expect(pickFbCreds({ hasClientRow: false, isDemo: false }, env)).toBeNull();
    expect(pickFbCreds({ hasClientRow: true, isDemo: true, clientToken: "EAAdono" }, env)).toBeNull();
    expect(pickFbCreds({ hasClientRow: true, isDemo: false, clientToken: "EAAdono", clientIgUserId: "99" }, env)).toMatchObject({ igUserId: "99", source: "cliente" });
    expect(envFallback("instagram_fb", { isDemo: false })).toBeUndefined();
    expect(envFallback("instagram_fb", { isDemo: true })).toBe("IG_FB_ACCESS_TOKEN");
  });

  it("busca: lê a resposta do /ig_audio e uma busca com erro não derruba as outras", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("search_query=funk")) return new Response(JSON.stringify({ error: { message: "falhou" } }), { status: 400 });
      const trending = !url.includes("search_query");
      return new Response(
        JSON.stringify({
          audio: [
            {
              audio_id: trending ? "10" : "20",
              title: trending ? "Hit do Momento" : "Chill Beat",
              display_artist: "Fulano",
              duration_in_ms: 45000,
              audio_type: "music",
              download_url: "https://cdn.example/p.mp3",
              cover_artwork_thumbnail_uri: "https://cdn.example/c.jpg",
              is_ads_eligible: true,
            },
            { title: "sem id" },
          ],
        }),
        { status: 200 },
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const { candidates, errors } = await gatherCandidates({ token: "EAA", igUserId: "1" }, [
      { query: null, mood: "animada" },
      { query: "funk", mood: "animada" },
      { query: "chill beat", mood: "animada" },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/graph\.facebook\.com\/v23\.0\/ig_audio\?audio_type=music&user_id=1/);
    expect(errors).toEqual(["falhou"]);
    expect(candidates.map((c) => [c.audioId, c.trending])).toEqual([
      ["10", true],
      ["20", false],
    ]);
    expect(candidates[0]).toMatchObject({ previewUrl: "https://cdn.example/p.mp3", coverUrl: "https://cdn.example/c.jpg", durationMs: 45000 });
  });

  it("parse aceita o objeto de GET /{ig-audio-id} e ignora URL que não é https", () => {
    const [one] = parseIgAudio({ audio_id: "7", title: "X", download_url: "http://inseguro" }, { trending: false, mood: "calma" });
    expect(one.audioId).toBe("7");
    expect(one.previewUrl).toBeUndefined();
  });

  it("sem a Página conectada, a Nina não busca nada e o Reel fica como está", async () => {
    vi.stubEnv("IG_FB_ACCESS_TOKEN", "");
    vi.stubEnv("IG_FB_USER_ID", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const t = convexTest(schema, modules);
    const postId = await t.run(async (ctx) => {
      const businessId = await ctx.db.insert("businesses", {
        slug: "b",
        name: "B",
        niche: "Hamburgueria",
        city: "Curitiba, PR",
        neighborhood: "Centro",
        latitude: -25.4,
        longitude: -49.2,
        audience: "",
        tone: "",
        menuHighlights: [],
        ctas: {},
        goal: "",
        isDemo: true,
      });
      return ctx.db.insert("posts", {
        businessId,
        origin: "manual",
        title: "Reel",
        format: "reel",
        hook: "",
        takes: [],
        caption: "",
        hashtags: [],
        cta: { channel: "whatsapp", text: "" },
        audio: { kind: "original", name: "Som da chapa" },
        scheduledFor: Date.now() + 86400000,
        rationale: "",
        status: "aprovacao",
        render: { status: "preview" },
        createdAt: Date.now(),
      });
    });
    const out = await t.action(internal.music.pickForPost, { postId });
    expect(out.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    const post = await t.run((ctx) => ctx.db.get(postId));
    expect(post?.audio).toEqual({ kind: "original", name: "Som da chapa" });
  });
});
