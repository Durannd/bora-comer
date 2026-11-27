// Ciclo de vida do post: rascunho → aprovação humana → agendado → publicado.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { bestSlot } from "./lib/schedule";
import { engagementRate, learnings, simulateMetrics, type Metrics, type PostFeatures } from "./lib/learning";
import { requireAdmin } from "./lib/protect";
import { aspectValidator, LIMITS, normalizeSlides, parseHashtags, slideValidator, validateSlides } from "./lib/slides";

const takeValidator = v.object({ mediaId: v.id("media"), start: v.number(), end: v.number(), overlay: v.string() });

export const insert = internalMutation({
  args: {
    businessId: v.id("businesses"),
    origin: v.union(v.literal("tendencia"), v.literal("insight"), v.literal("manual")),
    trendId: v.optional(v.id("trends")),
    insightId: v.optional(v.id("insights")),
    title: v.string(),
    format: v.union(v.literal("reel"), v.literal("carrossel"), v.literal("foto")),
    hook: v.string(),
    takes: v.array(takeValidator),
    caption: v.string(),
    hashtags: v.array(v.string()),
    cta: v.object({ channel: v.string(), text: v.string() }),
    audio: v.object({ kind: v.union(v.literal("em_alta"), v.literal("original"), v.literal("royalty_free")), name: v.string() }),
    scheduledFor: v.number(),
    deadline: v.optional(v.number()),
    rationale: v.string(),
    principles: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    // A tendência pode ter sido apagada/recalculada pelo Radar entre o clique e a gravação.
    if (args.trendId && (await ctx.db.get(args.trendId))) await ctx.db.patch(args.trendId, { status: "usada" });
    else args.trendId = undefined;
    if (args.insightId && !(await ctx.db.get(args.insightId))) args.insightId = undefined;
    return ctx.db.insert("posts", { ...args, status: "aprovacao", render: { status: "preview" }, createdAt: Date.now() });
  },
});

export const list = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .collect();
    const mediaIds = [...new Set(posts.flatMap((p) => p.takes.map((t) => t.mediaId)))];
    const media = new Map<string, { url: string | null; kind: Doc<"media">["kind"] }>();
    for (const id of mediaIds) {
      const m = await ctx.db.get(id);
      if (m) media.set(id, { kind: m.kind, url: m.storageId ? await ctx.storage.getUrl(m.storageId) : (m.publicPath ?? null) });
    }
    return posts.map((p) => ({
      ...p,
      takes: p.takes.map((t) => ({ ...t, url: media.get(t.mediaId)?.url ?? null, kind: media.get(t.mediaId)?.kind ?? "image" })),
    }));
  },
});

export const updateDraft = mutation({
  args: { postId: v.id("posts"), caption: v.optional(v.string()), hook: v.optional(v.string()), scheduledFor: v.optional(v.number()) },
  handler: async (ctx, { postId, ...patch }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "aprovacao") throw new Error("Só dá para editar posts aguardando aprovação.");
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await ctx.db.patch(postId, clean);
  },
});

/** Editor do Estúdio: grava slides (foto real + textos), proporção e, opcionalmente, legenda/hashtags. */
export const saveSlides = mutation({
  args: {
    postId: v.id("posts"),
    slides: v.array(slideValidator),
    aspect: aspectValidator,
    caption: v.optional(v.string()),
    hashtags: v.optional(v.array(v.string())),
    adminToken: v.optional(v.string()),
  },
  handler: async (ctx, { postId, slides, aspect, caption, hashtags, adminToken }) => {
    requireAdmin(adminToken);
    const post = await ctx.db.get(postId);
    if (!post) throw new ConvexError("Post não encontrado.");
    if (post.status !== "rascunho" && post.status !== "aprovacao") {
      throw new ConvexError("Só dá para editar posts em rascunho ou aguardando aprovação.");
    }
    const clean = normalizeSlides(slides);
    const error = validateSlides(clean);
    if (error) throw new ConvexError(error);
    if (caption !== undefined && caption.length > LIMITS.caption) {
      throw new ConvexError(`Legenda com mais de ${LIMITS.caption} caracteres.`);
    }
    // Regra da casa: só mídia REAL da biblioteca deste negócio. O caminho público vem do banco, nunca do cliente.
    const resolved = [];
    for (const raw of clean) {
      const slide = { ...raw };
      delete slide.publicPath;
      if (!slide.mediaId) {
        resolved.push(slide);
        continue;
      }
      const media = await ctx.db.get(slide.mediaId);
      if (!media || media.businessId !== post.businessId) throw new ConvexError("Foto fora da biblioteca deste negócio.");
      resolved.push(media.publicPath ? { ...slide, publicPath: media.publicPath } : slide);
    }
    await ctx.db.patch(postId, {
      slides: resolved,
      aspect,
      ...(caption !== undefined && { caption }),
      ...(hashtags !== undefined && { hashtags: parseHashtags(hashtags.join(" ")) }),
    });
  },
});

export const approve = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post) throw new Error("Post não encontrado.");
    // Idempotente: um segundo clique em "Aprovar" não agenda outra publicação.
    if (post.status !== "aprovacao") return { scheduledFor: post.scheduledFor };
    // Horário sugerido já passou (post ficou parado na fila): recalcula sem empilhar com os já agendados.
    let scheduledFor = post.scheduledFor;
    if (scheduledFor < Date.now() + 10 * 60000) {
      const others = await ctx.db
        .query("posts")
        .withIndex("by_business", (q) => q.eq("businessId", post.businessId))
        .collect();
      const occupied = others.filter((o) => o._id !== postId && o.status === "agendado").map((o) => o.scheduledFor);
      scheduledFor = bestSlot(Date.now(), post.deadline && post.deadline > Date.now() ? post.deadline : undefined, occupied);
    }
    await ctx.db.patch(postId, { status: "agendado", scheduledFor });
    if (process.env.SHOTSTACK_API_KEY && post.format === "reel") {
      await ctx.db.patch(postId, { render: { status: "renderizando", provider: "shotstack" } });
      await ctx.scheduler.runAfter(0, internal.posts.render, { postId });
    }
    await ctx.scheduler.runAt(Math.max(Date.now(), scheduledFor), internal.posts.publish, { postId });
    return { scheduledFor };
  },
});

export const reject = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "aprovacao") return;
    await ctx.db.patch(postId, { status: "rejeitado" });
    // A tendência volta para o radar: rejeitar o post não significa que o assunto morreu.
    if (post.trendId) {
      const trend = await ctx.db.get(post.trendId);
      if (trend?.status === "usada") await ctx.db.patch(post.trendId, { status: "ativa" });
    }
  },
});

export const publishNow = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    // Só antecipa o que já foi aprovado pelo dono.
    if (!post || post.status !== "agendado") throw new Error("Só dá para publicar agora posts já aprovados.");
    await ctx.db.patch(postId, { scheduledFor: Date.now() });
    await ctx.scheduler.runAfter(0, internal.posts.publish, { postId });
  },
});

/** Claim atômico: só uma execução de publish passa de "agendado" para "publicando". */
export const claimPublish = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post || post.status !== "agendado") return false;
    await ctx.db.patch(postId, { status: "publicando" });
    return true;
  },
});

export type PostWithUrls = Omit<Doc<"posts">, "takes"> & {
  takes: Array<Doc<"posts">["takes"][number] & { kind: "image" | "video"; url: string | null }>;
};

export const getInternal = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<PostWithUrls | null> => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const takes = await Promise.all(
      post.takes.map(async (t) => {
        const m = await ctx.db.get(t.mediaId);
        return { ...t, kind: m?.kind ?? "image", url: m?.storageId ? await ctx.storage.getUrl(m.storageId) : (m?.publicPath ?? null) };
      }),
    );
    return { ...post, takes };
  },
});

export const patchInternal = internalMutation({
  args: {
    postId: v.id("posts"),
    status: v.optional(v.union(v.literal("agendado"), v.literal("publicado"), v.literal("rejeitado"))),
    render: v.optional(
      v.object({
        status: v.union(v.literal("preview"), v.literal("renderizando"), v.literal("pronto"), v.literal("erro")),
        provider: v.optional(v.string()),
        jobId: v.optional(v.string()),
        url: v.optional(v.string()),
        error: v.optional(v.string()),
      }),
    ),
    publishedAt: v.optional(v.number()),
    publishMode: v.optional(v.union(v.literal("simulado"), v.literal("instagram"))),
    igMediaId: v.optional(v.string()),
    metrics: v.optional(
      v.object({
        source: v.union(v.literal("instagram"), v.literal("simulado")),
        reach: v.number(),
        likes: v.number(),
        comments: v.number(),
        saves: v.number(),
        shares: v.number(),
        whatsappClicks: v.number(),
        collectedAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, { postId, ...patch }) => {
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await ctx.db.patch(postId, clean);
  },
});

const SHOTSTACK = () => `https://api.shotstack.io/edit/${process.env.SHOTSTACK_ENV || "stage"}`;

/** Render 9:16 via Shotstack (JSON → MP4). Sem chave, o Estúdio usa o preview no navegador. */
export const render = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    const key = process.env.SHOTSTACK_API_KEY;
    if (!post || !key) return;
    try {
      let cursor = 0;
      const clips = post.takes
        .filter((t) => t.url)
        .map((t) => {
          const length = Math.max(0.8, t.end - t.start);
          const clip = {
            asset:
              t.kind === "video"
                ? { type: "video", src: t.url, trim: t.start, volume: post.audio.kind === "original" ? 1 : 0 }
                : { type: "image", src: t.url },
            start: cursor,
            length,
            fit: "cover",
            ...(t.kind === "image" ? { effect: "zoomIn" } : {}),
            transition: { in: "fade" },
          };
          cursor += length;
          return clip;
        });
      let tCursor = 0;
      const overlays = post.takes
        .filter((t) => t.url)
        .flatMap((t) => {
          const length = Math.max(0.8, t.end - t.start);
          const start = tCursor;
          tCursor += length;
          return t.overlay
            ? [{ asset: { type: "title", text: t.overlay, style: "future", size: "medium", position: "bottom" }, start, length }]
            : [];
        });
      const body = {
        timeline: { background: "#000000", tracks: [{ clips: overlays }, { clips }] },
        output: { format: "mp4", size: { width: 1080, height: 1920 } },
      };
      const res = await fetch(`${SHOTSTACK()}/render`, {
        method: "POST",
        headers: { "x-api-key": key, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { response?: { id?: string }; message?: string };
      if (!res.ok || !data.response?.id) throw new Error(data.message || `Shotstack HTTP ${res.status}`);
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { status: "renderizando", provider: "shotstack", jobId: data.response.id },
      });
      await ctx.scheduler.runAfter(8000, internal.posts.pollRender, { postId, attempt: 1 });
    } catch (error) {
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { status: "erro", provider: "shotstack", error: (error as Error).message },
      });
    }
  },
});

export const pollRender = internalAction({
  args: { postId: v.id("posts"), attempt: v.number() },
  handler: async (ctx, { postId, attempt }) => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    const key = process.env.SHOTSTACK_API_KEY;
    if (!post?.render.jobId || !key) return;
    const res = await fetch(`${SHOTSTACK()}/render/${post.render.jobId}`, { headers: { "x-api-key": key } });
    const data = (await res.json()) as { response?: { status?: string; url?: string; error?: string } };
    const status = data.response?.status;
    if (status === "done" && data.response?.url) {
      await ctx.runMutation(internal.posts.patchInternal, { postId, render: { ...post.render, status: "pronto", url: data.response.url } });
    } else if (status === "failed" || attempt > 40) {
      await ctx.runMutation(internal.posts.patchInternal, {
        postId,
        render: { ...post.render, status: "erro", error: data.response?.error || "Render não concluído" },
      });
    } else {
      await ctx.scheduler.runAfter(8000, internal.posts.pollRender, { postId, attempt: attempt + 1 });
    }
  },
});

/** Publicação. Com IG_USER_ID + IG_ACCESS_TOKEN e render pronto, usa a Instagram Graph API; senão, simula. */
export const publish = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post: PostWithUrls | null = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post || post.status !== "agendado") return;
    if (!(await ctx.runMutation(internal.posts.claimPublish, { postId }))) return;
    // Com render externo em andamento, espera o MP4 ficar pronto (até ~10 min).
    if (post.render.status === "renderizando") {
      await ctx.runMutation(internal.posts.patchInternal, { postId, status: "agendado" });
      await ctx.scheduler.runAfter(60000, internal.posts.publish, { postId });
      return;
    }
    const runId = await ctx.runMutation(internal.runs.start, {
      businessId: post.businessId,
      agent: "maya",
      task: `Publicando "${post.title}"`,
    });
    const igUser = process.env.IG_USER_ID;
    const igToken = process.env.IG_ACCESS_TOKEN;
    try {
      if (igUser && igToken && post.format === "reel" && post.render.status === "pronto" && post.render.url) {
        const graph = "https://graph.facebook.com/v23.0";
        const caption = `${post.caption}\n\n${post.hashtags.join(" ")}`;
        const container = await fetch(`${graph}/${igUser}/media`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ media_type: "REELS", video_url: post.render.url, caption, access_token: igToken }),
        }).then((r) => r.json() as Promise<{ id?: string; error?: { message: string } }>);
        if (!container.id) throw new Error(container.error?.message || "Falha ao criar container no Instagram");
        // Vídeo precisa terminar de processar no Instagram antes do media_publish.
        for (let i = 0; i < 20; i++) {
          const st = (await fetch(`${graph}/${container.id}?fields=status_code&access_token=${igToken}`).then((r) => r.json())) as {
            status_code?: string;
          };
          if (st.status_code === "FINISHED") break;
          if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error(`Instagram recusou o vídeo (${st.status_code})`);
          await new Promise((r) => setTimeout(r, 6000));
        }
        const published = await fetch(`${graph}/${igUser}/media_publish`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ creation_id: container.id, access_token: igToken }),
        }).then((r) => r.json() as Promise<{ id?: string; error?: { message: string } }>);
        if (!published.id) throw new Error(published.error?.message || "Falha ao publicar no Instagram");
        await ctx.runMutation(internal.posts.patchInternal, {
          postId,
          status: "publicado",
          publishedAt: Date.now(),
          publishMode: "instagram",
          igMediaId: published.id,
        });
        await ctx.scheduler.runAfter(60 * 60 * 1000, internal.posts.collectMetrics, { postId });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Publicado no Instagram" });
      } else {
        await ctx.runMutation(internal.posts.patchInternal, {
          postId,
          status: "publicado",
          publishedAt: Date.now(),
          publishMode: "simulado",
        });
        // Demo: métricas simuladas chegam em segundos para mostrar o loop de aprendizado.
        await ctx.scheduler.runAfter(15000, internal.posts.collectMetrics, { postId });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Publicação simulada (sem conta Instagram conectada)" });
      }
    } catch (error) {
      await ctx.runMutation(internal.posts.patchInternal, { postId, status: "agendado" });
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
    }
  },
});

const featuresOf = (p: Doc<"posts">): PostFeatures => ({
  id: p._id,
  format: p.format,
  audioKind: p.audio.kind,
  origin: p.origin,
  ctaChannel: p.cta.channel,
  hook: p.hook,
  scheduledFor: p.publishedAt ?? p.scheduledFor,
  takes: p.takes.length,
  principles: p.principles,
});

/** Coleta desempenho: Instagram Insights (real) ou simulação determinística rotulada. */
export const collectMetrics = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post || post.status !== "publicado") return;
    const token = process.env.IG_ACCESS_TOKEN;
    let metrics: Metrics & { source: "instagram" | "simulado" };
    if (post.publishMode === "instagram" && post.igMediaId && token) {
      const res = (await fetch(
        `https://graph.facebook.com/v23.0/${post.igMediaId}/insights?metric=reach,likes,comments,saved,shares&access_token=${token}`,
      ).then((r) => r.json())) as { data?: Array<{ name: string; values?: Array<{ value: number }> }> };
      const get = (n: string) => res.data?.find((d) => d.name === n)?.values?.[0]?.value ?? 0;
      metrics = {
        source: "instagram",
        reach: get("reach"),
        likes: get("likes"),
        comments: get("comments"),
        saves: get("saved"),
        shares: get("shares"),
        whatsappClicks: 0,
      };
    } else {
      metrics = { source: "simulado", ...simulateMetrics(featuresOf(post as unknown as Doc<"posts">)) };
    }
    await ctx.runMutation(internal.posts.patchInternal, { postId, metrics: { ...metrics, collectedAt: Date.now() } });
  },
});

/** O que funcionou até agora — alimenta a Nina e aparece no Estúdio. */
export const learningsFor = query({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(60);
    const measured = posts.filter((p) => p.metrics);
    const items = learnings(measured.map((p) => ({ ...featuresOf(p), metrics: p.metrics! })));
    const avgEr = measured.length ? measured.reduce((s, p) => s + engagementRate(p.metrics!), 0) / measured.length : 0;
    return {
      items,
      measured: measured.length,
      simulated: measured.some((p) => p.metrics!.source === "simulado"),
      avgEngagement: avgEr,
      totalReach: measured.reduce((s, p) => s + p.metrics!.reach, 0),
      whatsappClicks: measured.reduce((s, p) => s + p.metrics!.whatsappClicks, 0),
    };
  },
});
