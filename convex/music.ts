// Música nos Reels pela Instagram Audio API oficial (Facebook Login). A lógica (buscas, nota, volume,
// batida) mora em convex/lib/music.ts; aqui só I/O: buscar candidatos, ouvir as finalistas (Gemini, opcional),
// guardar as 3 opções no post e trocar a escolha. Usa a conexão do Instagram do dono; sem ela nada disso roda e o
// Reel sai como sempre (som original), com a UI explicando em uma linha.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx } from "./_generated/server";
import { instagramFbCreds, temMusica, type Rows } from "./ingest/credentials";
import { geminiJson, hasGemini } from "./lib/gemini";
import { consumeBudget } from "./lib/protect";
import {
  escolhaSegura,
  fetchIgAudio,
  MUSIC_CONNECT_HINT,
  searchIgAudio,
  gatherCandidates,
  heuristicBpm,
  moodFor,
  moodOfTrack,
  musicReason,
  pickOptions,
  reelHasVoice,
  sanitizeBpm,
  searchQueries,
  beatSnapKeepingVoice,
  tituloImproprio,
  toTrack,
  trackName,
  voicedTakes,
  type Candidate,
  type IgTrack,
  type Mood,
  type MusicContext,
} from "./lib/music";
import { igTrackValidator, moodValidator } from "./lib/musicValidators";
import { tenantAction, tenantMutation, tenantQuery, visibleToViewer, type Tenant } from "./lib/tenancy";

/** Prévia baixada para o Gemini ouvir: teto de tamanho (a prévia do Instagram tem ~30 s). */
const LISTEN_MAX_BYTES = 4 * 1024 * 1024;
/** download_url vale ~1,5 dia: renova depois de 20 h. */
export const PREVIEW_TTL_MS = 20 * 60 * 60 * 1000;

const editable = (p: Pick<Doc<"posts">, "status">) => p.status !== "publicado" && p.status !== "publicando" && p.status !== "rejeitado";

type Loaded = {
  post: Doc<"posts">;
  business: Doc<"businesses">;
  rows: Rows;
  takeMedia: Array<{ kind: "image" | "video"; durationSec?: number }>;
};

export const context = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<Loaded | null> => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const business = await ctx.db.get(post.businessId);
    if (!business) return null;
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
      .collect();
    const media = await Promise.all(post.takes.map((t) => ctx.db.get(t.mediaId)));
    return { post, business, rows, takeMedia: media.map((m) => ({ kind: m?.kind ?? "image", durationSec: m?.durationSec })) };
  },
});

/** Contexto da escolha a partir do post (objetivo, etapa, nicho, estilo, fala, duração). */
function musicContextOf(c: Loaded): MusicContext {
  const { post, business } = c;
  const reelSec = post.takes.reduce((s, t) => s + Math.max(0.8, t.end - t.start), 0) + (post.cta.text.trim() ? 2 : 0);
  return {
    objective: post.formatPlan?.objective,
    etapa: post.sourceRef?.kind === "nutricao" ? post.sourceRef.etapa : post.sourceRef?.kind === "contra_ataque" ? "oferta" : undefined,
    niche: business.niche,
    look: post.look?.id,
    format: post.format,
    text: `${post.title} ${post.hook} ${post.takes.map((t) => t.overlay).join(" ")}`,
    reelMs: Math.round(reelSec * 1000),
    hasVoice: reelHasVoice(post.characterScript),
  };
}

/** O Gemini ouve a prévia: BPM, se tem letra e o clima. Falha → null (fica a heurística). */
async function listen(track: Candidate): Promise<{ bpm?: number; instrumental?: boolean; mood?: Mood; impropria?: boolean } | null> {
  if (!hasGemini() || !track.previewUrl) return null;
  try {
    const res = await fetch(track.previewUrl, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > LISTEN_MAX_BYTES) return null;
    // O Instagram entrega a prévia como video/mp4, mas dentro só há áudio.
    const mimeType = (res.headers.get("content-type") || "audio/mpeg").split(";")[0].replace("video/mp4", "audio/mp4");
    if (!/^audio\//.test(mimeType)) return null;
    let bin = "";
    const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const out = await geminiJson<{ bpm?: number; instrumental?: boolean; mood?: string; impropria?: boolean }>({
      system: "Você ouve um trecho de música e descreve só o que ouve. Responda em JSON.",
      parts: [
        { text: "Qual o andamento (BPM) desta música, ela tem voz cantada (letra) e qual o clima: animada, calma ou emotiva? Marque impropria se a letra tiver palavrão, sexo, drogas, violência, política ou deboche: ela vai tocar no post de uma loja de bairro." },
        { inlineData: { mimeType, data: btoa(bin) } },
      ],
      schema: {
        type: "OBJECT",
        properties: {
          bpm: { type: "NUMBER" },
          instrumental: { type: "BOOLEAN" },
          mood: { type: "STRING", enum: ["animada", "calma", "emotiva"] },
          impropria: { type: "BOOLEAN" },
        },
        required: ["bpm", "instrumental", "mood", "impropria"],
      },
      temperature: 0,
      retries: 1,
      timeoutMs: 30000,
    });
    return {
      bpm: sanitizeBpm(out.bpm),
      instrumental: typeof out.instrumental === "boolean" ? out.instrumental : undefined,
      mood: out.mood === "animada" || out.mood === "calma" || out.mood === "emotiva" ? out.mood : undefined,
      impropria: typeof out.impropria === "boolean" ? out.impropria : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Nina escolhe a música do Reel: em alta + 2 a 3 buscas pelo clima/gênero, nota pura, 3 opções guardadas,
 * a melhor já escolhida. Na primeira escolha (vídeo ainda não gerado), os cortes sem fala caem na batida.
 * `mood` força o clima ("põe uma mais animada"). Sem o Instagram conectado, não faz nada. Só entra sozinha música
 * ouvida e limpa, ou sem letra: a lista em alta traz paródia política e letra pesada.
 */
export const pickForPost = internalAction({
  args: { postId: v.id("posts"), mood: v.optional(moodValidator) },
  handler: async (ctx, { postId, mood: forced }): Promise<{ ok: boolean; reason?: string }> => {
    const c: Loaded | null = await ctx.runQuery(internal.music.context, { postId });
    if (!c || c.post.format !== "reel" || !editable(c.post)) return { ok: false, reason: "post fora da fila" };
    const creds = await instagramFbCreds(c.rows, c.business);
    if (!creds) return { ok: false, reason: "sem conexão que alcance as músicas" };
    const mc = musicContextOf(c);
    const mood = forced ?? moodFor(mc);
    const { candidates: achadas, errors } = await gatherCandidates(creds, searchQueries(mc, mood));
    const candidates = achadas.filter((t) => !tituloImproprio(t));
    if (!candidates.length) {
      const reason = errors[0] ?? "o Instagram não devolveu músicas";
      // Token vencido (60 dias) ou Instagram fora: aparece em Conectar fontes e na prévia, nunca em silêncio.
      await ctx.runMutation(internal.music.setPickError, { postId, error: reason });
      if (errors.length && c.rows.some((r) => r.provider === "instagram_fb" && r.cipherText))
        await ctx.runMutation(internal.integrations.markSync, { businessId: c.post.businessId, provider: "instagram_fb", error: reason });
      return { ok: false, reason };
    }
    const scoredCtx = { ...mc, mood };
    let picked = pickOptions(candidates, scoredCtx);
    // Ouve as finalistas (BPM, letra, clima) e refaz a nota com o que ouviu.
    const heard = await Promise.all(picked.map((s) => listen(s.track)));
    const limpas = new Set(picked.flatMap((s, i) => (heard[i]?.impropria === false ? [s.track.audioId] : [])));
    const pesadas = new Set(picked.flatMap((s, i) => (heard[i]?.impropria ? [s.track.audioId] : [])));
    const tracks: Candidate[] = picked.map((s, i) => {
      const h = heard[i];
      const instrumental = h?.instrumental ?? s.track.instrumental;
      return {
        ...s.track,
        mood: h?.mood ?? moodOfTrack(s.track),
        bpm: h?.bpm ?? s.track.bpm ?? heuristicBpm(s.track),
        ...(instrumental !== undefined ? { instrumental } : {}),
      };
    });
    picked = escolhaSegura(pickOptions(tracks.filter((t) => !pesadas.has(t.audioId)), scoredCtx), candidates, limpas, pesadas, scoredCtx);
    if (!picked.length) return { ok: false, reason: "nenhuma música serviu para uma loja" };
    const options = picked.map((s) => toTrack(s.track));
    const reason = musicReason(picked[0], scoredCtx);
    await ctx.runMutation(internal.music.saveOptions, { postId, options, reason, voice: Boolean(mc.hasVoice) });
    return { ok: true };
  },
});

function selectedAudio(post: Doc<"posts">, track: IgTrack | null): Doc<"posts">["audio"] {
  if (!track)
    return { ...post.audio, kind: "original", name: "Som original do vídeo", ig: undefined, off: true, droppedAt: undefined };
  return { ...post.audio, kind: track.trending ? "em_alta" : "royalty_free", name: trackName(track), ig: track, off: undefined, droppedAt: undefined };
}

/** Ajuste dos cortes à batida (só antes do primeiro vídeo e uma vez por faixa). */
function beatPatch(post: Doc<"posts">, track: IgTrack, takeMedia: Array<{ kind: "image" | "video"; durationSec?: number }>) {
  if (!track.bpm || post.render.status !== "preview" || post.serverRender || post.audio.beatSyncedFor) return null;
  const locked = voicedTakes(post.characterScript);
  const snapped = beatSnapKeepingVoice(
    post.takes.map((t, i) => ({ ...t, kind: takeMedia[i]?.kind ?? "image", durationSec: takeMedia[i]?.durationSec, locked: locked.has(i) })),
    track.bpm,
    { hook: post.hook, cta: post.cta.text, lines: post.characterScript?.lines, narration: post.characterScript?.narration },
  );
  return snapped ? snapped.map(({ mediaId, start, end, overlay }) => ({ mediaId, start, end, overlay })) : null;
}

export const setPickError = internalMutation({
  args: { postId: v.id("posts"), error: v.string() },
  handler: async (ctx, { postId, error }) => {
    const post = await ctx.db.get(postId);
    if (post && editable(post)) await ctx.db.patch(postId, { audio: { ...post.audio, pickError: corta(error, 160) } });
  },
});

export const saveOptions = internalMutation({
  args: { postId: v.id("posts"), options: v.array(igTrackValidator), reason: v.string(), voice: v.boolean() },
  handler: async (ctx, { postId, options, reason, voice }) => {
    const post = await ctx.db.get(postId);
    if (!post || !editable(post) || !options.length) return;
    const track = options[0];
    const media = await Promise.all(post.takes.map((t) => ctx.db.get(t.mediaId)));
    const takes = beatPatch(
      post,
      track,
      media.map((m) => ({ kind: m?.kind ?? "image", durationSec: m?.durationSec })),
    );
    await ctx.db.patch(postId, {
      audio: {
        ...selectedAudio(post, track),
        options,
        reason: corta(reason, 240),
        fetchedAt: Date.now(),
        voice,
        pickError: undefined,
        ...(takes ? { beatSyncedFor: track.audioId } : {}),
      },
      ...(takes ? { takes } : {}),
    });
  },
});

/** Troca a música do post (uma das 3 opções) ou tira a música. Usado pela prévia e pelo chat. */
export async function applyMusicChoice(ctx: MutationCtx, post: Doc<"posts">, audioId: string | null): Promise<IgTrack | null> {
  if (!editable(post)) throw new ConvexError("Esse post já saiu da fila: a música não muda mais.");
  if (audioId === null) {
    await ctx.db.patch(post._id, { audio: selectedAudio(post, null) });
    return null;
  }
  const track = post.audio.options?.find((o) => o.audioId === audioId);
  if (!track) throw new ConvexError("Essa música não está entre as opções da Nina.");
  await ctx.db.patch(post._id, { audio: selectedAudio(post, track) });
  return track;
}

/** As músicas do Instagram estão disponíveis com a conexão que o dono já fez? */
export const status = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .collect();
    return { connected: await temMusica(ctx.db, rows, ctx.tenant.business) };
  },
});

async function ownPost(ctx: MutationCtx & { tenant: Tenant }, businessId: Id<"businesses">, postId: Id<"posts">) {
  const post = await ctx.db.get(postId);
  if (!post || post.businessId !== businessId || !visibleToViewer(post.createdByUserId, ctx.tenant.userId)) throw new ConvexError("Post não encontrado.");
  return post;
}

/** Botões da prévia: escolhe uma das 3 opções (audioId) ou "Sem música" (null). */
export const choose = tenantMutation({
  perm: "conteudo_criar",
  args: { postId: v.id("posts"), audioId: v.union(v.string(), v.null()) },
  handler: async (ctx, { businessId, postId, audioId }) => {
    const post = await ownPost(ctx, businessId, postId);
    await applyMusicChoice(ctx, post, audioId);
  },
});

/** "Buscar outras": a Nina procura de novo (opcionalmente com outro clima). */
export const suggestAgain = tenantMutation({
  perm: "conteudo_criar",
  args: { postId: v.id("posts"), mood: v.optional(moodValidator) },
  handler: async (ctx, { businessId, postId, mood }) => {
    const post = await ownPost(ctx, businessId, postId);
    if (post.format !== "reel" || !editable(post)) throw new ConvexError("Música só em Reel que ainda não saiu.");
    // Busca nova pode ouvir 3 prévias com o Gemini: conta no orçamento do dia (convidado da demo incluso).
    await consumeBudget(ctx, businessId, 1);
    await ctx.scheduler.runAfter(0, internal.music.pickForPost, { postId, ...(mood ? { mood } : {}) });
  },
});

async function postParaMusica(ctx: ActionCtx & { tenant: Tenant }, businessId: Id<"businesses">, postId: Id<"posts">) {
  const c: Loaded | null = await ctx.runQuery(internal.music.context, { postId });
  if (!c || c.post.businessId !== businessId || !visibleToViewer(c.post.createdByUserId, ctx.tenant.userId)) throw new ConvexError("Post não encontrado.");
  if (c.post.format !== "reel" || !editable(c.post)) throw new ConvexError("Música só em vídeo que ainda não saiu.");
  const creds = await instagramFbCreds(c.rows, c.business);
  if (!creds) throw new ConvexError(MUSIC_CONNECT_HINT);
  return { c, creds };
}

/** Busca da pessoa no acervo do Instagram. Sem termo, as que estão em alta agora. */
export const buscar = tenantAction({
  perm: "conteudo_criar",
  args: { postId: v.id("posts"), termo: v.string() },
  handler: async (ctx, { businessId, postId, termo }): Promise<IgTrack[]> => {
    const { creds } = await postParaMusica(ctx, businessId, postId);
    try {
      const achadas = await searchIgAudio(creds, { query: corta(termo.trim(), 80) || null, mood: "animada" });
      return achadas.filter((m) => !m.originalSound).slice(0, 25).map(toTrack);
    } catch {
      throw new ConvexError("O Instagram não respondeu à busca agora. Tente de novo em instantes.");
    }
  },
});

/** A faixa vem do Instagram pelo id, nunca do que o navegador mandou. */
export const usarDaBusca = tenantAction({
  perm: "conteudo_criar",
  args: { postId: v.id("posts"), audioId: v.string(), termo: v.optional(v.string()) },
  handler: async (ctx, { businessId, postId, audioId, termo }): Promise<void> => {
    const { c, creds } = await postParaMusica(ctx, businessId, postId);
    const mood = moodFor(musicContextOf(c));
    let faixa = await fetchIgAudio(creds, audioId, mood).catch((e: Error) => {
      console.warn("music.usarDaBusca", corta(e.message, 200));
      return null;
    });
    // O id sozinho nem sempre responde: a mesma busca em que a pessoa achou a música ainda traz a faixa.
    if (!faixa) {
      const query = corta((termo ?? "").trim(), 80) || null;
      faixa = (await searchIgAudio(creds, { query, mood }).catch(() => [])).find((m) => m.audioId === audioId) ?? null;
    }
    if (!faixa) throw new ConvexError("Não consegui pegar essa música no Instagram. Escolha outra.");
    await ctx.runMutation(internal.music.gravarEscolhida, { postId, faixa: toTrack(faixa) });
  },
});

export const gravarEscolhida = internalMutation({
  args: { postId: v.id("posts"), faixa: igTrackValidator },
  handler: async (ctx, { postId, faixa }) => {
    const post = await ctx.db.get(postId);
    if (!post) return;
    const outras = (post.audio.options ?? []).filter((o) => o.audioId !== faixa.audioId).slice(0, 4);
    const audio = { ...post.audio, options: [faixa, ...outras], reason: undefined, fetchedAt: Date.now(), pickError: undefined };
    await applyMusicChoice(ctx, { ...post, audio }, faixa.audioId);
  },
});

export const savePreviews = internalMutation({
  args: { postId: v.id("posts"), options: v.array(igTrackValidator) },
  handler: async (ctx, { postId, options }) => {
    const post = await ctx.db.get(postId);
    if (!post) return;
    const ig = post.audio.ig ? (options.find((o) => o.audioId === post.audio.ig!.audioId) ?? post.audio.ig) : undefined;
    await ctx.db.patch(postId, { audio: { ...post.audio, options, ...(ig ? { ig } : {}), fetchedAt: Date.now() } });
  },
});

/** A prévia (download_url) expira em ~1,5 dia: a tela pede para renovar quando abre um post antigo. */
export const refreshPreviews = tenantAction({
  perm: "conteudo_criar",
  args: { postId: v.id("posts") },
  handler: async (ctx, { businessId, postId }): Promise<{ ok: boolean }> => {
    const c: Loaded | null = await ctx.runQuery(internal.music.context, { postId });
    if (!c || c.post.businessId !== businessId || !c.post.audio.options?.length) return { ok: false };
    if (!visibleToViewer(c.post.createdByUserId, ctx.tenant.userId)) return { ok: false };
    if (c.post.audio.fetchedAt && Date.now() - c.post.audio.fetchedAt < PREVIEW_TTL_MS) return { ok: true };
    const creds = await instagramFbCreds(c.rows, c.business);
    if (!creds) return { ok: false };
    const fresh = await Promise.all(c.post.audio.options.map((o) => fetchIgAudio(creds, o.audioId, o.mood).catch(() => null)));
    const options = c.post.audio.options.map((o, i) => {
      const f = fresh[i];
      // Prévia nova (ou nenhuma: a antiga já expirou e a tela mostra "ouvir no Instagram").
      // Sem resposta nova, fica a prévia antiga (a tela cai no "Ouvir no Instagram" se ela não tocar).
      return { ...o, ...(f?.previewUrl ? { previewUrl: f.previewUrl } : {}), ...(f?.coverUrl ? { coverUrl: f.coverUrl } : {}), ...(f?.permalink ? { permalink: f.permalink } : {}) };
    });
    await ctx.runMutation(internal.music.savePreviews, { postId, options });
    return { ok: true };
  },
});

