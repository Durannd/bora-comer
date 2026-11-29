// Copiloto Boca no WhatsApp (WhatsApp Cloud API da Meta). O WhatsApp é só mais um CANAL do mesmo motor:
// texto/áudio viram mensagem numa conversa do copiloto (chatThreads.channel = "whatsapp") e o mesmo
// `copilot.respond` responde; ações de escrita viram botões que executam a mesma confirmação da web.
//
// Fluxo: webhook (convex/whatsappHttp) → `ingest` (idempotência por wamid + rate limit, atômico) →
// `processInbound` (agendado) → copiloto/biblioteca → `deliverReply` (agendado por copilot.patchMessage).
// Identidade: o telefone (wa_id) → memberships.by_phone → membershipOf (mesmas regras da web, inclusive
// demo ↔ conta de demo). Só telefones cadastrados explicitamente na membership entram.
// Tudo aqui é interno: nenhuma função pública nova (o único ponto de entrada é o webhook assinado).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { actionsOf, activeThreadFor, channelOf, openThread, resolvePendingAction, startTurn, threadBusy } from "./copilot";
import { MAX_INPUT_CHARS, parseArgs } from "./lib/copilot";
import { brDayKey, digestText, isIrreversible, type DigestData } from "./lib/autonomy";
import { transcribeAudio } from "./diary";
import { audioMime, MAX_AUDIO_BYTES } from "./lib/diary";
import { hasGemini } from "./lib/gemini";
import { can, deniedMessage, type Capability } from "./lib/permissions";
import { consumeBudget } from "./lib/protect";
import { isDemoUser, membershipOf, visibleToViewer, type Tenant } from "./lib/tenancy";
import { sendEmail } from "./lib/email";
import { computeStats } from "./lib/stats";
import {
  clip,
  command,
  GRAPH_BASE,
  graphPayload,
  isMetaMediaUrl,
  MAX_INBOUND_MEDIA_BYTES,
  MAX_OUTBOUND_VIDEO_BYTES,
  parseReplyId,
  phoneVariants,
  previewOf,
  RATE_LIMIT,
  replyId,
  SERVICE_WINDOW_MS,
  splitMessage,
  toWhatsappText,
  whatsappConfig,
  type InboundPayload,
  type OutboundMessage,
  type WhatsappConfig,
} from "./lib/whatsapp";
import { insertLibraryMedia, siteBase } from "./media";
import { approvePost, publishPostNow, rejectPost } from "./posts";

type DbCtx = QueryCtx | MutationCtx;

export const UNKNOWN_PHONE_MESSAGE =
  "Oi! Este número não está cadastrado no Boca a Boca. Peça ao dono do negócio para adicionar seu WhatsApp na tela Equipe e escreva de novo.";
const LIMIT_MESSAGE = "Recebi muitas mensagens em pouco tempo. Espere uns minutos e tente de novo.";
const HELP_MESSAGE =
  'Sou o *Boca*, o copiloto do seu negócio. Por aqui dá para fazer tudo:\n1. Perguntar (texto ou áudio): avaliações, posts, plano, números\n2. Pedir: "faz um reel do brunch", "aprova a resposta", "roda a Lia" (várias coisas numa mensagem só)\n3. Mandar fotos e vídeos: entram na biblioteca da Nina\n4. Dizer o que posso fazer sozinho: "pode responder os elogios sem me perguntar"\n5. Avisos: "me manda o resumo às 21h"\n\nA conversa é a mesma do app. Tem mais de um negócio? Escreva *trocar negócio*.';
const UNSUPPORTED_MESSAGE = "Por aqui eu entendo texto, áudio, fotos e vídeos.";
const GENERIC_ERROR = "Tive um problema agora. Tente de novo em instantes.";

const payloadValidator = v.object({
  text: v.optional(v.string()),
  caption: v.optional(v.string()),
  mediaId: v.optional(v.string()),
  mimeType: v.optional(v.string()),
  filename: v.optional(v.string()),
  voice: v.optional(v.boolean()),
  replyId: v.optional(v.string()),
  replyTitle: v.optional(v.string()),
});

// ---------- Identidade ----------

/** Negócios (e usuário em cada um) ligados a este telefone, já com as regras de acesso da web. */
export async function candidatesFor(ctx: DbCtx, phone: string): Promise<Tenant[]> {
  const out: Tenant[] = [];
  const seen = new Set<string>();
  for (const variant of phoneVariants(phone)) {
    const rows = await ctx.db
      .query("memberships")
      .withIndex("by_phone", (q) => q.eq("phone", variant))
      .take(20);
    for (const m of rows) {
      const key = `${m.businessId}:${m.userId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      // membershipOf: negócio existe, membership vale e a regra demo ↔ conta de demo.
      const tenant = await membershipOf(ctx, m.userId, m.businessId);
      if (tenant) out.push(tenant);
    }
  }
  return out.sort((a, b) => a.business.name.localeCompare(b.business.name, "pt-BR"));
}

async function sessionOf(ctx: DbCtx, phone: string): Promise<Doc<"whatsappSessions"> | null> {
  return ctx.db
    .query("whatsappSessions")
    .withIndex("by_phone", (q) => q.eq("phone", phone))
    .unique();
}

/** Tenant atual do telefone: o único negócio, ou o escolhido na sessão. */
function currentTenant(candidates: Tenant[], session: Doc<"whatsappSessions"> | null): Tenant | null {
  if (candidates.length === 1) return candidates[0];
  return candidates.find((c) => c.businessId === session?.businessId && c.userId === session?.userId) ?? null;
}

/** Tenant verificado para (telefone, negócio, usuário) — tudo revalidado no banco a cada clique/mensagem. */
async function requirePhoneTenant(
  ctx: DbCtx,
  phone: string,
  match: { businessId: Id<"businesses">; userId?: Id<"users"> },
  cap?: Capability,
): Promise<Tenant> {
  const tenant = (await candidatesFor(ctx, phone)).find(
    (c) => c.businessId === match.businessId && (!match.userId || c.userId === match.userId),
  );
  if (!tenant) throw new ConvexError("Item não encontrado.");
  if (cap && !can(tenant.role, cap)) throw new ConvexError(deniedMessage(tenant.role, cap));
  return tenant;
}

// ---------- Entrada (webhook) ----------

/**
 * Chamado pelo webhook com as mensagens já validadas pela assinatura. Na MESMA transação: ignora wamid
 * repetido, aplica o rate limit por telefone, atualiza a janela de 24h e agenda o processamento.
 */
export const ingest = internalMutation({
  args: {
    messages: v.array(
      v.object({ wamid: v.string(), from: v.string(), type: v.string(), timestamp: v.number(), payload: payloadValidator }),
    ),
  },
  handler: async (ctx, { messages }): Promise<{ accepted: number; duplicates: number; limited: number }> => {
    let accepted = 0;
    let duplicates = 0;
    let limited = 0;
    const now = Date.now();
    for (const m of messages) {
      const dup = await ctx.db
        .query("whatsappInbound")
        .withIndex("by_wamid", (q) => q.eq("wamid", m.wamid))
        .first();
      if (dup) {
        duplicates++;
        continue;
      }
      const recent = await ctx.db
        .query("whatsappInbound")
        .withIndex("by_phone", (q) => q.eq("phone", m.from).gte("at", now - RATE_LIMIT.windowMs))
        .take(RATE_LIMIT.max + 1);
      const overLimit = recent.length >= RATE_LIMIT.max;
      const inboundId = await ctx.db.insert("whatsappInbound", {
        wamid: m.wamid,
        phone: m.from,
        type: m.type,
        payload: overLimit ? undefined : JSON.stringify(m.payload),
        status: overLimit ? "limitada" : "recebida",
        at: now,
      });
      let session = await sessionOf(ctx, m.from);
      if (!session) {
        const id = await ctx.db.insert("whatsappSessions", { phone: m.from, lastInboundAt: now });
        session = (await ctx.db.get(id))!;
      } else {
        await ctx.db.patch(session._id, { lastInboundAt: now });
      }
      if (overLimit) {
        limited++;
        // Um aviso por janela do rate limit (não responde a cada mensagem do flood).
        if (!session.limitNoticeAt || now - session.limitNoticeAt > RATE_LIMIT.windowMs) {
          await ctx.db.patch(session._id, { limitNoticeAt: now });
          await ctx.scheduler.runAfter(0, internal.whatsapp.sendNotice, { phone: m.from, text: LIMIT_MESSAGE });
        }
        continue;
      }
      accepted++;
      await ctx.scheduler.runAfter(0, internal.whatsapp.processInbound, { inboundId });
    }
    return { accepted, duplicates, limited };
  },
});

type InboundContext = {
  inbound: Doc<"whatsappInbound">;
  payload: InboundPayload;
  candidates: Array<{ businessId: Id<"businesses">; userId: Id<"users">; role: Tenant["role"]; name: string }>;
  current: { businessId: Id<"businesses">; userId: Id<"users">; role: Tenant["role"]; name: string } | null;
  unknownNoticeAt: number | null;
};

export const inboundContext = internalQuery({
  args: { inboundId: v.id("whatsappInbound") },
  handler: async (ctx, { inboundId }): Promise<InboundContext | null> => {
    const inbound = await ctx.db.get(inboundId);
    if (!inbound || inbound.status !== "recebida") return null;
    const candidates = await candidatesFor(ctx, inbound.phone);
    const session = await sessionOf(ctx, inbound.phone);
    const slim = (t: Tenant) => ({ businessId: t.businessId, userId: t.userId, role: t.role, name: t.business.name });
    const current = currentTenant(candidates, session);
    let payload: InboundPayload = {};
    try {
      payload = JSON.parse(inbound.payload ?? "{}") as InboundPayload;
    } catch {
      payload = {};
    }
    return {
      inbound,
      payload,
      candidates: candidates.map(slim),
      current: current ? slim(current) : null,
      unknownNoticeAt: session?.unknownNoticeAt ?? null,
    };
  },
});

/** Fim do processamento: a mensagem não guarda conteúdo depois de tratada (só o wamid para idempotência). */
export const finishInbound = internalMutation({
  args: { inboundId: v.id("whatsappInbound"), status: v.union(v.literal("processada"), v.literal("erro")) },
  handler: async (ctx, { inboundId, status }): Promise<void> => {
    const row = await ctx.db.get(inboundId);
    if (row) await ctx.db.patch(inboundId, { status, payload: undefined });
  },
});

/** Telefone desconhecido: um aviso por dia (sem vazar nada, sem gastar orçamento de negócio nenhum). */
export const claimUnknownNotice = internalMutation({
  args: { phone: v.string() },
  handler: async (ctx, { phone }): Promise<boolean> => {
    const session = await sessionOf(ctx, phone);
    const now = Date.now();
    if (session?.unknownNoticeAt && now - session.unknownNoticeAt < 24 * 3600000) return false;
    if (session) await ctx.db.patch(session._id, { unknownNoticeAt: now });
    else await ctx.db.insert("whatsappSessions", { phone, lastInboundAt: now, unknownNoticeAt: now });
    return true;
  },
});

/** Telefone em mais de um negócio: guarda a mensagem para depois da escolha (ou limpa, em "trocar negócio"). */
export const askBusiness = internalMutation({
  args: { phone: v.string(), inboundId: v.optional(v.id("whatsappInbound")) },
  handler: async (ctx, { phone, inboundId }): Promise<void> => {
    const session = await sessionOf(ctx, phone);
    if (!session) return;
    await ctx.db.patch(session._id, { businessId: undefined, userId: undefined, threadId: undefined, pendingInboundId: inboundId });
  },
});

/** Escolha na lista: revalida que o negócio é deste telefone e reprocessa a mensagem que estava esperando. */
export const chooseBusiness = internalMutation({
  args: { phone: v.string(), businessId: v.string() },
  handler: async (ctx, { phone, businessId }): Promise<{ name: string } | null> => {
    const id = ctx.db.normalizeId("businesses", businessId);
    const tenant = id ? (await candidatesFor(ctx, phone)).find((c) => c.businessId === id) : undefined;
    const session = await sessionOf(ctx, phone);
    if (!tenant || !session) return null;
    const pending = session.pendingInboundId ? await ctx.db.get(session.pendingInboundId) : null;
    await ctx.db.patch(session._id, {
      businessId: tenant.businessId,
      userId: tenant.userId,
      threadId: undefined,
      pendingInboundId: undefined,
    });
    if (pending && pending.phone === phone && pending.status === "recebida" && Date.now() - pending.at < 3600000) {
      await ctx.scheduler.runAfter(0, internal.whatsapp.processInbound, { inboundId: pending._id });
    }
    return { name: tenant.business.name };
  },
});

/** Conversa ativa do usuário (a MESMA da web: lib/autonomy.threadExpired decide quando abre outra). */
const activeThread = (ctx: DbCtx, tenant: { businessId: Id<"businesses">; userId: Id<"users"> }) =>
  activeThreadFor(ctx, tenant.businessId, tenant.userId);

/** Mensagens deste telefone que esperam a vez (mais antigas primeiro). */
async function queuedInbound(ctx: DbCtx, phone: string): Promise<Doc<"whatsappInbound">[]> {
  return (
    await ctx.db
      .query("whatsappInbound")
      .withIndex("by_phone", (q) => q.eq("phone", phone).gte("at", Date.now() - 3600000))
      .collect()
  ).filter((m) => m.status === "na_fila");
}

const queuedText = (m: Doc<"whatsappInbound">): string => {
  try {
    return String((JSON.parse(m.payload ?? "{}") as { text?: unknown }).text ?? "").trim();
  } catch {
    return "";
  }
};

/** Várias mensagens seguidas viram uma pergunta só (as mais recentes, se passar do limite). */
function joinTexts(texts: string[]): string {
  const joined = texts.filter(Boolean).join("\n");
  return joined.length > MAX_INPUT_CHARS ? joined.slice(-MAX_INPUT_CHARS) : joined;
}

/** Abre a vez: junta o que estava na fila com o texto novo, limpa a fila e agenda a resposta. */
async function runTurn(ctx: MutationCtx, phone: string, tenant: Tenant, text: string, queued: Doc<"whatsappInbound">[]) {
  const session = await sessionOf(ctx, phone);
  for (const q of queued) await ctx.db.patch(q._id, { status: "processada", payload: undefined });
  // Sem threadId: startTurn usa a conversa ativa (a mesma da web) ou abre outra herdando o resumo.
  const result = await startTurn(ctx, {
    businessId: tenant.businessId,
    userId: tenant.userId,
    text: joinTexts([...queued.map(queuedText), text]),
    channel: "whatsapp",
    phone,
  });
  if (session) await ctx.db.patch(session._id, { threadId: result.threadId, businessId: tenant.businessId, userId: tenant.userId });
  return result;
}

/**
 * Texto (ou áudio transcrito, ou legenda) → pergunta na conversa de WhatsApp do usuário. Se o copiloto
 * ainda está respondendo a anterior, a mensagem entra na fila (nada de "Ainda estou respondendo" e a
 * mensagem perdida): ela é respondida, junto com as outras que chegarem, quando a resposta atual sair.
 */
export const startWhatsappTurn = internalMutation({
  args: {
    phone: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    inboundId: v.optional(v.id("whatsappInbound")),
  },
  handler: async (
    ctx,
    { phone, businessId, userId, text, inboundId },
  ): Promise<{ queued: true } | { queued: false; threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> => {
    const tenant = await requirePhoneTenant(ctx, phone, { businessId, userId }, "copiloto_usar");
    const thread = await activeThread(ctx, tenant);
    if (inboundId && text.trim() && thread && (await threadBusy(ctx, thread._id))) {
      await ctx.db.patch(inboundId, { status: "na_fila", payload: JSON.stringify({ text: text.trim() }) });
      return { queued: true };
    }
    // O que ficou na fila (ex.: a resposta anterior caiu sem terminar) vai junto, antes do texto novo.
    return { queued: false, ...(await runTurn(ctx, phone, tenant, text, await queuedInbound(ctx, phone))) };
  },
});

/** Resposta entregue: a próxima da fila (todas as que chegaram, juntas) vira a pergunta seguinte. */
export const startQueuedTurn = internalMutation({
  args: { phone: v.string() },
  handler: async (ctx, { phone }): Promise<boolean> => queuedTurn(ctx, phone),
});

/** Conversa única: a resposta da WEB terminou — as mensagens do Zap que esperavam por ela ganham a vez. */
export const drainQueueFor = internalMutation({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<boolean> => {
    const phone = await phoneFor(ctx, businessId, userId);
    return phone ? queuedTurn(ctx, phone) : false;
  },
});

async function queuedTurn(ctx: MutationCtx, phone: string): Promise<boolean> {
  const queued = await queuedInbound(ctx, phone);
  if (!queued.length) return false;
  const session = await sessionOf(ctx, phone);
  const tenant = currentTenant(await candidatesFor(ctx, phone), session);
  if (!tenant || !can(tenant.role, "copiloto_usar")) {
    for (const q of queued) await ctx.db.patch(q._id, { status: "erro", payload: undefined });
    return false;
  }
  const thread = await activeThread(ctx, tenant);
  if (thread && (await threadBusy(ctx, thread._id))) return false; // a vez chega no fim desta resposta
  await runTurn(ctx, phone, tenant, "", queued);
  return true;
}

/**
 * Botões ✅/✖️: mesma lógica do `copilot.confirmAction`, com a identidade vinda do telefone. Só vale do
 * mesmo usuário (e do mesmo telefone) que fez o pedido; ação irreversível pede o 2º toque (`final`).
 */
export const confirmFromWhatsapp = internalMutation({
  args: { phone: v.string(), messageId: v.string(), accept: v.boolean(), final: v.optional(v.boolean()) },
  handler: async (
    ctx,
    { phone, messageId, accept, final },
  ): Promise<{ ok: boolean; message: string; needsFinal?: boolean; batch?: boolean }> => {
    const id = ctx.db.normalizeId("chatMessages", messageId);
    const msg = id ? await ctx.db.get(id) : null;
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    if (!msg || !thread?.userId) throw new ConvexError("Essa conversa não foi encontrada.");
    // A conversa precisa ser do usuário ligado a ESTE telefone, com a membership ainda valendo.
    const tenant = await requirePhoneTenant(ctx, phone, { businessId: thread.businessId, userId: thread.userId }, "copiloto_usar").catch(
      () => {
        throw new ConvexError("Essa conversa não foi encontrada.");
      },
    );
    return resolvePendingAction(ctx, { msg, thread, tenant, accept, final, phone, channel: "whatsapp" });
  },
});

/** Aprova carimbando também a publicação imediata (igual a Aprovar + Publicar agora no Estúdio). */
export const postDecision = internalMutation({
  args: {
    phone: v.string(),
    postId: v.string(),
    decision: v.union(v.literal("aprovar_post"), v.literal("rejeitar_post")),
  },
  handler: async (ctx, { phone, postId, decision }): Promise<string> => {
    const id = ctx.db.normalizeId("posts", postId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post) throw new ConvexError("Post não encontrado.");
    const session = await sessionOf(ctx, phone);
    const tenant = await requirePhoneTenant(
      ctx,
      phone,
      { businessId: post.businessId, userId: session?.businessId === post.businessId ? session.userId : undefined },
      "conteudo_publicar",
    );
    if (!visibleToViewer(post.createdByUserId, tenant.userId)) throw new ConvexError("Post não encontrado.");
    if (decision === "rejeitar_post") {
      if (post.status !== "aprovacao") return "Esse post já saiu da fila de aprovação.";
      await rejectPost(ctx, post);
      return "Post rejeitado. Se veio de uma tendência, ela voltou para o radar.";
    }
    if (post.status === "aprovacao") {
      // Exigências da publicação: o MP4 do Reel e os JPEGs dos slides são gerados no navegador (Estúdio).
      // Exigências da publicação: o MP4 do Reel e os JPEGs dos slides. Faltando, o servidor gera e manda aqui.
      const missingVideo = post.format === "reel" && !(post.render.status === "pronto" && post.render.url);
      const missingSlides = Boolean(post.slides?.length) && (post.slideImages?.length ?? 0) !== post.slides!.length;
      if (missingVideo || missingSlides) {
        if (post.serverRender?.status !== "erro" && tenant.userId)
          await ctx.scheduler.runAfter(0, internal.render.requestRenderForPost, { postId: post._id, notifyUserId: tenant.userId });
        return post.serverRender?.status === "erro"
          ? "Não consegui gerar o vídeo/as imagens por aqui. Abra a prévia pelo link que mandei ou o Estúdio no app."
          : missingVideo
            ? "O vídeo deste Reel ainda está sendo gerado. Eu mando aqui quando ficar pronto e aí é só tocar em Aprovar."
            : "As imagens dos slides estão sendo montadas. Eu mando aqui quando ficarem prontas e aí é só tocar em Aprovar.";
      }
      await approvePost(ctx, post);
    } else if (post.status !== "agendado") {
      return post.status === "publicado" ? "Esse post já foi publicado." : "Esse post já saiu da fila de aprovação.";
    }
    const fresh = (await ctx.db.get(post._id))!;
    await publishPostNow(ctx, fresh);
    return tenant.business.isDemo
      ? "Aprovado! Publicando agora (na demo a publicação pode ser simulada). Eu aviso no app quando sair."
      : "Aprovado! Publicando agora no Instagram. Acompanhe no Estúdio.";
  },
});

/** Mídia recebida → biblioteca: mesmo caminho do upload da web (tetos, orçamento, análise da Nina). */
export const saveInboundMedia = internalMutation({
  args: {
    phone: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    storageId: v.id("_storage"),
    filename: v.string(),
    contentType: v.string(),
  },
  handler: async (ctx, args): Promise<Id<"media">> => {
    const tenant = await requirePhoneTenant(ctx, args.phone, { businessId: args.businessId, userId: args.userId }, "midia_enviar");
    return insertLibraryMedia(ctx, tenant, { storageId: args.storageId, filename: args.filename, contentType: args.contentType });
  },
});

/** Áudio custa uma unidade (a transcrição chama o Gemini), igual à URL de upload do diário. */
export const chargeAudio = internalMutation({
  args: { phone: v.string(), businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, args): Promise<void> => {
    const tenant = await requirePhoneTenant(ctx, args.phone, { businessId: args.businessId, userId: args.userId }, "copiloto_usar");
    await consumeBudget(ctx, tenant.businessId, 1);
  },
});

// ---------- Processamento ----------

const errorText = (error: unknown) => (error instanceof ConvexError ? String(error.data) : GENERIC_ERROR);

export const processInbound = internalAction({
  args: { inboundId: v.id("whatsappInbound") },
  handler: async (ctx, { inboundId }): Promise<void> => {
    const data = await ctx.runQuery(internal.whatsapp.inboundContext, { inboundId });
    if (!data) return;
    const { inbound, payload, candidates } = data;
    const phone = inbound.phone;
    const reply = (...messages: OutboundMessage[]) => sendMessages(ctx, phone, messages);
    let keep = false;
    let failed = false;
    try {
      if (!candidates.length) {
        if (await ctx.runMutation(internal.whatsapp.claimUnknownNotice, { phone }))
          await reply({ kind: "text", text: UNKNOWN_PHONE_MESSAGE });
        return;
      }
      const action = inbound.type === "interactive" ? parseReplyId(payload.replyId) : null;
      const cmd = inbound.type === "text" ? command(payload.text) : null;

      // Escolha de negócio (lista) e "trocar negócio".
      if (action?.kind === "negocio") {
        const chosen = await ctx.runMutation(internal.whatsapp.chooseBusiness, { phone, businessId: action.businessId });
        await reply({
          kind: "text",
          text: chosen ? `Pronto, agora falamos de *${chosen.name}*. Pode perguntar.` : "Não achei esse negócio. Escreva *trocar negócio*.",
        });
        return;
      }
      if (cmd === "ajuda") {
        await reply({ kind: "text", text: HELP_MESSAGE });
        return;
      }
      // Cliques em botões resolvem o negócio pelo próprio documento (revalidado na mutation).
      if (action?.kind === "confirmar" || action?.kind === "cancelar" || action?.kind === "confirmar_final") {
        const out = await ctx.runMutation(internal.whatsapp.confirmFromWhatsapp, {
          phone,
          messageId: action.messageId,
          accept: action.kind !== "cancelar",
          final: action.kind === "confirmar_final",
        });
        // Irreversível: repete o resumo do que vai acontecer e pede o 2º toque.
        if (out.needsFinal) {
          await reply({
            kind: "buttons",
            body: out.message,
            buttons: [
              { id: replyId({ kind: "confirmar_final", messageId: action.messageId }), title: "Sim, pode fazer" },
              { id: replyId({ kind: "cancelar", messageId: action.messageId }), title: "✖️ Cancelar" },
            ],
          });
          return;
        }
        const text =
          out.message === "Esta ação já foi resolvida."
            ? out.message
            : out.batch
              ? toWhatsappText(out.message)
              : out.ok
                ? action.kind !== "cancelar"
                  ? `✅ Feito: ${out.message}.`
                  : "Cancelado."
                : `Não deu: ${out.message}`;
        await reply({ kind: "text", text });
        return;
      }
      if (action?.kind === "aprovar_post" || action?.kind === "rejeitar_post") {
        const text = await ctx.runMutation(internal.whatsapp.postDecision, { phone, postId: action.postId, decision: action.kind });
        await reply({ kind: "text", text });
        return;
      }
      if (action?.kind === "editar_post") {
        const base = siteBase();
        await reply({
          kind: "text",
          text: base ? `Abra o Estúdio para editar: ${base}/estudio` : "Abra o Estúdio no app para editar este post.",
        });
        return;
      }

      const current = data.current;
      if (cmd === "trocar_negocio" || (!current && candidates.length > 1)) {
        await ctx.runMutation(internal.whatsapp.askBusiness, { phone, inboundId: cmd ? undefined : inboundId });
        keep = !cmd; // a mensagem espera a escolha e é processada depois
        await reply({
          kind: "list",
          body: cmd ? "Com qual negócio você quer falar?" : "Seu número está em mais de um negócio. Com qual você quer falar?",
          button: "Escolher negócio",
          rows: candidates.map((c) => ({ id: replyId({ kind: "negocio", businessId: c.businessId }), title: c.name })),
        });
        return;
      }
      if (!current) {
        await reply({ kind: "text", text: "Não achei esse negócio. Escreva *trocar negócio*." });
        return;
      }
      const who = { phone, businessId: current.businessId, userId: current.userId };
      const ask = async (text: string) => {
        const turn = await ctx.runMutation(internal.whatsapp.startWhatsappTurn, { ...who, text, inboundId });
        if (turn.queued) keep = true; // fica na fila com o texto; respondida quando a resposta atual sair
        await markRead(inbound.wamid);
      };

      switch (inbound.type) {
        case "text":
        case "button": {
          if (!can(current.role, "copiloto_usar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "copiloto_usar") });
            return;
          }
          await ask(payload.text ?? "");
          return;
        }
        case "audio": {
          if (!can(current.role, "copiloto_usar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "copiloto_usar") });
            return;
          }
          if (!hasGemini()) {
            await reply({ kind: "text", text: "Ainda não consigo ouvir áudios por aqui. Pode escrever?" });
            return;
          }
          const mime = audioMime(payload.mimeType);
          if (!mime || !payload.mediaId) {
            await reply({ kind: "text", text: UNSUPPORTED_MESSAGE });
            return;
          }
          await ctx.runMutation(internal.whatsapp.chargeAudio, who);
          // Privacidade: o áudio fica só em memória (nunca vai para o storage), igual ao diário.
          const file = await downloadMedia(payload.mediaId, MAX_AUDIO_BYTES, "Áudio longo demais (até 1 minuto).");
          await ask(await transcribeAudio(file.bytes, mime));
          return;
        }
        case "image":
        case "video":
        case "document": {
          const mime = (payload.mimeType ?? "").split(";")[0].trim().toLowerCase();
          if (!payload.mediaId || !/^(image|video)\//.test(mime)) {
            await reply({ kind: "text", text: "Por aqui a biblioteca aceita só fotos e vídeos." });
            return;
          }
          // Capacidade ANTES de baixar qualquer coisa (revalidada na mutation que cria a mídia).
          if (!can(current.role, "midia_enviar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "midia_enviar") });
            return;
          }
          const file = await downloadMedia(payload.mediaId, MAX_INBOUND_MEDIA_BYTES, "Arquivo acima de 14 MB. Envie um corte menor.");
          const storageId = await ctx.storage.store(new Blob([file.bytes], { type: mime }));
          try {
            await ctx.runMutation(internal.whatsapp.saveInboundMedia, {
              ...who,
              storageId,
              filename: payload.filename ?? defaultFilename(mime, inbound.at),
              contentType: mime,
            });
          } catch (error) {
            await ctx.storage.delete(storageId).catch(() => undefined);
            throw error;
          }
          const video = mime.startsWith("video/");
          await reply({
            kind: "text",
            text: `Recebi ${video ? "o vídeo" : "a foto"}! Já está na biblioteca e a Nina está analisando…`,
          });
          // Legenda vira pergunta para o copiloto (se o papel conversa com ele).
          if (payload.caption?.trim() && can(current.role, "copiloto_usar")) {
            await ask(`Mandei ${video ? "um vídeo" : "uma foto"} pela biblioteca do WhatsApp com esta legenda: ${payload.caption.trim()}`);
          }
          return;
        }
        case "reaction":
          return;
        default:
          await reply({ kind: "text", text: UNSUPPORTED_MESSAGE });
      }
    } catch (error) {
      failed = !(error instanceof ConvexError);
      if (failed) console.error("whatsapp.process", inbound.type, (error as Error).message);
      await reply({ kind: "text", text: errorText(error) }).catch(() => undefined);
    } finally {
      if (!keep) await ctx.runMutation(internal.whatsapp.finishInbound, { inboundId, status: failed ? "erro" : "processada" });
    }
  },
});

function defaultFilename(mime: string, at: number): string {
  const ext =
    mime
      .split("/")[1]
      ?.replace("jpeg", "jpg")
      .replace(/[^a-z0-9]/g, "") || "bin";
  return `whatsapp-${new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`;
}

// ---------- Saída ----------

/** Resposta do copiloto terminou (agendado por copilot.patchMessage em conversas de WhatsApp). */
export const replyContext = internalQuery({
  args: { messageId: v.id("chatMessages") },
  handler: async (
    ctx,
    { messageId },
  ): Promise<{
    phone: string;
    content: string;
    status: string;
    pending: { label: string; count: number; irreversible: boolean } | null;
    businessId: Id<"businesses">;
    userId: Id<"users">;
  } | null> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    // Conversa única: só vai para o WhatsApp o que é deste canal (a pergunta veio de lá, ou o aviso é para lá).
    if (!msg || !thread?.userId || channelOf(msg, thread) !== "whatsapp") return null;
    const phone = await phoneFor(ctx, thread.businessId, thread.userId, thread._id);
    if (!phone) return null;
    return {
      phone,
      content: msg.content,
      status: msg.status,
      pending: (() => {
        const open = actionsOf(msg).filter((a) => !a.outcome);
        if (!open.length || !msg.pendingAction) return null;
        return {
          label: msg.pendingAction.label,
          count: open.length,
          irreversible: open.some((a) => isIrreversible(a.tool, parseArgs(a.args))),
        };
      })(),
      businessId: thread.businessId,
      userId: thread.userId,
    };
  },
});

/**
 * Telefone para responder: o wa_id da sessão desta conversa (exatamente como o WhatsApp mandou) ou,
 * sem sessão, o telefone cadastrado na membership.
 */
async function phoneFor(
  ctx: DbCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  threadId?: Id<"chatThreads">,
): Promise<string | null> {
  if (threadId) {
    const byThread = await ctx.db
      .query("whatsappSessions")
      .withIndex("by_thread", (q) => q.eq("threadId", threadId))
      .first();
    if (byThread) return byThread.phone;
  }
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  if (!membership?.phone) return null;
  for (const variant of phoneVariants(membership.phone)) {
    const session = await sessionOf(ctx, variant);
    if (session) return session.phone;
  }
  return membership.phone;
}

export const deliverReply = internalAction({
  // previewPostId: retorno de um pedido do copiloto (a Nina terminou) — o texto e, logo depois, a prévia.
  args: { messageId: v.id("chatMessages"), previewPostId: v.optional(v.id("posts")) },
  handler: async (ctx, { messageId, previewPostId }): Promise<void> => {
    const data = await ctx.runQuery(internal.whatsapp.replyContext, { messageId });
    if (!data) return;
    const text = toWhatsappText(data.content) || (data.status === "erro" ? GENERIC_ERROR : "");
    const messages: OutboundMessage[] = splitMessage(text).map((t) => ({ kind: "text" as const, text: t }));
    if (data.pending) {
      const warn = data.pending.irreversible ? "\n\n⚠️ Tem coisa que não dá para desfazer: vou repetir o resumo antes." : "";
      messages.push({
        kind: "buttons",
        body: `*Confirma?*\n${toWhatsappText(data.pending.label)}${warn}`,
        buttons: [
          { id: replyId({ kind: "confirmar", messageId }), title: data.pending.count > 1 ? "✅ Confirmar tudo" : "✅ Confirmar" },
          { id: replyId({ kind: "cancelar", messageId }), title: "✖️ Cancelar" },
        ],
      });
    }
    await sendMessages(ctx, data.phone, messages);
    if (previewPostId) await sendPreview(ctx, { businessId: data.businessId, userId: data.userId, postId: previewPostId });
    // Mensagens que chegaram enquanto esta resposta era gerada: agora é a vez delas.
    await ctx.runMutation(internal.whatsapp.startQueuedTurn, { phone: data.phone });
  },
});

export const sendNotice = internalAction({
  args: { phone: v.string(), text: v.string() },
  handler: async (ctx, { phone, text }): Promise<void> => {
    await sendMessages(ctx, phone, [{ kind: "text", text }]);
  },
});

/** Para o agente principal: texto livre ao membro (respeita a janela de 24h; fora dela não envia). */
export const sendText = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: async (ctx, { businessId, userId, text }): Promise<SendResult> => {
    const phone = await ctx.runQuery(internal.whatsapp.memberPhone, { businessId, userId });
    if (!phone) return { sent: 0, skipped: 0, reason: "sem telefone cadastrado" };
    return sendMessages(
      ctx,
      phone,
      splitMessage(toWhatsappText(text)).map((t) => ({ kind: "text" as const, text: t })),
    );
  },
});

export const memberPhone = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<string | null> => {
    if (!(await membershipOf(ctx, userId, businessId))) return null;
    return phoneFor(ctx, businessId, userId);
  },
});

type PreviewContext =
  | { ok: false; reason: string }
  | {
      ok: true;
      phone: string;
      canPublish: boolean;
      status: Doc<"posts">["status"];
      format: Doc<"posts">["format"];
      title: string;
      caption: string;
      videoUrl: string | null;
      videoTooBig: boolean;
      imageUrls: string[];
      /** Falta o MP4 do Reel ou os JPEGs dos slides: o servidor pode gerar antes de mandar a prévia. */
      needsRender: boolean;
      renderStatus: NonNullable<Doc<"posts">["serverRender"]>["status"] | null;
    };

export const previewContext = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users"), postId: v.id("posts") },
  handler: async (ctx, { businessId, userId, postId }): Promise<PreviewContext> => {
    const tenant = await membershipOf(ctx, userId, businessId);
    const post = await ctx.db.get(postId);
    if (!tenant || !post || post.businessId !== businessId || !visibleToViewer(post.createdByUserId, userId))
      return { ok: false, reason: "post não encontrado" };
    const phone = await phoneFor(ctx, businessId, userId);
    if (!phone) return { ok: false, reason: "sem telefone cadastrado" };
    let videoUrl: string | null = null;
    let videoTooBig = false;
    if (post.format === "reel" && post.render.status === "pronto" && post.render.url) {
      videoUrl = post.render.url;
      // Vídeo gerado no navegador fica no storage: confere o tamanho (WhatsApp aceita até 16 MB).
      const storageId =
        post.render.provider === "navegador" && post.render.jobId ? ctx.db.system.normalizeId("_storage", post.render.jobId) : null;
      const meta = storageId ? await ctx.db.system.get(storageId) : null;
      if (meta && meta.size > MAX_OUTBOUND_VIDEO_BYTES) videoTooBig = true;
    }
    const slideUrls = (await Promise.all((post.slideImages ?? []).map((id) => ctx.storage.getUrl(id)))).filter((u): u is string =>
      Boolean(u),
    );
    let imageUrls = slideUrls;
    if (!imageUrls.length && !videoUrl) {
      // Sem slides gerados: a primeira foto real dos cortes (mídia visível para este usuário).
      for (const take of post.takes) {
        const m = await ctx.db.get(take.mediaId);
        if (m?.kind === "image" && (m.storageId || m.publicPath) && visibleToViewer(m.uploaderUserId, userId)) {
          // Foto do banco de imagens da demo mora no site (public/demo-media): endereço absoluto.
          const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
          const url = m.storageId ? await ctx.storage.getUrl(m.storageId) : site ? `${site}${m.publicPath}` : null;
          if (url) {
            imageUrls = [url];
            break;
          }
        }
      }
    }
    const caption = [post.caption, post.hashtags.join(" ")].filter(Boolean).join("\n\n");
    return {
      ok: true,
      phone,
      canPublish: can(tenant.role, "conteudo_publicar"),
      status: post.status,
      format: post.format,
      title: post.title,
      caption,
      videoUrl,
      videoTooBig,
      imageUrls: imageUrls.slice(0, 10),
      needsRender:
        (post.format === "reel" && !videoUrl) ||
        (post.format !== "reel" && (post.slides?.length ?? 0) > 0 && slideUrls.length !== post.slides!.length) ||
        (post.format !== "reel" && !post.slides?.length && Boolean(post.hook || post.cta)),
      renderStatus: post.serverRender?.status ?? null,
    };
  },
});

/**
 * Prévia de um post no WhatsApp: vídeo do Reel (render.url) ou imagens dos slides, a legenda e os botões
 * "Aprovar e publicar" / "Editar no app" / "Rejeitar" (aprovar/rejeitar só para quem tem conteudo_publicar).
 * O copiloto pode expor isto como ferramenta depois (o negócio e o usuário vêm da conversa verificada).
 */
export const sendPostPreview = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), postId: v.id("posts") },
  handler: async (ctx, args): Promise<SendResult> => sendPreview(ctx, args),
});

async function sendPreview(
  ctx: ActionCtx,
  args: { businessId: Id<"businesses">; userId: Id<"users">; postId: Id<"posts"> },
): Promise<SendResult> {
  const p = await ctx.runQuery(internal.whatsapp.previewContext, args);
  if (!p.ok) return { sent: 0, skipped: 0, reason: p.reason };
  // Sem vídeo/slides ainda: o servidor gera e a prévia completa chega sozinha quando ficar pronto
  // (render.done → sendPostPreview). Se o servidor não estiver configurado ou já falhou, segue o link /previa.
  if (p.needsRender && p.renderStatus !== "erro" && p.renderStatus !== "pronto") {
    const r: { ok: boolean } = await ctx.runAction(internal.render.requestRenderForPost, { postId: args.postId, notifyUserId: args.userId });
    if (r.ok)
      return sendMessages(ctx, p.phone, [
        {
          kind: "text",
          text:
            p.format === "reel"
              ? `🎬 *${p.title}*: estou gerando o vídeo agora. Em 1 ou 2 minutos eu mando aqui para você aprovar.`
              : `🖼️ *${p.title}*: estou montando as imagens. Em instantes eu mando aqui para você aprovar.`,
        },
      ]);
  }
  const header = `*${p.title}*`;
  const messages: OutboundMessage[] = [];
  if (p.videoUrl && !p.videoTooBig) {
    messages.push({ kind: "video", link: p.videoUrl, caption: `${header}\n\n${p.caption}` });
  } else if (p.imageUrls.length) {
    p.imageUrls.forEach((link, i) => messages.push({ kind: "image", link, ...(i === 0 ? { caption: `${header}\n\n${p.caption}` } : {}) }));
  } else {
    messages.push({ kind: "text", text: `${header}\n\n${p.caption}` });
  }
  if (p.videoUrl && p.videoTooBig) messages.push({ kind: "text", text: `O vídeo é grande para o WhatsApp. Assista aqui: ${p.videoUrl}` });
  {
    // Link da prévia completa (vale 48 h): Reel sem vídeo toca no celular e gera o MP4 lá (o vídeo volta
    // neste chat); foto/carrossel mostra as imagens como vão para o Instagram.
    const token: string = await ctx.runMutation(internal.preview.createLink, args);
    const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
    const link = `${site}/previa/${token}`;
    messages.push({
      kind: "text",
      text:
        p.format === "reel" && !p.videoUrl
          ? `🎬 *Veja o Reel* e toque em *Gerar vídeo* (abre no celular, vale 48 h):\n${link}\n\nAssim que o vídeo ficar pronto, eu mando ele aqui.`
          : `👀 Prévia completa, do jeito que vai para o Instagram (vale 48 h):\n${link}`,
    });
  }

  const pendingDecision = p.status === "aprovacao" || p.status === "agendado";
  const buttons = [
    ...(p.canPublish && pendingDecision
      ? [{ id: replyId({ kind: "aprovar_post", postId: args.postId }), title: "Aprovar e publicar" }]
      : []),
    { id: replyId({ kind: "editar_post", postId: args.postId }), title: "Editar no app" },
    ...(p.canPublish && p.status === "aprovacao"
      ? [{ id: replyId({ kind: "rejeitar_post", postId: args.postId }), title: "Rejeitar" }]
      : []),
  ];
  messages.push({
    kind: "buttons",
    body: p.canPublish ? "O que faço com este post?" : "Seu papel não aprova posts; dá para ver e editar no app.",
    buttons,
  });
  return sendMessages(ctx, p.phone, messages);
}

// ---------- Graph API ----------

export type SendResult = { sent: number; skipped: number; reason?: string };

export const windowFor = internalQuery({
  args: { phone: v.string() },
  handler: async (ctx, { phone }): Promise<number | null> => (await sessionOf(ctx, phone))?.lastInboundAt ?? null,
});

export const logOutbound = internalMutation({
  args: {
    rows: v.array(
      v.object({
        phone: v.string(),
        kind: v.string(),
        status: v.union(v.literal("enviada"), v.literal("fora_da_janela"), v.literal("erro"), v.literal("desligado")),
        preview: v.string(),
        wamid: v.optional(v.string()),
        error: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, { rows }): Promise<void> => {
    const at = Date.now();
    for (const row of rows) await ctx.db.insert("whatsappOutbound", { ...row, at });
  },
});

/**
 * Envia em ordem. Sem configuração: registra "desligado". Fora da janela de 24h: registra "fora_da_janela"
 * e não envia. TODO(templates): fora da janela, mandar um template aprovado pela Meta (ex.: "post pronto
 * para aprovar") que reabre a conversa quando o usuário responde.
 */
async function sendMessages(ctx: ActionCtx, phone: string, messages: OutboundMessage[]): Promise<SendResult> {
  if (!messages.length) return { sent: 0, skipped: 0 };
  const cfg = whatsappConfig();
  const lastInboundAt = await ctx.runQuery(internal.whatsapp.windowFor, { phone });
  const inWindow = lastInboundAt !== null && Date.now() - lastInboundAt < SERVICE_WINDOW_MS;
  const rows: Array<{
    phone: string;
    kind: string;
    status: "enviada" | "fora_da_janela" | "erro" | "desligado";
    preview: string;
    wamid?: string;
    error?: string;
  }> = [];
  let sent = 0;
  for (const message of messages) {
    const base = { phone, kind: message.kind, preview: previewOf(message) };
    if (!cfg) {
      rows.push({ ...base, status: "desligado" });
      continue;
    }
    // Template aprovado pela Meta é o único que sai fora da janela de 24h.
    if (!inWindow && message.kind !== "template") {
      rows.push({ ...base, status: "fora_da_janela" });
      continue;
    }
    try {
      const out = await graphJson<{ messages?: Array<{ id?: string }> }>(cfg, `/${cfg.phoneNumberId}/messages`, {
        method: "POST",
        body: JSON.stringify(graphPayload(phone, message)),
      });
      rows.push({ ...base, status: "enviada", wamid: out.messages?.[0]?.id });
      sent++;
    } catch (error) {
      rows.push({ ...base, status: "erro", error: clip((error as Error).message, 200) });
    }
  }
  await ctx.runMutation(internal.whatsapp.logOutbound, { rows });
  const skipped = messages.length - sent;
  return {
    sent,
    skipped,
    ...(!cfg ? { reason: "integração desligada" } : !inWindow && skipped ? { reason: "fora da janela de 24h" } : {}),
  };
}

/** Chamada autenticada à Graph API. Erros nunca carregam o token (só status e a mensagem da Meta). */
async function graphJson<T>(cfg: WhatsappConfig, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number } } & T;
  if (!res.ok)
    throw new Error(`Graph ${res.status}${body.error?.code ? ` (${body.error.code})` : ""}: ${clip(body.error?.message ?? "erro", 160)}`);
  return body;
}

/** Baixa a mídia recebida: GET /{media-id} → url (host da Meta) → download com o token. */
async function downloadMedia(mediaId: string, maxBytes: number, tooBig: string): Promise<{ bytes: ArrayBuffer; mime: string }> {
  const cfg = whatsappConfig();
  if (!cfg) throw new ConvexError("O WhatsApp não está configurado.");
  const meta = await graphJson<{ url?: string; mime_type?: string; file_size?: number }>(cfg, `/${encodeURIComponent(mediaId)}`);
  if (Number(meta.file_size) > maxBytes) throw new ConvexError(tooBig);
  if (!isMetaMediaUrl(meta.url)) throw new Error("URL de mídia inesperada");
  const res = await fetch(meta.url!, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`download ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > maxBytes) throw new ConvexError(tooBig);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new ConvexError(tooBig);
  if (!bytes.byteLength) throw new Error("mídia vazia");
  return { bytes, mime: meta.mime_type ?? "" };
}

/** "Visto" + digitando… enquanto o copiloto pensa (melhor esforço: falha aqui não atrapalha a resposta). */
async function markRead(wamid: string): Promise<void> {
  const cfg = whatsappConfig();
  if (!cfg) return;
  await graphJson(cfg, `/${cfg.phoneNumberId}/messages`, {
    method: "POST",
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: wamid, typing_indicator: { type: "text" } }),
  }).catch(() => undefined);
}

/** Avisos de entrega da Meta: guarda o último estado (e o motivo da falha) no registro do envio. */
export const recordStatuses = internalMutation({
  args: { statuses: v.array(v.object({ wamid: v.string(), status: v.string(), error: v.optional(v.string()) })) },
  handler: async (ctx, { statuses }) => {
    for (const st of statuses) {
      const row = await ctx.db
        .query("whatsappOutbound")
        .withIndex("by_wamid", (q) => q.eq("wamid", st.wamid))
        .first();
      if (!row) continue;
      await ctx.db.patch(row._id, {
        delivery: st.status,
        ...(st.status === "failed" ? { status: "erro" as const, error: st.error ?? "falha na entrega (sem detalhe da Meta)" } : {}),
      });
      if (st.status === "failed") console.warn("whatsapp.delivery_failed", st.error ?? "sem detalhe");
    }
  },
});

// ---------- Avisos proativos: urgentes, pedido de OK, "feito sozinho" e resumo diário ----------
// O aviso entra na conversa ativa do membro (a mesma da web: ele responde ali mesmo, com contexto) e vai
// pelo WhatsApp. Fora da janela de 24h da Meta: template WHATSAPP_TEMPLATE_RESUMO, se houver; senão e-mail
// (Resend), como os alertas — menos para avaliação negativa, cujo e-mail o alerts.notify já manda.

type NoticeKind = "urgente" | "ok" | "auto" | "resumo";

/** Quem recebe cada aviso: membros com telefone e a capacidade certa ("auto" só para quem pediu "tudo"). */
export const noticeRecipients = internalQuery({
  args: { businessId: v.id("businesses"), kind: v.union(v.literal("urgente"), v.literal("ok"), v.literal("auto")) },
  handler: async (ctx, { businessId, kind }): Promise<Id<"users">[]> => {
    const members = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId))
      .take(50);
    const out: Id<"users">[] = [];
    for (const m of members) {
      if (!m.phone) continue;
      if (kind === "urgente" && !can(m.role, "avaliacoes_responder")) continue;
      if (kind === "ok" && !can(m.role, "conteudo_publicar")) continue;
      if (kind === "auto") {
        const prefs = await ctx.db
          .query("ownerPrefs")
          .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", m.userId))
          .unique();
        if (prefs?.notices?.mode !== "tudo") continue;
      }
      out.push(m.userId);
    }
    return out;
  },
});

/** Para onde vai o aviso: telefone (e se está na janela de 24h) e o e-mail para o plano B. */
export const noticeTarget = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }) => {
    const tenant = await membershipOf(ctx, userId, businessId);
    if (!tenant) return null;
    const phone = await phoneFor(ctx, businessId, userId);
    const session = phone ? await sessionOf(ctx, phone) : null;
    const user = await ctx.db.get(userId);
    return {
      phone,
      inWindow: Boolean(session && Date.now() - session.lastInboundAt < SERVICE_WINDOW_MS),
      email: user?.email && !isDemoUser(user) && !tenant.business.isDemo ? user.email : null,
      businessName: tenant.business.name,
    };
  },
});

/** Grava o aviso na conversa ativa do membro (abre uma, herdando o resumo, se a última já esqueceu). */
export const postNotice = internalMutation({
  args: {
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    channel: v.union(v.literal("web"), v.literal("whatsapp")),
  },
  handler: async (ctx, { businessId, userId, text, channel }): Promise<Id<"chatMessages"> | null> => {
    if (!(await membershipOf(ctx, userId, businessId))) return null;
    const now = Date.now();
    let thread = await activeThreadFor(ctx, businessId, userId, now);
    if (!thread) {
      // Mesma regra das perguntas: a conversa nova herda o resumo da anterior (o dono responde com contexto).
      const id = await openThread(ctx, { businessId, userId, title: "Avisos do Boca", channel, now });
      thread = (await ctx.db.get(id))!;
    }
    // Aviso não conta como troca (não mexe em lastUserAt/userTurns): a janela de memória é das perguntas.
    const messageId = await ctx.db.insert("chatMessages", {
      threadId: thread._id,
      role: "assistant",
      content: text,
      status: "ok",
      createdAt: now,
      channel,
    });
    await ctx.db.patch(thread._id, { updatedAt: now });
    return messageId;
  },
});

async function deliverNotice(
  ctx: ActionCtx,
  args: { businessId: Id<"businesses">; userId: Id<"users">; text: string; kind: NoticeKind; postId?: Id<"posts"> },
): Promise<"whatsapp" | "template" | "email" | "nada"> {
  const target = await ctx.runQuery(internal.whatsapp.noticeTarget, { businessId: args.businessId, userId: args.userId });
  if (!target) return "nada";
  const cfg = whatsappConfig();
  if (target.phone && cfg && target.inWindow) {
    const messageId = await ctx.runMutation(internal.whatsapp.postNotice, { ...pick(args), channel: "whatsapp" });
    if (messageId)
      await ctx.scheduler.runAfter(0, internal.whatsapp.deliverReply, {
        messageId,
        ...(args.postId ? { previewPostId: args.postId } : {}),
      });
    return "whatsapp";
  }
  // Fora da janela: fica registrado na conversa (aparece no app) e sai pelo template ou pelo e-mail.
  await ctx.runMutation(internal.whatsapp.postNotice, { ...pick(args), channel: "web" });
  const template = process.env.WHATSAPP_TEMPLATE_RESUMO?.trim();
  if (target.phone && cfg && template) {
    const res = await sendMessages(ctx, target.phone, [
      { kind: "template", name: template, language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "pt_BR", bodyText: args.text },
    ]);
    if (res.sent) return "template";
  }
  // Avaliação negativa já tem e-mail próprio (alerts.notify, com opt-in e horário silencioso).
  if (args.kind === "urgente" || !target.email) return "nada";
  const subject = args.kind === "resumo" ? `Resumo do dia · ${target.businessName}` : `Boca a Boca · ${target.businessName}`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${escapeHtml(
    toWhatsappText(args.text).replace(/\*/g, ""),
  )}</div>`;
  const result = await sendEmail({ to: target.email, subject, html });
  await ctx.runMutation(internal.reports.save, {
    businessId: args.businessId,
    to: target.email,
    subject: `[boca] ${subject}`,
    html,
    status: result.status,
    error: result.error,
  });
  return "email";
}

const pick = (a: { businessId: Id<"businesses">; userId: Id<"users">; text: string }) => ({
  businessId: a.businessId,
  userId: a.userId,
  text: a.text,
});
const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Evento do negócio (publicado sozinho, resposta automática, post esperando OK) para quem deve saber. */
export const notifyEvent = internalAction({
  args: {
    businessId: v.id("businesses"),
    kind: v.union(v.literal("ok"), v.literal("auto")),
    text: v.string(),
    postId: v.optional(v.id("posts")),
  },
  handler: async (ctx, { businessId, kind, text, postId }): Promise<void> => {
    const users = await ctx.runQuery(internal.whatsapp.noticeRecipients, { businessId, kind });
    for (const userId of users) await deliverNotice(ctx, { businessId, userId, text, kind, postId });
  },
});

export const reviewsForNotice = internalQuery({
  args: { businessId: v.id("businesses"), signalIds: v.array(v.id("signals")) },
  handler: async (ctx, { businessId, signalIds }) => {
    const out: Array<{ source: string; rating?: number; text: string; draft?: string }> = [];
    for (const id of signalIds) {
      const s = await ctx.db.get(id);
      if (s && s.businessId === businessId && s.replyStatus !== "aprovada")
        out.push({ source: s.source, rating: s.rating, text: s.text, draft: s.replyDraft });
    }
    return out;
  },
});

/** Urgente: avaliação negativa nova vai na hora, com o rascunho, para quem responde avaliações. */
export const urgentReviews = internalAction({
  args: { businessId: v.id("businesses"), signalIds: v.array(v.id("signals")) },
  handler: async (ctx, { businessId, signalIds }): Promise<void> => {
    const reviews = await ctx.runQuery(internal.whatsapp.reviewsForNotice, { businessId, signalIds });
    if (!reviews.length) return;
    const lines = reviews.map(
      (r, i) =>
        `${reviews.length > 1 ? `${i + 1}. ` : ""}${r.rating ? `${r.rating}★ ` : ""}no ${r.source}: “${clip(r.text.replace(/\s+/g, " "), 160)}”${r.draft ? `\nRascunho: “${clip(r.draft, 200)}”` : ""}`,
    );
    const text = [
      `⚠️ *${reviews.length > 1 ? `${reviews.length} avaliações negativas novas` : "Avaliação negativa nova"}*`,
      ...lines,
      'Responda "aprova a resposta" ou me diga o que mudar.',
    ].join("\n");
    const users = await ctx.runQuery(internal.whatsapp.noticeRecipients, { businessId, kind: "urgente" });
    for (const userId of users) await deliverNotice(ctx, { businessId, userId, text, kind: "urgente" });
  },
});

/** Pedido de OK: posts que a Nina deixou na fila fora do copiloto (ciclo, botão) — o copiloto já manda os dele. */
export const okRequests = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), postIds: v.array(v.id("posts")) },
  handler: async (ctx, { businessId, userId, postIds }): Promise<void> => {
    for (const postId of postIds.slice(0, 2)) {
      const p = await ctx.runQuery(internal.whatsapp.previewContext, { businessId, userId, postId });
      if (!p.ok || p.status !== "aprovacao") continue;
      await deliverNotice(ctx, {
        businessId,
        userId,
        kind: "ok",
        text: `📝 A Nina deixou um post esperando o seu OK: *“${p.title}”*. Veja a prévia e decida pelos botões.`,
        postId,
      });
    }
  },
});

export const digestContext = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<DigestData | null> => {
    const tenant = await membershipOf(ctx, userId, businessId);
    if (!tenant) return null;
    const now = Date.now();
    const since = now - 24 * 3600000;
    const autoReplies = await ctx.db
      .query("signals")
      .withIndex("by_business_batch", (q) => q.eq("businessId", businessId).eq("approvalBatchId", `auto-${brDayKey(now)}`))
      .take(200);
    const posts = await ctx.db
      .query("posts")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(80);
    const visible = posts.filter((p) => visibleToViewer(p.createdByUserId, userId));
    const jobs = await ctx.db
      .query("copilotJobs")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("createdAt", since))
      .take(50);
    const snapshot = await ctx.db
      .query("socialSnapshots")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .first();
    const signals = await ctx.db
      .query("signals")
      .withIndex("by_business", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(500);
    const own = signals.filter((s) => !s.competitorId);
    const stats = computeStats(own);
    const when = (ms: number) =>
      new Date(ms).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", hour: "2-digit", minute: "2-digit" });
    return {
      businessName: tenant.business.name,
      autoReplies: autoReplies.length,
      autoPublished: visible
        .filter((p) => p.status === "publicado" && (p.publishedAt ?? 0) >= since && p.publishMode === "instagram")
        .map((p) => clip(p.title, 60)),
      jobsDone: jobs.filter((j) => j.userId === userId && j.status === "ok").map((j) => clip(j.label, 60)),
      upcoming: visible
        .filter((p) => p.status === "agendado" && p.scheduledFor >= now && p.scheduledFor < now + 36 * 3600000)
        .sort((a, b) => a.scheduledFor - b.scheduledFor)
        .map((p) => ({ title: clip(p.title, 60), when: when(p.scheduledFor) })),
      awaitingOk: visible.filter((p) => p.status === "aprovacao").length,
      negativesOpen: own.filter((s) => s.sentiment === "negativo" && s.replyStatus !== "aprovada" && s.date >= now - 30 * 86400000).length,
      followers: snapshot?.followers ?? null,
      reach: snapshot?.reach ?? null,
      rating: stats.averageRating,
      score: own.length ? stats.score : null,
    };
  },
});

/** Resumo diário (cron de hora em hora decide quem está na hora: scheduled.noticesTick). */
export const sendDigest = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<void> => {
    const data = await ctx.runQuery(internal.whatsapp.digestContext, { businessId, userId });
    if (!data) return;
    await deliverNotice(ctx, { businessId, userId, text: digestText(data), kind: "resumo" });
  },
});
