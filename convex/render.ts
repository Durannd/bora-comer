// Render NO SERVIDOR, sem ninguém abrir o navegador: o Convex monta as props (a mesma montagem do
// Estúdio), chama a rota do Next (app/api/render → Remotion no Vercel Sandbox), acompanha e grava o
// resultado nos MESMOS campos do render no navegador: MP4 do Reel via applyVideoRender (render.url) e
// JPEGs do feed em slideImages. Sem a rota configurada, `requestRenderForPost` devolve
// { ok: false, fallback: "previa" } e o fluxo do WhatsApp manda o link /previa (render no celular).
//
// API para o WhatsApp/copiloto: internal.render.requestRenderForPost({ postId, notifyUserId? }).
// Com notifyUserId, quem pediu recebe a prévia pronta (whatsapp.sendPostPreview) no fim.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import type { FunctionArgs } from "convex/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { applyVideoRender } from "./posts";
import { absoluteImageSrc } from "../lib/media-url";
import { publicMediaUrl, siteBase } from "./media";
import {
  afterFailure,
  ctaLink,
  drawableCharacter,
  pollStep,
  POLL_INTERVAL_MS,
  pollDelay,
  reelInputProps,
  renderEndpoint,
  renderInFlight,
  slidesMediaIds,
  startAttempt,
  type JobStatus,
  type RenderKind,
  type ServerRender,
  type SlideMediaInput,
  type SlidesInputProps,
} from "./lib/render";
import { reelBrandOf } from "./lib/brandKit";
import { direcaoDoPost } from "./lib/direcao";
import { materializeThemedSlides } from "./lib/freezeBrand";
import type { Slide } from "./lib/slides";
import { semPersonagem } from "./lib/limites";
import { narrationVoice } from "./lib/narration";
import { loadCharacter, planVoice, reelCharacterInput, reelNarrationInput, scriptOf } from "./lib/reelCharacter";
import { clichesIn } from "./lib/guards";
import { hasGemini } from "./lib/gemini";
import { publicInstagramHandle } from "./lib/publicPage";

type Loaded = {
  post: Doc<"posts">;
  takes: Array<Doc<"posts">["takes"][number] & { kind: "image" | "video"; url: string | null; hint?: string }>;
  handle: string | null;
  brandName?: string;
  ctas?: Doc<"businesses">["ctas"];
  brandKit?: Doc<"businesses">["brandKit"];
  semPersonagem: string | null;
} | null;
type Begin = { started: boolean; kind: RenderKind; status: ServerRender["status"] };

export type RenderRequestResult =
  | { ok: true; kind: RenderKind; status: "fila" | "renderizando"; already?: boolean }
  | { ok: false; fallback: "previa"; reason: string };

const kindOf = (post: Pick<Doc<"posts">, "format">): RenderKind => (post.format === "reel" ? "reel" : "slides");

async function mediaUrl(ctx: QueryCtx | MutationCtx, media: Doc<"media"> | null): Promise<string | null> {
  if (!media) return null;
  if (media.storageId) {
    const url = await ctx.storage.getUrl(media.storageId);
    // Foto vai pelo cache do site: cada arte nova da mesma foto não a baixa do Convex outra vez.
    const site = siteBase();
    return url && site && media.kind !== "video" ? absoluteImageSrc(url, site, process.env.CONVEX_CLOUD_URL) : url;
  }
  return media.publicPath ? publicMediaUrl(media.publicPath) : null;
}

// ---------- leitura / estado ----------

export const loadForRender = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<Loaded> => {
    const post = await ctx.db.get(postId);
    if (!post) return null;
    const business = await ctx.db.get(post.businessId);
    const takes = await Promise.all(
      post.takes.map(async (t) => {
        const m = await ctx.db.get(t.mediaId);
        return {
          ...t,
          kind: m?.kind === "video" ? ("video" as const) : ("image" as const),
          url: await mediaUrl(ctx, m),
          ...(m?.description ? { hint: m.description } : {}),
        };
      }),
    );
    const social = business
      ? await ctx.db
          .query("socialSnapshots")
          .withIndex("by_business", (q) => q.eq("businessId", business._id))
          .order("desc")
          .first()
      : null;
    return {
      post,
      takes,
      handle: publicInstagramHandle(social?.username, business?.ctas.instagram),
      brandName: business?.name,
      ctas: business?.ctas,
      brandKit: business?.brandKit,
      semPersonagem: business && semPersonagem(business),
    };
  },
});

const stateValidator = v.object({
  kind: v.union(v.literal("reel"), v.literal("slides")),
  status: v.union(v.literal("fila"), v.literal("renderizando"), v.literal("pronto"), v.literal("erro")),
  jobId: v.optional(v.string()),
  error: v.optional(v.string()),
  progress: v.optional(v.number()),
  attempts: v.number(),
  startedAt: v.number(),
  finishedAt: v.optional(v.number()),
});

type Notify = Pick<NonNullable<Doc<"posts">["serverRender"]>, "notifyUserId" | "notifyTelegramUserId" | "notifyLead">;

/** Quem pediu (usuário e, na demo, a conta exata do Telegram), sem campos vazios. */
const notifyOf = (n: Notify | undefined): Notify => ({
  ...(n?.notifyUserId ? { notifyUserId: n.notifyUserId } : {}),
  ...(n?.notifyTelegramUserId ? { notifyTelegramUserId: n.notifyTelegramUserId } : {}),
  ...(n?.notifyLead ? { notifyLead: n.notifyLead } : {}),
});

/** Para onde vai a prévia pronta: o usuário (canal preferido) ou, na demo, o Telegram exato que pediu. */
const previewTarget = (post: Doc<"posts">, n: Notify) => ({
  businessId: post.businessId,
  userId: n.notifyUserId!,
  postId: post._id,
  ...(n.notifyTelegramUserId ? { provider: "telegram" as const, to: n.notifyTelegramUserId } : {}),
  // T9: o aviso entregue uma vez só, dentro da prévia pronta.
  ...(n.notifyLead ? { lead: n.notifyLead } : {}),
});

/** Grava o estado preservando quem pediu (notifyUserId e notifyTelegramUserId). */
async function patchState(ctx: MutationCtx, post: Doc<"posts">, next: ServerRender) {
  const clean = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) as ServerRender;
  await ctx.db.patch(post._id, { serverRender: { ...clean, ...notifyOf(post.serverRender) } });
}

/** Abre uma tentativa. `retry` = retentativa automática (soma 1); senão não empilha sobre um render andando. */
export const begin = internalMutation({
  args: {
    postId: v.id("posts"),
    notifyUserId: v.optional(v.id("users")),
    notifyTelegramUserId: v.optional(v.string()),
    notifyLead: v.optional(v.string()),
    retry: v.optional(v.boolean()),
  },
  handler: async (ctx, { postId, notifyUserId, notifyTelegramUserId, notifyLead, retry }): Promise<Begin> => {
    const post = await ctx.db.get(postId);
    if (!post) throw new ConvexError("Post não encontrado.");
    if (post.status === "publicado" || post.status === "rejeitado") throw new ConvexError("Este post já saiu da fila.");
    const kind = kindOf(post);
    // As imagens dos slides só entram antes de aprovar (mesma regra de posts.setSlideImages).
    // QA-T6: agendado editado pela conversa também (as imagens novas saem antes do horário).
    if (kind === "slides" && !["aprovacao", "aprovado", "agendado"].includes(post.status))
      throw new ConvexError("Os slides só são gerados com o post aguardando aprovação.");
    const now = Date.now();
    const current = post.serverRender;
    // Quem pede agora passa a ser avisado (o Telegram da demo vai junto; sem ele, vale o canal do usuário).
    const notify = notifyUserId ? notifyOf({ notifyUserId, notifyTelegramUserId, notifyLead }) : notifyOf(current);
    if (!retry && renderInFlight(current, now)) {
      // Já está andando: só acrescenta quem quer ser avisado.
      if (notifyUserId && current) await ctx.db.patch(postId, { serverRender: { ...bare(current), ...notify } });
      return { started: false, kind, status: current!.status };
    }
    const next = startAttempt(kind, now, current, retry);
    await ctx.db.patch(postId, { serverRender: { ...next, ...notify } });
    return { started: true, kind, status: next.status };
  },
});

export const update = internalMutation({
  args: { postId: v.id("posts"), state: stateValidator },
  handler: async (ctx, { postId, state }) => {
    const post = await ctx.db.get(postId);
    if (post) await patchState(ctx, post, state);
  },
});

/** Falhou: uma retentativa automática; depois "erro" (o fluxo cai no link /previa). */
export const fail = internalMutation({
  args: { postId: v.id("posts"), error: v.string() },
  handler: async (ctx, { postId, error }) => {
    const post = await ctx.db.get(postId);
    if (!post?.serverRender) return;
    const { next, retry } = afterFailure(post.serverRender, error, Date.now());
    if (retry) {
      await patchState(ctx, post, { ...next, attempts: next.attempts + 1, startedAt: Date.now() });
      const fn = next.kind === "reel" ? internal.render.requestReelRender : internal.render.requestSlidesRender;
      await ctx.scheduler.runAfter(POLL_INTERVAL_MS, fn, { postId });
    } else {
      await patchState(ctx, post, next);
      // Falhou de vez: quem pediu pelo WhatsApp recebe a prévia mesmo assim (link /previa que gera no celular).
      if (post.serverRender.notifyUserId)
        await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, previewTarget(post, post.serverRender));
      await dropLead(ctx, post._id);
    }
  },
});

async function done(ctx: MutationCtx, post: Doc<"posts">) {
  const state = post.serverRender;
  if (!state) return;
  await patchState(ctx, post, { ...state, status: "pronto", progress: 1, error: undefined, finishedAt: Date.now() });
  if (state.notifyUserId) await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, previewTarget(post, state));
  await dropLead(ctx, post._id);
  await adiantarPublicacao(ctx, post);
}

/** A publicação estava só esperando este render: sai agora, sem aguardar a próxima conferência. */
async function adiantarPublicacao(ctx: MutationCtx, post: Doc<"posts">) {
  if (!post.publishRetryId) return;
  const espera = await ctx.db.system.get(post.publishRetryId);
  await ctx.db.patch(post._id, { publishRetryId: undefined });
  if (post.status !== "agendado" || espera?.state.kind !== "pending") return;
  await ctx.scheduler.cancel(espera._id);
  await ctx.scheduler.runAfter(0, internal.posts.publish, espera.args[0] as FunctionArgs<typeof internal.posts.publish>);
}

/** T9: o aviso que veio com o pedido sai uma vez só (um render novo pela tela não o repete). */
async function dropLead(ctx: MutationCtx, postId: Id<"posts">) {
  const fresh = await ctx.db.get(postId);
  if (!fresh?.serverRender?.notifyLead) return;
  const { notifyLead, ...rest } = fresh.serverRender;
  void notifyLead;
  await ctx.db.patch(postId, { serverRender: rest });
}

/** MP4 do servidor no MESMO fluxo do navegador (posts.applyVideoRender → render.url do Reel). */
export const finishReel = internalMutation({
  args: { postId: v.id("posts"), storageId: v.id("_storage") },
  handler: async (ctx, { postId, storageId }) => {
    const post = await ctx.db.get(postId);
    if (!post) {
      await ctx.storage.delete(storageId).catch(() => undefined);
      return;
    }
    await applyVideoRender(ctx, post, storageId);
    await done(ctx, (await ctx.db.get(postId))!);
  },
});

/** JPEGs dos slides com as mesmas regras de posts.setSlideImages (antes de aprovar, 1 por slide). */
export const finishSlides = internalMutation({
  args: { postId: v.id("posts"), storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, { postId, storageIds }) => {
    const post = await ctx.db.get(postId);
    const drop = () => Promise.all(storageIds.map((id) => ctx.storage.delete(id).catch(() => undefined)));
    if (!post || !["aprovacao", "aprovado", "agendado"].includes(post.status)) {
      await drop();
      throw new ConvexError("Só dá para trocar as imagens antes de publicar.");
    }
    if (!post.slides?.length || storageIds.length !== post.slides.length) {
      await drop();
      throw new ConvexError("Número de imagens diferente do número de slides.");
    }
    for (const id of post.slideImages ?? []) if (!storageIds.includes(id)) await ctx.storage.delete(id).catch(() => undefined);
    await ctx.db.patch(postId, { slideImages: storageIds });
    await done(ctx, (await ctx.db.get(postId))!);
  },
});

/**
 * Slides do post para renderizar. Post da Nina sem slides recebe os derivados do roteiro (gancho + texto
 * de cada corte) — os mesmos que o editor abriria — e eles passam a ser os slides do post.
 */
export const ensureSlides = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<SlidesInputProps> => {
    const post = await ctx.db.get(postId);
    if (!post) throw new ConvexError("Post não encontrado.");
    let slides = post.slides as Slide[] | undefined;
    let aspect = post.aspect ?? "4:5";
    if (!slides?.length) {
      // A10: aprovado fora do site (agendado) ainda gera as imagens antes do horário.
      if (!["rascunho", "aprovacao", "aprovado", "agendado"].includes(post.status))
        throw new ConvexError("Só dá para gerar slides antes de publicar.");
      // E2/S2: com o estilo do post e o tema padrão da Identidade da Casa (o mesmo do editor). Normalmente
      // os slides já foram congelados na aprovação (lib/freezeBrand); aqui só sobra o caso antigo.
      const made = await materializeThemedSlides(ctx, post);
      slides = made.slides;
      aspect = made.aspect;
    }
    const media: Record<string, SlideMediaInput> = {};
    for (const id of slidesMediaIds(slides)) {
      const m = await ctx.db.get(id as Id<"media">);
      if (m && m.businessId === post.businessId) media[id] = { url: await mediaUrl(ctx, m), kind: m.kind === "video" ? "video" : "image" };
    }
    return { aspect, slides, media };
  },
});

// ---------- chamadas à rota do Next ----------

function endpoint() {
  const e = process.env;
  return renderEndpoint({ RENDER_API_URL: e.RENDER_API_URL, APP_URL: e.APP_URL, SITE_URL: e.SITE_URL, RENDER_SECRET: e.RENDER_SECRET });
}

type CallResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

export async function callRender<T>(path: string, init: RequestInit & { timeoutMs: number }): Promise<CallResult<T>> {
  const ep = endpoint();
  if (!ep) return { ok: false, status: 0, error: "render no servidor não configurado (RENDER_SECRET/APP_URL)" };
  try {
    const res = await fetch(`${ep.url}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${ep.secret}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(init.timeoutMs),
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string; issues?: unknown };
    // O servidor de render devolve os campos que falharam na validação: vão para o log (diagnóstico).
    if (!res.ok && data.issues) console.error("render: pedido recusado", corta(JSON.stringify(data.issues), 2000));
    return res.ok ? { ok: true, data } : { ok: false, status: res.status, error: data.error || `HTTP ${res.status}` };
  } catch (error) {
    return { ok: false, status: 0, error: (error as Error).message };
  }
}

export async function download(url: string, contentType: string, timeoutMs: number): Promise<Blob> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Não consegui baixar o arquivo renderizado (HTTP ${res.status}).`);
  // Sem cópia extra em memória: só troca o tipo (o applyVideoRender exige video/*).
  const blob = await res.blob();
  return blob.type === contentType ? blob : blob.slice(0, blob.size, contentType);
}

/** Estado sem o notifyUserId (o validador do `update` só aceita os campos da máquina de estados). */
function bare(state: NonNullable<Doc<"posts">["serverRender"]>): ServerRender {
  const { kind, status, jobId, error, progress, attempts, startedAt, finishedAt } = state;
  return Object.fromEntries(
    Object.entries({ kind, status, jobId, error, progress, attempts, startedAt, finishedAt }).filter(([, value]) => value !== undefined),
  ) as ServerRender;
}

async function failWith(ctx: ActionCtx, postId: Id<"posts">, error: string): Promise<void> {
  await ctx.runMutation(internal.render.fail, { postId, error });
}

// ---------- API ----------

/**
 * Pede o render do post no servidor (Reel → MP4; foto/carrossel → JPEG por slide) e volta logo; o
 * resultado chega sozinho nos campos do post. Sem a rota pronta (env, Blob ou snapshot), devolve
 * { ok: false, fallback: "previa" } sem lançar — quem chamou manda o link /previa.
 */
export const requestRenderForPost = internalAction({
  args: {
    postId: v.id("posts"),
    notifyUserId: v.optional(v.id("users")),
    notifyTelegramUserId: v.optional(v.string()),
    notifyLead: v.optional(v.string()),
  },
  handler: async (ctx, { postId, notifyUserId, notifyTelegramUserId, notifyLead }): Promise<RenderRequestResult> => {
    if (!endpoint()) return { ok: false, fallback: "previa", reason: "render no servidor não configurado" };
    const health: CallResult<{ ok: boolean }> = await callRender<{ ok: boolean }>("", { method: "GET", timeoutMs: 15_000 });
    if (!health.ok) return { ok: false, fallback: "previa", reason: health.error };
    // QA-T6: texto da tela mudou pela conversa: a locução do Reel é refeita antes do vídeo (cache sem custo).
    if (await ctx.runMutation(internal.render.takeNarrationStale, { postId }))
      await ctx.runAction(internal.render.narrateReel, { postId }).catch(() => undefined);
    try {
      const r: Begin = await ctx.runMutation(internal.render.begin, { postId, notifyUserId, notifyTelegramUserId, notifyLead });
      if (r.status === "pronto" || r.status === "erro") return { ok: false, fallback: "previa", reason: "estado inesperado" };
      if (!r.started) return { ok: true, kind: r.kind, status: r.status, already: true };
      await ctx.scheduler.runAfter(0, r.kind === "reel" ? internal.render.requestReelRender : internal.render.requestSlidesRender, { postId });
      return { ok: true, kind: r.kind, status: "fila" };
    } catch (error) {
      // ConvexError do begin ("Este post já saiu da fila."): só a mensagem, sem "Uncaught ConvexError" e stack.
      return { ok: false, fallback: "previa", reason: error instanceof ConvexError ? String(error.data) : (error as Error).message };
    }
  },
});

/** QA-T6: a locução do Reel ficou velha (edição pela conversa)? Lê e limpa a marca (uma vez por edição). */
export const takeNarrationStale = internalMutation({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<boolean> => {
    const post = await ctx.db.get(postId);
    if (!post?.narrationStale) return false;
    await ctx.db.patch(postId, { narrationStale: undefined });
    return post.format === "reel";
  },
});

/** Dispara o MP4 do Reel (detached) e agenda o acompanhamento a cada ~10 s (máx. ~10 min). */
export const requestReelRender = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<void> => {
    const data: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    if (!data || data.post.format !== "reel") return;
    if (!data.post.serverRender) await ctx.runMutation(internal.render.begin, { postId });
    const fresh: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    const state = bare(fresh!.post.serverRender!);
    // Marca, QR do CTA e personagem (falas + miniatura + áudio em URL pública) vão junto para o servidor.
    const character = await reelCharacterInput(ctx, data.post.businessId, data.post.characterScript);
    const inputProps = reelInputProps({ takes: data.takes, hook: data.post.hook, cta: data.post.cta }, data.handle, {
      brandName: data.brandName,
      // S2: cor, fontes e logo da Identidade da Casa (o mesmo do preview, via reelExtrasFor).
      // S-03: a marca congelada na aprovação vale mais que a identidade atual.
      ...(data.post.reelBrand ?? reelBrandOf(data.brandKit)),
      direcao: direcaoDoPost(data.post),
      ctaUrl: data.ctas ? ctaLink(data.post.cta.channel, data.ctas) : undefined,
      // No sandbox o WebGL é por software (swangle): o 3D custou vários segundos por quadro no teste
      // local, além do teto de 10 min. No servidor vai a miniatura 2D animada; o 3D fica no navegador.
      // Sem miniatura (ou sem APP_URL para a pronta de public/), o Reel sai sem o personagem.
      character: drawableCharacter(character ? { ...character, mode: "2d" } : undefined),
      // (V1) Narração contínua (URL + duração + texto); a composição encaixa pela mesma linha do tempo.
      narration: await reelNarrationInput(ctx, data.post.characterScript),
    });
    if (!inputProps.takes.length) return await failWith(ctx, postId, "O Reel não tem mídia com endereço público.");
    const res: CallResult<{ id: string }> = await callRender<{ id: string }>("", { method: "POST", body: JSON.stringify({ kind: "reel", inputProps }), timeoutMs: 120_000 });
    if (!res.ok) return await failWith(ctx, postId, res.error);
    await ctx.runMutation(internal.render.update, { postId, state: { ...state, status: "renderizando", jobId: res.data.id, progress: 0 } });
    await ctx.scheduler.runAfter(POLL_INTERVAL_MS, internal.render.pollReel, { postId, jobId: res.data.id });
  },
});

export const pollReel = internalAction({
  args: { postId: v.id("posts"), jobId: v.string() },
  handler: async (ctx, { postId, jobId }): Promise<void> => {
    const data: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    const state: ServerRender | undefined = data?.post.serverRender ? bare(data.post.serverRender) : undefined;
    // Outro render começou por cima (ou o post sumiu): este acompanhamento para aqui.
    if (!state || state.jobId !== jobId || state.status !== "renderizando") return;
    const res: CallResult<JobStatus> = await callRender<JobStatus>(`/${encodeURIComponent(jobId)}`, { method: "GET", timeoutMs: 30_000 });
    // Falha só de consulta (rede/502): conta como "ainda renderizando" até o teto de tempo.
    const job: JobStatus = res.ok ? res.data : { status: "renderizando", progress: state.progress ?? 0 };
    const step = pollStep(job, state.startedAt, Date.now());
    if (step === "esperar") {
      if (job.status === "renderizando" && job.progress !== state.progress)
        await ctx.runMutation(internal.render.update, { postId, state: { ...state, progress: job.progress } });
      await ctx.scheduler.runAfter(pollDelay(job.status === "renderizando" ? job.progress : 0), internal.render.pollReel, { postId, jobId });
      return;
    }
    if (step === "falhou" || step === "estourou")
      return await failWith(ctx, postId, job.status === "erro" ? job.error : "O render passou de 10 minutos.");
    if (job.status !== "pronto") return;
    try {
      const storageId = await ctx.storage.store(await download(job.url, "video/mp4", 120_000));
      await ctx.runMutation(internal.render.finishReel, { postId, storageId });
    } catch (error) {
      await failWith(ctx, postId, (error as Error).message);
    }
  },
});

/** Gera os JPEGs dos slides (síncrono na rota, até ~5 min) e grava em slideImages. */
export const requestSlidesRender = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<void> => {
    const data: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    if (!data || data.post.format === "reel") return;
    if (!data.post.serverRender) await ctx.runMutation(internal.render.begin, { postId });
    const fresh: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    const state = bare(fresh!.post.serverRender!);
    try {
      const inputProps: SlidesInputProps = await ctx.runMutation(internal.render.ensureSlides, { postId });
      await ctx.runMutation(internal.render.update, { postId, state: { ...state, status: "renderizando", progress: 0 } });
      const res: CallResult<{ urls: string[] }> = await callRender<{ urls: string[] }>("", { method: "POST", body: JSON.stringify({ kind: "slides", inputProps }), timeoutMs: 330_000 });
      if (!res.ok) return await failWith(ctx, postId, res.error);
      const storageIds: Id<"_storage">[] = [];
      for (const url of res.data.urls) storageIds.push(await ctx.storage.store(await download(url, "image/jpeg", 60_000)));
      await ctx.runMutation(internal.render.finishSlides, { postId, storageIds });
    } catch (error) {
      await failWith(ctx, postId, (error as Error).message);
    }
  },
});

// ---------- (V1) narração contínua em Reels já existentes ----------

/** Reels do negócio que ainda não foram ao ar (rascunho, aprovação, agendado). */
export const pendingReels = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<Array<Id<"posts">>> => {
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(200);
    return posts.filter((p) => p.format === "reel" && ["rascunho", "aprovacao", "aprovado", "agendado"].includes(p.status)).map((p) => p._id);
  },
});

/**
 * (Re)gera a voz de um Reel com o texto ATUAL da tela, na voz do personagem ativo (regra em lib/narration):
 * (V2) roteiro de locução contínuo + 1 TTS dividido nos silêncios (planVoice). O personagem continua nas
 * mesmas aparições que já tinha no post. Serve para Reels criados antes da V2 e para texto editado depois
 * da voz (bloco velho fica mudo). Locução igual sai do cache, sem custo. Pós-deploy:
 *   npx convex run render:narrateReel '{"postId":"..."}'
 *   npx convex run render:narrateBusinessReels '{"businessId":"..."}'
 */
export const narrateReel = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<{ ok: boolean; blocks: number; reason: string }> => {
    const data: Loaded = await ctx.runQuery(internal.render.loadForRender, { postId });
    if (!data || data.post.format !== "reel") return { ok: false, blocks: 0, reason: "não é Reel" };
    const old = data.post.characterScript;
    // Reel que já tem a voz continua com ela; sem o personagem, nenhum outro ganha.
    if (!old && data.semPersonagem) return { ok: false, blocks: 0, reason: data.semPersonagem };
    const active = await loadCharacter(ctx, data.post.businessId, old?.characterId);
    const { voice, reason } = narrationVoice(active?.config);
    if (!active || !voice) return { ok: false, blocks: 0, reason };
    const slots = [...new Set((old?.lines ?? []).map((l) => l.slot))];
    const out = await planVoice(ctx, {
      businessId: data.post.businessId,
      business: { name: data.brandName ?? "", niche: "", tone: active.config.personality.tom },
      config: active.config,
      voice,
      screen: {
        hook: data.post.hook,
        overlays: data.post.takes.map((t) => t.overlay),
        takeSeconds: data.post.takes.map((t) => Math.max(0.8, t.end - t.start)),
        cta: data.post.cta.text,
        caption: data.post.caption,
        media: data.takes.map((t) => t.hint ?? ""),
        slots,
      },
      rejected: (text) => clichesIn(text).length > 0,
      useLlm: hasGemini(),
    });
    const characterScript = scriptOf(
      old?.characterId ?? active.id,
      out.lines,
      old?.reason ?? "Personagem fora deste post; a voz dele narra o texto.",
      out.narration,
      out.voiceScript,
    );
    await ctx.runMutation(internal.nina.setCharacterScript, { postId, characterScript });
    const narration = out.narration ?? [];
    const withAudio = narration.filter((b) => b.audioStorageId).length;
    return { ok: withAudio > 0, blocks: withAudio, reason: `${withAudio}/${narration.length} trecho(s) com voz (${out.voiceScript.method})` };
  },
});

/** Narração em todos os Reels pendentes do negócio (um de cada vez, 5 s entre eles: o TTS tem cota). */
export const narrateBusinessReels = internalAction({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<{ scheduled: number }> => {
    const ids: Array<Id<"posts">> = await ctx.runQuery(internal.render.pendingReels, { businessId });
    for (const [i, postId] of ids.entries()) await ctx.scheduler.runAfter(i * 5000, internal.render.narrateReel, { postId });
    return { scheduled: ids.length };
  },
});
