// Story que acompanha o post: só sai depois que o post do feed foi ao ar de verdade, e nada que aconteça aqui mexe no
// post (nem derruba, nem publica de novo). A decisão, a arte e a retomada são puras, em lib/stories.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { instagramCreds, type Rows } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { temAcesso } from "./lib/acesso";
import { graphBase, preferredHours, publishTextOf } from "./lib/instagram";
import { activeTrack } from "./lib/music";
import { hasOwnHourData } from "./lib/postingTimes";
import { reelTimelineOf } from "./lib/render";
import { REEL_FPS } from "./lib/reel";
import type { Slide } from "./lib/slides";
import {
  coverForStory,
  decideStory,
  mvhdSeconds,
  STORY_IMAGE_ID,
  STORY_MAX_TRIES,
  storyErrorText,
  storyLine,
  storyPayload,
  storyRecovery,
  storySlide,
  videoProblem,
  type StoryDecision,
  type StoryInput,
} from "./lib/stories";
import { docMutation, tenantMutation, visibleToViewer } from "./lib/tenancy";
import { businessHours, graphPost, needsHandoff, serverRenderConfigured, waitContainer } from "./posts";
import { callRender, download } from "./render";

const MIN = 60000;
/** A action vive no máximo 10 minutos: depois disto ela morreu no meio. */
const STUCK_MS = 15 * MIN;
const LATE_MS = 24 * 60 * MIN;

type Story = NonNullable<Doc<"posts">["story"]>;
export type StoryContext = Omit<StoryInput, "now">;

/** O que a decisão precisa saber deste post. null = este negócio não publica story (desligado, demo ou sem Instagram). */
export async function storyContext(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">, business: Doc<"businesses"> | null): Promise<StoryContext | null> {
  if (!business || business.isDemo || business.publishStories === false || (await needsHandoff(ctx, business))) return null;
  // Foto e carrossel precisam da arte feita no servidor: sem ele, não promete o que não dá para fazer.
  if (post.format !== "reel" && !serverRenderConfigured()) return null;
  const snapshot = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", business._id))
    .order("desc")
    .first();
  const horas = preferredHours(snapshot?.byHour);
  const others = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", business._id))
    .order("desc")
    .take(60);
  return {
    niche: business.niche,
    hours: await businessHours(ctx, business._id),
    ...(post.deadline ? { deadline: post.deadline } : {}),
    texto: [post.title, post.hook, publishTextOf(post)].join("\n"),
    format: post.format,
    ...(post.format === "reel" ? { segundos: reelTimelineOf({ takes: post.takes.map((t) => ({ ...t, src: "", kind: "image" as const })), hook: post.hook, cta: post.cta.text }).total / REEL_FPS } : {}),
    recentes: others.flatMap((o) => {
      const s = o._id === post._id ? undefined : o.story;
      const at = s?.status === "publicado" ? s.publishedAt : s?.status === "esperando" || s?.status === "publicando" ? s.at : undefined;
      return at ? [at] : [];
    }),
    ...(hasOwnHourData(horas, snapshot?.mediaAnalyzed) ? { horasBoas: horas } : {}),
  };
}

const musicNote = (post: Pick<Doc<"posts">, "format" | "audio">) =>
  post.format === "reel" && activeTrack(post.audio) ? "No story, o vídeo vai sem a música do Instagram." : undefined;

export type StoryOffer = { decision: StoryDecision; line: string; note?: string };

/** O que dizer ao dono na aprovação, se o post sair em `at`. null = não se fala em story. */
export async function storyOffer(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">, at: number): Promise<StoryOffer | null> {
  const context = await storyContext(ctx, post, await ctx.db.get(post.businessId));
  if (!context) return null;
  const decision = decideStory({ ...context, now: at });
  const note = decision.quando === "nao" ? undefined : musicNote(post);
  return { decision, line: storyLine(decision, Date.now(), note), ...(note ? { note } : {}) };
}

// ---------- controles do dono ----------

/** Ajustes: "Publicar também nos stories" (ligada por padrão, em todos os planos). */
export const setEnabled = tenantMutation({
  perm: "conteudo_publicar",
  args: { enabled: v.boolean() },
  handler: async (ctx, { businessId, enabled }) => {
    await ctx.db.patch(businessId, { publishStories: enabled });
  },
});

/** Tira o story de um post já aprovado, até a hora em que ele sai. */
export const dismiss = docMutation("posts", "postId")({
  perm: "conteudo_publicar",
  args: {},
  handler: async (ctx) => {
    const post = ctx.doc;
    if (!visibleToViewer(post.createdByUserId, ctx.tenant.userId)) throw new ConvexError("Item não encontrado.");
    const status = post.story?.status;
    if (status === "publicando") throw new ConvexError("O story já está saindo agora.");
    if (status === "publicado") throw new ConvexError("O story já saiu. Para apagar, use o app do Instagram.");
    if (status !== "aprovado" && status !== "esperando") return;
    await dropImage(ctx, post.story);
    await ctx.db.patch(post._id, { story: { status: "dispensado" } });
  },
});

// ---------- depois que o post saiu ----------

async function dropImage(ctx: MutationCtx, story: Story | undefined) {
  if (story?.image) await ctx.storage.delete(story.image).catch(() => undefined);
}

async function giveUp(ctx: MutationCtx, post: Doc<"posts">, motivo: string) {
  await dropImage(ctx, post.story);
  await ctx.db.patch(post._id, { story: { status: "nao", motivo } });
}

/** Motivo para não publicar mais, conferido de novo a cada passo. */
function stopReason(post: Doc<"posts">, business: Doc<"businesses"> | null): string | null {
  if (post.status !== "publicado" || post.publishMode !== "instagram") return "o post não saiu no Instagram";
  if (!business) return "este negócio não publica stories";
  // Teste da equipe (testNow): só na conta da demo, que é a nossa.
  if (post.story?.teste) return business.isDemo ? null : "o teste só vale na conta da equipe";
  if (business.isDemo) return "este negócio não publica stories";
  if (business.publishStories === false) return "os stories estão desligados em Ajustes";
  if (!temAcesso(business)) return "o plano acabou antes da hora do story";
  return null;
}

/** O post acabou de sair: publica o story agora, marca a hora ou desiste (posts.patchInternal agenda isto). */
export const plan = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (post?.story?.status !== "aprovado") return;
    const business = await ctx.db.get(post.businessId);
    const stop = stopReason(post, business);
    if (stop) return giveUp(ctx, post, stop);
    const context = await storyContext(ctx, post, business);
    if (!context) return giveUp(ctx, post, "o Instagram não está conectado");
    const d = decideStory({ ...context, now: Date.now() });
    if (d.quando === "nao") return giveUp(ctx, post, d.motivo);
    await ctx.db.patch(postId, { story: { status: "esperando", at: d.at, motivo: d.motivo, tries: 0 } });
    await ctx.scheduler.runAt(d.at, internal.stories.publish, { postId, at: d.at });
  },
});

/** Só uma execução passa de "esperando" para "publicando"; o disparo vale só para a hora que o criou. */
export const claim = internalMutation({
  args: { postId: v.id("posts"), at: v.number() },
  handler: async (ctx, { postId, at }): Promise<{ startedAt: number; creationId?: string; creationAt?: number } | null> => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || story?.status !== "esperando" || story.at !== at) return null;
    const business = await ctx.db.get(post.businessId);
    const now = Date.now();
    const context = await storyContext(ctx, post, business);
    // Com um envio pela metade, só se confere: mudar de ideia aqui poderia esconder um story que já saiu.
    if (!story.creationId) {
      const late = !story.teste && (now - (post.publishedAt ?? now) > LATE_MS || (context && decideStory({ ...context, recentes: [], now }).quando === "nao"));
      const stop = stopReason(post, business) ?? (late ? "passou da hora em que o story ainda fazia sentido" : null);
      if (stop) {
        await giveUp(ctx, post, stop);
        return null;
      }
    }
    await ctx.db.patch(postId, { story: { ...story, status: "publicando", startedAt: now, tries: (story.tries ?? 0) + 1 } });
    await ctx.scheduler.runAfter(STUCK_MS, internal.stories.fail, { postId, startedAt: now, error: "Tempo esgotado" });
    return { startedAt: now, ...(story.creationId ? { creationId: story.creationId, creationAt: story.creationAt } : {}) };
  },
});

/** Guarda a arte pronta ou o envio criado, ANTES de publicar: a próxima tentativa continua daqui. */
export const progress = internalMutation({
  args: { postId: v.id("posts"), startedAt: v.number(), image: v.optional(v.id("_storage")), creationId: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, { postId, startedAt, image, creationId }): Promise<boolean> => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || story?.status !== "publicando" || story.startedAt !== startedAt) {
      if (image) await ctx.storage.delete(image).catch(() => undefined);
      return false;
    }
    const next: Story = { ...story, ...(image ? { image } : {}) };
    if (creationId === null) {
      delete next.creationId;
      delete next.creationAt;
    } else if (creationId) Object.assign(next, { creationId, creationAt: Date.now() });
    await ctx.db.patch(postId, { story: next });
    return true;
  },
});

export const done = internalMutation({
  args: { postId: v.id("posts"), startedAt: v.number(), mediaId: v.optional(v.string()) },
  handler: async (ctx, { postId, startedAt, mediaId }) => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || !story || story.startedAt !== startedAt) return;
    await dropImage(ctx, story);
    await ctx.db.patch(postId, {
      story: { status: "publicado", publishedAt: Date.now(), ...(story.motivo ? { motivo: story.motivo } : {}), ...(mediaId ? { mediaId } : {}) },
    });
    if (story.teste) return;
    await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, { businessId: post.businessId, kind: "auto", text: `O story do post *“${post.title}”* saiu no Instagram.` });
  },
});

/** Falhou: tenta de novo daqui a pouco, poucas vezes. O post do feed não é tocado. */
export const fail = internalMutation({
  args: { postId: v.id("posts"), startedAt: v.number(), error: v.string(), final: v.optional(v.boolean()) },
  handler: async (ctx, { postId, startedAt, error, final }) => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || story?.status !== "publicando" || story.startedAt !== startedAt) return;
    console.error("story:", error.slice(0, 300));
    const tries = story.tries ?? 1;
    if (!final && tries < STORY_MAX_TRIES) {
      const at = Date.now() + tries * 10 * MIN;
      await ctx.db.patch(postId, { story: { ...story, status: "esperando", at } });
      await ctx.scheduler.runAt(at, internal.stories.publish, { postId, at });
      return;
    }
    const motivo = final ? error : storyErrorText(error);
    await dropImage(ctx, story);
    await ctx.db.patch(postId, { story: { status: "erro", motivo } });
    if (story.teste) return;
    await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, {
      businessId: post.businessId,
      kind: "ok",
      text: `O post *“${post.title}”* está no ar, mas o story dele não saiu: ${motivo}.`,
    });
  },
});

export const publishData = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    const business = post ? await ctx.db.get(post.businessId) : null;
    if (!post || !business) return null;
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .collect();
    const first = post.slideImages?.[0];
    return {
      post,
      business,
      rows,
      coverUrl: first ? await ctx.storage.getUrl(first) : null,
      imageUrl: post.story?.image ? await ctx.storage.getUrl(post.story.image) : null,
    };
  },
});

type Data = { post: Doc<"posts">; business: Doc<"businesses">; rows: Doc<"integrations">[]; coverUrl: string | null; imageUrl: string | null };

/** Publica o story de um post que já está no ar. */
export const publish = internalAction({
  args: { postId: v.id("posts"), at: v.number() },
  handler: async (ctx, { postId, at }): Promise<void> => {
    const claimed: { startedAt: number; creationId?: string; creationAt?: number } | null = await ctx.runMutation(internal.stories.claim, { postId, at });
    if (!claimed) return;
    const { startedAt } = claimed;
    try {
      const data: Data | null = await ctx.runQuery(internal.stories.publishData, { postId });
      const creds = data ? await instagramCreds(data.rows as Rows, data.business) : null;
      if (!data || !creds) return await finalFail(ctx, postId, startedAt, "o Instagram não está mais conectado");
      const base = graphBase(creds.token);
      const user = encodeURIComponent(creds.igUserId);
      let creationId = claimed.creationId;
      if (creationId) {
        const status = await fetchJson<{ status_code?: string }>(
          `${base}/${encodeURIComponent(creationId)}?${new URLSearchParams({ fields: "status_code", access_token: creds.token })}`,
          {},
          20000,
          "Instagram",
        )
          .then((r) => r.status_code)
          .catch(() => undefined);
        const next = storyRecovery(status, claimed.creationAt ?? startedAt, Date.now());
        if (next === "feito") return void (await ctx.runMutation(internal.stories.done, { postId, startedAt }));
        if (next === "esperar") throw new Error("O Instagram ainda está processando o story");
        if (next === "recriar") {
          await ctx.runMutation(internal.stories.progress, { postId, startedAt, creationId: null });
          creationId = undefined;
        }
      }
      const reel = data.post.format === "reel";
      if (!creationId) {
        const media = reel ? await videoOf(data.post) : await imageOf(ctx, data, startedAt);
        if ("problem" in media) return await finalFail(ctx, postId, startedAt, media.problem);
        creationId = await graphPost(base, `${user}/media`, storyPayload(media), creds.token);
        if (!(await ctx.runMutation(internal.stories.progress, { postId, startedAt, creationId }))) return;
      }
      await waitContainer(base, creationId, creds.token, reel ? 20 : 10, reel ? 6000 : 3000);
      const mediaId = await graphPost(base, `${user}/media_publish`, { creation_id: creationId }, creds.token);
      await ctx.runMutation(internal.stories.done, { postId, startedAt, mediaId });
    } catch (error) {
      await ctx.runMutation(internal.stories.fail, { postId, startedAt, error: (error as Error).message.slice(0, 300) });
    }
  },
});

const finalFail = async (ctx: ActionCtx, postId: Id<"posts">, startedAt: number, error: string): Promise<void> => {
  await ctx.runMutation(internal.stories.fail, { postId, startedAt, error, final: true });
};

/** O próprio vídeo do Reel, se a duração couber num story (nunca cortado). */
async function videoOf(post: Doc<"posts">): Promise<{ videoUrl: string } | { problem: string }> {
  const url = post.render.status === "pronto" ? post.render.url : undefined;
  if (!url) return { problem: "o vídeo não está mais disponível" };
  const problem = videoProblem(await videoSeconds(url).catch(() => undefined));
  return problem ? { problem } : { videoUrl: url };
}

/** Duração real do MP4 lendo só os cabeçalhos (sem baixar o vídeo). Sem conseguir ler: undefined, e o Instagram confere. */
async function videoSeconds(url: string): Promise<number | undefined> {
  const read = async (from: number, size: number) => {
    const res = await fetch(url, { headers: { Range: `bytes=${from}-${from + size - 1}` }, signal: AbortSignal.timeout(15000) });
    // Servidor que ignora o intervalo mandaria o arquivo inteiro.
    if (res.status !== 206) {
      await res.body?.cancel();
      return null;
    }
    return new Uint8Array(await res.arrayBuffer());
  };
  let at = 0;
  for (let i = 0; i < 12; i++) {
    const head = await read(at, 16);
    if (!head || head.length < 16) return undefined;
    const view = new DataView(head.buffer, head.byteOffset);
    const type = String.fromCharCode(...head.slice(4, 8));
    if (type === "moov") {
      const body = await read(at, 256);
      return body ? mvhdSeconds(body) : undefined;
    }
    const size = view.getUint32(0) === 1 ? Number(view.getBigUint64(8)) : view.getUint32(0);
    if (size < 8) return undefined;
    at += size;
  }
  return undefined;
}

/** Arte 9:16 feita no servidor a partir da primeira imagem do post. Nova tentativa usa a que já está pronta. */
async function imageOf(ctx: ActionCtx, data: Data, startedAt: number): Promise<{ imageUrl: string } | { problem: string }> {
  if (data.imageUrl) return { imageUrl: data.imageUrl };
  const { post, business } = data;
  const slide = post.slides?.[0] as Slide | undefined;
  if (!slide || !data.coverUrl) return { problem: "não achei a imagem do post" };
  const aspect = post.aspect ?? "4:5";
  let coverUrl = data.coverUrl;
  const clean = coverForStory(slide);
  if (clean) {
    const { media } = await ctx.runMutation(internal.render.ensureSlides, { postId: post._id });
    coverUrl = await renderOne({ aspect, slides: [clean], media });
  }
  const art = storySlide({ slide, aspect, caption: post.caption, marca: business.name, imagens: post.slideImages?.length ?? 1 });
  const url = await renderOne({ aspect: "9:16", slides: [art], media: { [STORY_IMAGE_ID]: { url: coverUrl, kind: "image" } } });
  const image = await ctx.storage.store(await download(url, "image/jpeg", 60_000));
  if (!(await ctx.runMutation(internal.stories.progress, { postId: post._id, startedAt, image }))) throw new Error("Story interrompido");
  const imageUrl = await ctx.storage.getUrl(image);
  if (!imageUrl) throw new Error("Não achei a arte do story");
  return { imageUrl };
}

async function renderOne(inputProps: Record<string, unknown>): Promise<string> {
  const res = await callRender<{ urls: string[] }>("", { method: "POST", body: JSON.stringify({ kind: "slides", inputProps }), timeoutMs: 200_000 });
  if (!res.ok) throw new Error(`Arte do story: ${res.error}`);
  if (!res.data.urls?.[0]) throw new Error("Arte do story: resposta sem imagem");
  return res.data.urls[0];
}

/**
 * Só para teste da equipe, pelo terminal: põe nos stories da NOSSA conta (a da demo) um post que já saiu nela, agora.
 * Nunca publica na conta de um cliente.
 * npx convex run stories:testNow '{"postId":"..."}' --prod
 */
export const testNow = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<string> => {
    const post = await ctx.db.get(postId);
    if (!post) return "post não encontrado";
    if (!(await ctx.db.get(post.businessId))?.isDemo) return "não dá: o teste só vale na conta da equipe";
    if (post.status !== "publicado" || post.publishMode !== "instagram") return "não dá: o post não saiu no Instagram";
    const status = post.story?.status;
    if (status === "esperando" || status === "publicando" || status === "publicado") return `o story deste post já está como ${status}`;
    const at = Date.now();
    await ctx.db.patch(postId, { story: { status: "esperando", at, motivo: "teste da equipe", tries: 0, teste: true } });
    await ctx.scheduler.runAfter(0, internal.stories.publish, { postId, at });
    return "story pedido; acompanhe o campo story do post";
  },
});
