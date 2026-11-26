// Ciclo de vida do post: rascunho → aprovação humana → agendado → publicado.
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction, internalMutation, internalQuery, mutation, query } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";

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
  },
  handler: async (ctx, args) => {
    if (args.trendId) await ctx.db.patch(args.trendId, { status: "usada" });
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
    const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    await ctx.db.patch(postId, clean);
  },
});

export const approve = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post) throw new Error("Post não encontrado.");
    await ctx.db.patch(postId, { status: "agendado" });
    if (process.env.SHOTSTACK_API_KEY && post.format === "reel") {
      await ctx.db.patch(postId, { render: { status: "renderizando", provider: "shotstack" } });
      await ctx.scheduler.runAfter(0, internal.posts.render, { postId });
    }
    await ctx.scheduler.runAt(Math.max(Date.now(), post.scheduledFor), internal.posts.publish, { postId });
  },
});

export const reject = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => ctx.db.patch(postId, { status: "rejeitado" }),
});

export const publishNow = mutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    await ctx.db.patch(postId, { status: "agendado", scheduledFor: Date.now() });
    await ctx.scheduler.runAfter(0, internal.posts.publish, { postId });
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
    status: v.optional(v.union(v.literal("agendado"), v.literal("publicado"))),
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
        // Em produção: aguardar status_code=FINISHED antes do media_publish (polling via scheduler).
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
        });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Publicado no Instagram" });
      } else {
        await ctx.runMutation(internal.posts.patchInternal, {
          postId,
          status: "publicado",
          publishedAt: Date.now(),
          publishMode: "simulado",
        });
        await ctx.runMutation(internal.runs.finish, { runId, status: "ok", detail: "Publicação simulada (sem conta Instagram conectada)" });
      }
    } catch (error) {
      await ctx.runMutation(internal.runs.finish, { runId, status: "erro", detail: (error as Error).message });
    }
  },
});
