// Publicação de story no Instagram, um caminho só para os dois tipos: o que acompanha um post (só sai depois que o
// post do feed foi ao ar, e nada daqui mexe no post) e o avulso, pedido pelo dono (convex/storiesAvulsos).
// A decisão, a arte e a retomada são puras, em lib/stories. Os argumentos se chamam `postId` por causa dos disparos
// já agendados; podem trazer o id de um story avulso.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { instagramCreds, type Rows } from "./ingest/credentials";
import { fetchJson } from "./ingest/http";
import { temAcesso } from "./lib/acesso";
import { isMessagingChannel } from "./lib/messaging/types";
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
  storyExpira,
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
import { publicMediaUrl } from "./media";

const MIN = 60000;
/** A action vive no máximo 10 minutos: depois disto ela morreu no meio. */
const STUCK_MS = 15 * MIN;
const LATE_MS = 24 * 60 * MIN;

type Story = NonNullable<Doc<"posts">["story"]>;
type Alvo = Doc<"posts"> | Doc<"stories">;
const alvoId = v.union(v.id("posts"), v.id("stories"));
type AlvoId = Id<"posts"> | Id<"stories">;
const ehAvulso = (d: Alvo): d is Doc<"stories"> => "etapa" in d;
export type StoryContext = Omit<StoryInput, "now">;

/** O que a decisão precisa saber deste post. null = este negócio não publica story (desligado, demo ou sem Instagram). */
export async function storyContext(ctx: Pick<QueryCtx, "db">, post: Doc<"posts">, business: Doc<"businesses"> | null): Promise<StoryContext | null> {
  if (!business || business.isDemo || business.publishStories === false || (await needsHandoff(ctx, business))) return null;
  // Foto e carrossel precisam da arte feita no servidor: sem ele, não promete o que não dá para fazer.
  if (post.format !== "reel" && !serverRenderConfigured()) return null;
  return {
    niche: business.niche,
    hours: await businessHours(ctx, business._id),
    ...(post.deadline ? { deadline: post.deadline } : {}),
    texto: [post.title, post.hook, publishTextOf(post)].join("\n"),
    format: post.format,
    ...(post.format === "reel" ? { segundos: reelTimelineOf({ takes: post.takes.map((t) => ({ ...t, src: "", kind: "image" as const })), hook: post.hook, cta: post.cta.text }).total / REEL_FPS } : {}),
    recentes: await recentes(ctx, business._id, post._id),
    ...(await horasBoas(ctx, business._id)),
  };
}

/** O mesmo, para um story avulso: não depende do post nem da chave "Publicar também nos stories". */
export async function avulsoContext(ctx: Pick<QueryCtx, "db">, story: Doc<"stories">, business: Doc<"businesses">): Promise<StoryContext> {
  return {
    avulso: true,
    niche: business.niche,
    hours: await businessHours(ctx, business._id),
    texto: [story.pedido, story.frase, story.apoio].filter(Boolean).join("\n"),
    format: story.video ? "reel" : "foto",
    ...(story.video?.segundos !== undefined ? { segundos: story.video.segundos } : {}),
    recentes: await recentes(ctx, business._id, story._id),
    ...(await horasBoas(ctx, business._id)),
  };
}

/** Até quando o que está escrito na arte vale. "Hoje" só no pedido é a hora de postar, não o recado. */
export const prazoDoStory = (s: Pick<Doc<"stories">, "frase" | "apoio">, base: number) => storyExpira([s.frase, s.apoio].filter(Boolean).join("\n"), base);

async function horasBoas(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">): Promise<{ horasBoas?: number[] }> {
  const snapshot = await ctx.db
    .query("socialSnapshots")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .first();
  const horas = preferredHours(snapshot?.byHour);
  return hasOwnHourData(horas, snapshot?.mediaAnalyzed) ? { horasBoas: horas } : {};
}

/** Hora dos stories que já saíram há pouco ou estão marcados, dos dois tipos. */
async function recentes(ctx: Pick<QueryCtx, "db">, businessId: Id<"businesses">, menos: Alvo["_id"]): Promise<number[]> {
  const posts = await ctx.db
    .query("posts")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(60);
  const avulsos = await ctx.db
    .query("stories")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(40);
  return [...posts, ...avulsos].flatMap((o) => {
    const s = o._id === menos ? undefined : o.story;
    const at = s?.status === "publicado" ? s.publishedAt : s?.status === "esperando" || s?.status === "publicando" ? s.at : undefined;
    return at ? [at] : [];
  });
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

async function giveUp(ctx: MutationCtx, doc: Alvo, motivo: string) {
  if (ehAvulso(doc)) return naoSaiu(ctx, doc, "nao", motivo);
  await dropImage(ctx, doc.story);
  await ctx.db.patch(doc._id, { story: { status: "nao", motivo } });
}

/** Story avulso que não vai sair: quem pediu sempre fica sabendo, e ele deixa de contar no plano. */
async function naoSaiu(ctx: MutationCtx, doc: Doc<"stories">, status: "nao" | "erro", motivo: string) {
  await ctx.db.patch(doc._id, { etapa: "falhou", erro: motivo, approvedAt: undefined, story: { status, motivo }, updatedAt: Date.now() });
  await avisar(ctx, doc, `O story *“${doc.titulo}”* não saiu: ${motivo}. Ele está em Posts, e dá para tentar de novo.`);
}

/** Recado sobre um story avulso, na conversa de onde ele veio. Com `versao`, é a prévia: a arte e os botões vão junto. */
export async function avisar(ctx: MutationCtx, doc: Doc<"stories">, content: string, o: { versao?: number; kind?: "auto" } = {}): Promise<void> {
  const thread = doc.threadId ? await ctx.db.get(doc.threadId) : null;
  const channel = doc.channel ?? "web";
  const now = Date.now();
  if (thread) {
    const messageId = await ctx.db.insert("chatMessages", {
      threadId: thread._id,
      role: "assistant",
      content,
      status: "ok",
      createdAt: now,
      channel,
      ...(o.versao !== undefined ? { story: { id: doc._id, versao: o.versao } } : {}),
    });
    await ctx.db.patch(thread._id, { updatedAt: now });
    if (isMessagingChannel(channel)) return void (await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, { messageId }));
  }
  // Pedido no site: quem tem o Telegram ligado também recebe, menos na demo (uma conta para todos os visitantes).
  if ((await ctx.db.get(doc.businessId))?.isDemo) return;
  await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, { businessId: doc.businessId, kind: o.kind ?? "ok", text: content });
}

/** Motivo para não publicar mais, conferido de novo a cada passo. */
async function stopReason(ctx: Pick<QueryCtx, "db">, doc: Alvo, business: Doc<"businesses"> | null): Promise<string | null> {
  if (!business) return "este negócio não publica stories";
  if (ehAvulso(doc)) {
    if (doc.etapa !== "aprovado") return "ele não está mais aprovado";
    if (!temAcesso(business)) return "o plano acabou antes da hora do story";
    if (await needsHandoff(ctx, business)) return "o Instagram não está mais conectado";
    const prazo = prazoDoStory(doc, doc.approvedAt ?? doc.updatedAt);
    return prazo !== null && prazo < Date.now() ? "o prazo do que ele anuncia acabou antes" : null;
  }
  if (doc.status !== "publicado" || doc.publishMode !== "instagram") return "o post não saiu no Instagram";
  // Teste da equipe (testNow): só na conta da demo, que é a nossa.
  if (doc.story?.teste) return business.isDemo ? null : "o teste só vale na conta da equipe";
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
    const stop = await stopReason(ctx, post, business);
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
  args: { postId: alvoId, at: v.number() },
  handler: async (ctx, { postId, at }): Promise<{ startedAt: number; creationId?: string; creationAt?: number } | null> => {
    const doc = await ctx.db.get(postId);
    const story = doc?.story;
    if (!doc || story?.status !== "esperando" || story.at !== at) return null;
    const business = await ctx.db.get(doc.businessId);
    const now = Date.now();
    // Com um envio pela metade, só se confere: mudar de ideia aqui poderia esconder um story que já saiu.
    if (!story.creationId) {
      const stop = (await stopReason(ctx, doc, business)) ?? ((await atrasou(ctx, doc, business, now)) ? "passou da hora em que o story ainda fazia sentido" : null);
      if (stop) {
        await giveUp(ctx, doc, stop);
        return null;
      }
    }
    await ctx.db.patch(postId, { story: { ...story, status: "publicando", startedAt: now, tries: (story.tries ?? 0) + 1 } });
    await ctx.scheduler.runAfter(STUCK_MS, internal.stories.fail, { postId, startedAt: now, error: "Tempo esgotado" });
    return { startedAt: now, ...(story.creationId ? { creationId: story.creationId, creationAt: story.creationAt } : {}) };
  },
});

async function atrasou(ctx: MutationCtx, doc: Alvo, business: Doc<"businesses"> | null, now: number): Promise<boolean> {
  // O avulso sai na hora que o dono aprovou; só não vale mais se o disparo se perdeu por um dia.
  if (ehAvulso(doc)) return now - (doc.story?.at ?? now) > LATE_MS;
  if (doc.story?.teste) return false;
  const context = await storyContext(ctx, doc, business);
  return now - (doc.publishedAt ?? now) > LATE_MS || Boolean(context && decideStory({ ...context, recentes: [], now }).quando === "nao");
}

/** Guarda a arte pronta ou o envio criado, ANTES de publicar: a próxima tentativa continua daqui. */
export const progress = internalMutation({
  args: { postId: alvoId, startedAt: v.number(), image: v.optional(v.id("_storage")), creationId: v.optional(v.union(v.string(), v.null())) },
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
  args: { postId: alvoId, startedAt: v.number(), mediaId: v.optional(v.string()) },
  handler: async (ctx, { postId, startedAt, mediaId }) => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || !story || story.startedAt !== startedAt) return;
    await dropImage(ctx, story);
    await ctx.db.patch(postId, {
      story: { status: "publicado", publishedAt: Date.now(), ...(story.motivo ? { motivo: story.motivo } : {}), ...(mediaId ? { mediaId } : {}) },
    });
    if (ehAvulso(post)) return avisar(ctx, post, `O story *“${post.titulo}”* saiu no Instagram. Ele fica 24 horas no ar.`, { kind: "auto" });
    if (story.teste) return;
    await ctx.scheduler.runAfter(0, internal.messaging.notifyEvent, { businessId: post.businessId, kind: "auto", text: `O story do post *“${post.title}”* saiu no Instagram.` });
  },
});

/** Falhou: tenta de novo daqui a pouco, poucas vezes. O post do feed não é tocado. */
export const fail = internalMutation({
  args: { postId: alvoId, startedAt: v.number(), error: v.string(), final: v.optional(v.boolean()) },
  handler: async (ctx, { postId, startedAt, error, final }) => {
    const post = await ctx.db.get(postId);
    const story = post?.story;
    if (!post || story?.status !== "publicando" || story.startedAt !== startedAt) return;
    console.error("story:", corta(error, 300));
    const tries = story.tries ?? 1;
    if (!final && tries < STORY_MAX_TRIES) {
      const at = Date.now() + tries * 10 * MIN;
      await ctx.db.patch(postId, { story: { ...story, status: "esperando", at } });
      await ctx.scheduler.runAt(at, internal.stories.publish, { postId, at });
      return;
    }
    const motivo = final ? error : storyErrorText(error);
    if (ehAvulso(post)) return naoSaiu(ctx, post, "erro", motivo);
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

type Data = {
  doc: Alvo;
  business: Doc<"businesses">;
  rows: Doc<"integrations">[];
  /** Imagem do post, de onde sai a arte do story que o acompanha. */
  coverUrl: string | null;
  /** Arte 9:16 pronta (a do avulso é feita antes da aprovação). */
  imageUrl: string | null;
  videoUrl: string | null;
};

export const publishData = internalQuery({
  args: { postId: alvoId },
  handler: async (ctx, { postId }): Promise<Data | null> => {
    const doc = await ctx.db.get(postId);
    const business = doc ? await ctx.db.get(doc.businessId) : null;
    if (!doc || !business) return null;
    const rows = await ctx.db
      .query("integrations")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .collect();
    const url = (id: Id<"_storage"> | undefined) => (id ? ctx.storage.getUrl(id) : null);
    const base = { doc, business, rows };
    if (!ehAvulso(doc))
      return { ...base, coverUrl: await url(doc.slideImages?.[0]), imageUrl: await url(doc.story?.image), videoUrl: doc.format === "reel" ? reelUrl(doc) : null };
    const media = doc.mediaId ? await ctx.db.get(doc.mediaId) : null;
    const post = doc.postId ? await ctx.db.get(doc.postId) : null;
    return {
      ...base,
      coverUrl: null,
      imageUrl: await url(doc.image),
      videoUrl: !doc.video ? null : post ? reelUrl(post) : media?.storageId ? await url(media.storageId) : media?.publicPath ? publicMediaUrl(media.publicPath) : null,
    };
  },
});

const reelUrl = (post: Doc<"posts">) => (post.render.status === "pronto" ? (post.render.url ?? null) : null);

/** Publica o story: o do post que já está no ar ou o avulso que o dono aprovou. */
export const publish = internalAction({
  args: { postId: alvoId, at: v.number() },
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
      const { doc } = data;
      const video = ehAvulso(doc) ? Boolean(doc.video) : doc.format === "reel";
      if (!creationId) {
        const media = video ? await videoOf(data.videoUrl) : data.imageUrl ? { imageUrl: data.imageUrl } : ehAvulso(doc) ? { problem: "não achei a arte do story" } : await imageOf(ctx, doc, data, startedAt);
        if ("problem" in media) return await finalFail(ctx, postId, startedAt, media.problem);
        creationId = await graphPost(base, `${user}/media`, storyPayload(media), creds.token);
        if (!(await ctx.runMutation(internal.stories.progress, { postId, startedAt, creationId }))) return;
      }
      await waitContainer(base, creationId, creds.token, video ? 20 : 10, video ? 6000 : 3000);
      const mediaId = await graphPost(base, `${user}/media_publish`, { creation_id: creationId }, creds.token);
      await ctx.runMutation(internal.stories.done, { postId, startedAt, mediaId });
    } catch (error) {
      await ctx.runMutation(internal.stories.fail, { postId, startedAt, error: corta((error as Error).message, 300) });
    }
  },
});

const finalFail = async (ctx: ActionCtx, postId: AlvoId, startedAt: number, error: string): Promise<void> => {
  await ctx.runMutation(internal.stories.fail, { postId, startedAt, error, final: true });
};

/** O próprio vídeo, se a duração couber num story (nunca cortado). */
async function videoOf(url: string | null): Promise<{ videoUrl: string } | { problem: string }> {
  if (!url) return { problem: "o vídeo não está mais disponível" };
  const problem = videoProblem(await videoSeconds(url).catch(() => undefined));
  return problem ? { problem } : { videoUrl: url };
}

/** Duração real do MP4 lendo só os cabeçalhos (sem baixar o vídeo). Sem conseguir ler: undefined, e o Instagram confere. */
export async function videoSeconds(url: string): Promise<number | undefined> {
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

/** Arte do story que acompanha o post, guardada antes de publicar: nova tentativa usa a que já está pronta. */
async function imageOf(ctx: ActionCtx, post: Doc<"posts">, data: Data, startedAt: number): Promise<{ imageUrl: string } | { problem: string }> {
  const art = await arteDoPost(ctx, post, data.business.name, data.coverUrl);
  if (!art) return { problem: "não achei a imagem do post" };
  const image = await ctx.storage.store(art);
  if (!(await ctx.runMutation(internal.stories.progress, { postId: post._id, startedAt, image }))) throw new Error("Story interrompido");
  const imageUrl = await ctx.storage.getUrl(image);
  if (!imageUrl) throw new Error("Não achei a arte do story");
  return { imageUrl };
}

/** Arte 9:16 feita no servidor a partir da primeira imagem do post. null = o post não tem imagem. */
export async function arteDoPost(ctx: ActionCtx, post: Doc<"posts">, marca: string, cover: string | null): Promise<Blob | null> {
  const slide = post.slides?.[0] as Slide | undefined;
  if (!slide || !cover) return null;
  const aspect = post.aspect ?? "4:5";
  let coverUrl = cover;
  const clean = coverForStory(slide);
  if (clean) {
    const { media } = await ctx.runMutation(internal.render.ensureSlides, { postId: post._id });
    coverUrl = await renderOne({ aspect, slides: [clean], media });
  }
  const art = storySlide({ slide, aspect, caption: post.caption, marca, imagens: post.slideImages?.length ?? 1 });
  return renderArte(art, { [STORY_IMAGE_ID]: { url: coverUrl, kind: "image" } });
}

/** A arte 9:16 desenhada pelo servidor, em JPEG. */
export async function renderArte(slide: Slide, media: Record<string, { url: string; kind: "image" | "video" }>): Promise<Blob> {
  return download(await renderOne({ aspect: "9:16", slides: [slide], media }), "image/jpeg", 60_000);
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
