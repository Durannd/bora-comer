// Núcleo ÚNICO dos canais de mensagem do copiloto (WhatsApp, Telegram): identificação → tenant → fila →
// copiloto → confirmações → prévia → avisos. Cada provedor é só um adaptador (convex/channels/*): parse do
// webhook, envio, download e "digitando". O que muda entre eles são as tabelas (whatsapp* / telegram*),
// os limites (lib/messaging/types.LIMITS) e o passo de identidade do Telegram (código/contato/sair).
//
// Fluxo: webhook → `ingestRows` (idempotência + rate limit, atômico) → `processInbound` (agendado) →
// copiloto/biblioteca → `deliverReply` (agendado por copilot.patchMessage). Tudo aqui é interno.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type ActionCtx, type MutationCtx, type QueryCtx } from "./_generated/server";
import { telegramProvider } from "./channels/telegram";
import type { MessagingProvider } from "./channels/provider";
import { whatsappProvider } from "./channels/whatsapp";
import {
  actionsOf,
  activeThreadFor,
  approvalChoiceCard,
  approvalChoiceOf,
  channelOf,
  openThread,
  resolveApprovalChoice,
  resolvePendingAction,
  startTurn,
  threadBusy,
} from "./copilot";
import { dayTimeBr, formatWhenBr, shortWhenBr } from "./lib/schedule";
import { fixedAnswer } from "./brandTalk";
import { confirmSuggestion, dropBrandKit } from "./brand";
import { emailNoticeLink, emailNoticeText } from "./lib/emailNotice";
import { previewToken } from "./preview";
import { plainReason } from "./lib/postReason";
import { neverWentOut, raviMessages, raviOnly, raviText } from "./lib/ravi";
import { transcribeAudio } from "./diary";
import { brDayKey, digestText, isIrreversible, type DigestData } from "./lib/autonomy";
import { parseArgs } from "./lib/copilot";
import { suggestionKeyOf } from "./lib/suggestions";
import { audioMime, MAX_AUDIO_BYTES } from "./lib/diary";
import { sendEmail } from "./lib/email";
import { changedSinceShown, shownKey } from "./lib/shownKey";
import { hasGemini } from "./lib/gemini";
import {
  blockActionOf,
  blockCardMessages,
  BUSINESS_NOT_FOUND,
  businessListMessage,
  captionQuestion,
  storyButtons,
  noDash,
  STORY_ASK_TEXT,
  confirmMessages,
  doneText,
  EDIT_ASK_TEXT,
  EDIT_MORE_TEXT,
  type ConfirmOutcome,
  type CardPostState,
  staleCardText,
  defaultFilename,
  GENERIC_ERROR,
  HELP_MESSAGE,
  SIMPLE_HELP_MESSAGE,
  simpleBlockMessages,
  joinTexts,
  LIMIT_MESSAGE,
  libraryMime,
  MEDIA_ONLY_MESSAGE,
  mediaTooBigText,
  NO_AUDIO_MESSAGE,
  overrideConfirmMessages,
  leadForPreview,
  previewMessages,
  renderingText,
  replyMessages,
  routeEvent,
  STALE_BUTTON_MESSAGE,
  textMessages,
  UNKNOWN_MESSAGE,
  withConnectLink,
  UNSUPPORTED_MESSAGE,
} from "./lib/messaging/core";
import { chaveDoNegocio, comNome } from "./lib/messaging/negocio";
import { whatsappEvent } from "./lib/messaging/whatsapp";
import {
  inServiceWindow,
  isMessagingChannel,
  LIMITS,
  PROVIDERS,
  type InboundEvent,
  type OutMsg, type OutButton,
  type Provider,
  type SendResult,
} from "./lib/messaging/types";
import { can, deniedMessage, type Capability } from "./lib/permissions";
import { exigeAcesso, SEM_ACESSO, temAcesso } from "./lib/acesso";
import { consumeBudget } from "./lib/protect";
import { renderEndpoint } from "./lib/render";
import { signalStats } from "./signals";
import { needsYouSignal } from "./lib/triage";
import { hasAnyChannel, membershipsOfTelegram, ownUnlinked, telegramsOfMembership } from "./lib/telegramLinks";
import { isDemoUser, membershipOf, visibleToViewer, type Tenant } from "./lib/tenancy";
import { asksWhichPost } from "./lib/chatGuards";
import { shownInText } from "./lib/ambiguity";
import { clip, command, parseReplyId, phoneVariants, RATE_LIMIT, replyId, toWhatsappText, type InboundPayload } from "./lib/whatsapp";
import { nomeSeVarios, type Rota } from "./qualNegocio";
import { insertLibraryMedia, siteBase } from "./media";
import { duplicateText, HEIC_CHAT_MESSAGE, isHeic } from "./lib/gallery";
import {
  approvePost,
  claimBlockNotice,
  isPromiseBlocked,
  notePublishRequest,
  ensurePromiseBlock,
  needsHandoff,
  publishIsSimulated,
  publishPostNow,
  rejectPost,
  resolvePromiseBlockFor,
  approvalSlot,
  suggestedSlot,
} from "./posts";
import { storyOffer } from "./stories";
import { aprovarStory, cancelarStory, estadoDoStory, midiaDoStory } from "./storiesAvulsos";

type DbCtx = QueryCtx | MutationCtx;

export const providerValidator = v.union(v.literal("whatsapp"), v.literal("telegram"));

// QA-F1: mensagem vazia nunca sai (texto/corpo em branco é descartado antes do provedor).
const nonEmpty = (m: OutMsg) =>
  m.kind === "text" ? Boolean(m.text.trim()) : m.kind === "buttons" || m.kind === "list" ? Boolean(m.body.trim()) : true;
const guarded = new Map<Provider, MessagingProvider>();
export function providerOf(provider: Provider): MessagingProvider {
  const base = provider === "whatsapp" ? whatsappProvider : telegramProvider;
  let p = guarded.get(provider);
  if (!p) {
    p = Object.assign(Object.create(base) as MessagingProvider, {
      send: (ctx: Parameters<MessagingProvider["send"]>[0], to: string, messages: OutMsg[], businessId?: Id<"businesses">) => {
        const keep = messages.filter(nonEmpty);
        return keep.length ? base.send(ctx, to, keep, businessId) : Promise.resolve({ sent: 0, skipped: messages.length, reason: "mensagem vazia" } as SendResult);
      },
    });
    guarded.set(provider, p);
  }
  return p;
}

// ---------- Armazenamento por provedor (tabelas whatsapp* / telegram*) ----------

/** O assunto da conversa de quem cuida de mais de um negócio (convex/qualNegocio). */
type Assunto = Pick<Doc<"telegramSessions">, "assuntoAt" | "trocaCitadaAt" | "pergunta" | "oferecidos" | "avisos" | "ultimoLote">;
export type Session = Assunto & {
  _id: string;
  lastInboundAt: number;
  userId?: Id<"users">;
  businessId?: Id<"businesses">;
  threadId?: Id<"chatThreads">;
  pendingInboundId?: string;
  unknownNoticeAt?: number;
  limitNoticeAt?: number;
};
type SessionPatch = Partial<Omit<Session, "_id">>;

export type InboundRow = {
  _id: string;
  address: string;
  key: string;
  type: string;
  payload?: string;
  status: Doc<"whatsappInbound">["status"];
  at: number;
  negocioId?: Id<"businesses">;
  lote?: string;
};

export async function sessionOf(ctx: DbCtx, provider: Provider, address: string): Promise<Session | null> {
  if (provider === "whatsapp")
    return ctx.db
      .query("whatsappSessions")
      .withIndex("by_phone", (q) => q.eq("phone", address))
      .unique();
  return ctx.db
    .query("telegramSessions")
    .withIndex("by_user", (q) => q.eq("tgUserId", address))
    .unique();
}

export async function patchSession(ctx: MutationCtx, provider: Provider, id: string, patch: SessionPatch): Promise<void> {
  const { pendingInboundId, ...rest } = patch;
  const has = "pendingInboundId" in patch;
  if (provider === "whatsapp")
    await ctx.db.patch(id as Id<"whatsappSessions">, {
      ...rest,
      ...(has ? { pendingInboundId: pendingInboundId as Id<"whatsappInbound"> | undefined } : {}),
    });
  else
    await ctx.db.patch(id as Id<"telegramSessions">, {
      ...rest,
      ...(has ? { pendingInboundId: pendingInboundId as Id<"telegramInbound"> | undefined } : {}),
    });
}

async function insertSession(
  ctx: MutationCtx,
  provider: Provider,
  address: string,
  fields: { lastInboundAt: number; unknownNoticeAt?: number },
) {
  if (provider === "whatsapp") return (await ctx.db.insert("whatsappSessions", { phone: address, ...fields })) as string;
  return (await ctx.db.insert("telegramSessions", { tgUserId: address, ...fields })) as string;
}

const linhaWhatsapp = (r: Doc<"whatsappInbound">): InboundRow => ({
  _id: r._id,
  address: r.phone,
  key: r.wamid,
  type: r.type,
  payload: r.payload,
  status: r.status,
  at: r.at,
  negocioId: r.negocioId,
  lote: r.lote,
});
const linhaTelegram = (r: Doc<"telegramInbound">): InboundRow => ({
  _id: r._id,
  address: r.tgUserId,
  key: r.updateId,
  type: r.kind,
  payload: r.payload,
  status: r.status,
  at: r.at,
  negocioId: r.negocioId,
  lote: r.lote,
});

export async function getInbound(ctx: DbCtx, provider: Provider, inboundId: string): Promise<InboundRow | null> {
  if (provider === "whatsapp") {
    const id = ctx.db.normalizeId("whatsappInbound", inboundId);
    const row = id ? await ctx.db.get(id) : null;
    return row ? linhaWhatsapp(row) : null;
  }
  const id = ctx.db.normalizeId("telegramInbound", inboundId);
  const row = id ? await ctx.db.get(id) : null;
  return row ? linhaTelegram(row) : null;
}

export async function patchInbound(
  ctx: MutationCtx,
  provider: Provider,
  id: string,
  patch: Partial<Pick<InboundRow, "status" | "payload" | "negocioId" | "lote" | "type">>,
) {
  const { type, ...rest } = patch;
  if (provider === "whatsapp") await ctx.db.patch(id as Id<"whatsappInbound">, { ...rest, ...(type ? { type } : {}) });
  else await ctx.db.patch(id as Id<"telegramInbound">, { ...rest, ...(type ? { kind: type } : {}) });
}

/** Mensagens deste endereço desde `since` (mais antigas primeiro). */
export async function rowsSince(ctx: DbCtx, provider: Provider, address: string, since: number): Promise<InboundRow[]> {
  if (provider === "whatsapp")
    return (
      await ctx.db
        .query("whatsappInbound")
        .withIndex("by_phone", (q) => q.eq("phone", address).gte("at", since))
        .collect()
    ).map(linhaWhatsapp);
  return (
    await ctx.db
      .query("telegramInbound")
      .withIndex("by_user", (q) => q.eq("tgUserId", address).gte("at", since))
      .collect()
  ).map(linhaTelegram);
}

/** Mensagens deste endereço que esperam a vez (mais antigas primeiro). */
async function queuedInbound(ctx: DbCtx, provider: Provider, address: string): Promise<InboundRow[]> {
  return (await rowsSince(ctx, provider, address, Date.now() - 3600000)).filter((m) => m.status === "na_fila");
}

/** Linha gravada → evento normalizado (o WhatsApp guarda o tipo cru da Meta; o Telegram, o já normalizado). */
export function eventOf(provider: Provider, row: InboundRow): InboundEvent {
  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(row.payload ?? "{}") as Record<string, unknown>;
  } catch {
    payload = {};
  }
  if (provider === "whatsapp")
    return whatsappEvent({ wamid: row.key, phone: row.address, type: row.type, at: row.at }, payload as InboundPayload);
  return {
    provider,
    externalUserId: row.address,
    chatId: row.address,
    messageId: row.key,
    timestamp: row.at,
    kind: row.type as InboundEvent["kind"],
    payload: payload as InboundEvent["payload"],
  };
}

// ---------- Identidade ----------

/** Negócios (e usuário em cada um) ligados a este endereço, já com as regras de acesso da web. */
export async function candidatesFor(ctx: DbCtx, provider: Provider, address: string): Promise<Tenant[]> {
  const out: Tenant[] = [];
  const seen = new Set<string>();
  const rows: Doc<"memberships">[] = [];
  if (provider === "whatsapp") {
    for (const variant of phoneVariants(address))
      rows.push(
        ...(await ctx.db
          .query("memberships")
          .withIndex("by_phone", (q) => q.eq("phone", variant))
          .take(20)),
      );
  } else if (address) {
    // O campo da membership e, na demo, os vínculos de telegramLinks (vários Telegrams na mesma conta).
    rows.push(...(await membershipsOfTelegram(ctx, address)));
  }
  for (const m of rows) {
    const key = `${m.businessId}:${m.userId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // membershipOf: negócio existe, membership vale e a regra demo ↔ conta de demo.
    const tenant = await membershipOf(ctx, m.userId, m.businessId);
    if (tenant) out.push(tenant);
  }
  return out.sort((a, b) => a.business.name.localeCompare(b.business.name, "pt-BR"));
}

/** Tenant atual do endereço: o único negócio, ou o escolhido na sessão. */
function currentTenant(candidates: Tenant[], session: Session | null): Tenant | null {
  if (candidates.length === 1) return candidates[0];
  return candidates.find((c) => c.businessId === session?.businessId && c.userId === session?.userId) ?? null;
}

/** Tenant verificado para (endereço, negócio, usuário), com plano ativo: tudo revalidado no banco a cada clique/mensagem. */
async function requireChannelTenant(
  ctx: DbCtx,
  provider: Provider,
  address: string,
  match: { businessId: Id<"businesses">; userId?: Id<"users"> },
  cap?: Capability,
): Promise<Tenant> {
  const tenant = (await candidatesFor(ctx, provider, address)).find(
    (c) => c.businessId === match.businessId && (!match.userId || c.userId === match.userId),
  );
  if (!tenant) throw new ConvexError("Item não encontrado.");
  exigeAcesso(tenant.business);
  if (cap && !can(tenant.role, cap)) throw new ConvexError(deniedMessage(tenant.role, cap));
  return tenant;
}

/**
 * Endereço para responder a um membro. WhatsApp: o wa_id da sessão desta conversa (exatamente como o
 * WhatsApp mandou) ou o telefone da membership. Telegram: só a conta vinculada AGORA na membership
 * (depois de /sair ou de um novo vínculo, a conta antiga não recebe mais nada).
 * Demo (vários Telegrams na mesma conta): a conversa diz de quem é (chatThreads.tgUserId), e só vai para
 * essa conta se ela ainda estiver vinculada; conversa sem dono no Telegram não vai para ninguém. Sem
 * conversa: o vínculo mais novo (quem precisa de todos usa `addressesFor`).
 */
export async function addressFor(
  ctx: DbCtx,
  provider: Provider,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  threadId?: Id<"chatThreads">,
): Promise<string | null> {
  if (provider === "whatsapp" && threadId) {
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
  if (provider === "telegram") {
    const business = membership ? await ctx.db.get(membership.businessId) : null;
    const linked = await unblockedTelegrams(ctx, await telegramsOfMembership(ctx, membership, business));
    if (!business?.isDemo || !threadId) return linked[0] ?? null;
    const thread = await ctx.db.get(threadId);
    return thread?.tgUserId && linked.includes(thread.tgUserId) ? thread.tgUserId : null;
  }
  if (!membership?.phone) return null;
  for (const variant of phoneVariants(membership.phone)) {
    const session = await sessionOf(ctx, "whatsapp", variant);
    if (session) return (session as Doc<"whatsappSessions">).phone;
  }
  return membership.phone;
}

/** Todos os endereços do membro no canal (Telegram na demo: um por pessoa vinculada; senão, um só). */
export async function addressesFor(ctx: DbCtx, provider: Provider, businessId: Id<"businesses">, userId: Id<"users">): Promise<string[]> {
  if (provider === "telegram") return telegramsOfMembershipOf(ctx, businessId, userId);
  const to = await addressFor(ctx, provider, businessId, userId);
  return to ? [to] : [];
}

async function telegramsOfMembershipOf(ctx: DbCtx, businessId: Id<"businesses">, userId: Id<"users">): Promise<string[]> {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  return unblockedTelegrams(ctx, await telegramsOfMembership(ctx, membership));
}

/** Contas do Telegram que NÃO bloquearam o bot (403/my_chat_member): só essas recebem envio do nosso lado. */
async function unblockedTelegrams(ctx: DbCtx, tgUserIds: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const tg of tgUserIds) {
    const session = await ctx.db
      .query("telegramSessions")
      .withIndex("by_user", (q) => q.eq("tgUserId", tg))
      .unique();
    if (!session?.blockedAt) out.push(tg);
  }
  return out;
}

/** Demo + Telegram: a conversa é por conta do Telegram (chatThreads.tgUserId). Fora disso: a conversa única. */
export const threadScope = (tenant: Pick<Tenant, "business">, provider: Provider, address: string): string | undefined =>
  tenant.business.isDemo && provider === "telegram" ? address : undefined;

/**
 * Canal de um membro para avisos, resumo e prévias: o escolhido (ownerPrefs.noticeChannel), senão o
 * último usado (mensagem recebida mais recente), senão o único que ele tem. Prefere os configurados.
 */
export async function preferredChannel(
  ctx: DbCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
): Promise<{ provider: Provider; to: string; lastInboundAt: number | null } | null> {
  const options: Array<{ provider: Provider; to: string; lastInboundAt: number | null }> = [];
  for (const provider of PROVIDERS)
    for (const to of await addressesFor(ctx, provider, businessId, userId))
      options.push({ provider, to, lastInboundAt: (await sessionOf(ctx, provider, to))?.lastInboundAt ?? null });
  if (!options.length) return null;
  const live = options.filter((o) => providerOf(o.provider).configured());
  const pool = live.length ? live : options;
  const prefs = await ctx.db
    .query("ownerPrefs")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  const chosen = pool.find((o) => o.provider === prefs?.noticeChannel);
  if (chosen) return chosen;
  return [...pool].sort((a, b) => (b.lastInboundAt ?? 0) - (a.lastInboundAt ?? 0))[0];
}

// ---------- Entrada (webhook) ----------

export type IngestRow = { key: string; address: string; type: string; payload: string };

/**
 * Chamado pelo webhook com as mensagens já validadas (assinatura/segredo). Na MESMA transação: ignora id
 * repetido, aplica o rate limit por endereço, atualiza a sessão (janela) e agenda o processamento.
 */
export async function ingestRows(
  ctx: MutationCtx,
  provider: Provider,
  rows: IngestRow[],
): Promise<{ accepted: number; duplicates: number; limited: number }> {
  let accepted = 0;
  let duplicates = 0;
  let limited = 0;
  const now = Date.now();
  for (const m of rows) {
    const dup =
      provider === "whatsapp"
        ? await ctx.db
            .query("whatsappInbound")
            .withIndex("by_wamid", (q) => q.eq("wamid", m.key))
            .first()
        : await ctx.db
            .query("telegramInbound")
            .withIndex("by_update", (q) => q.eq("updateId", m.key))
            .first();
    if (dup) {
      duplicates++;
      continue;
    }
    const recent =
      provider === "whatsapp"
        ? await ctx.db
            .query("whatsappInbound")
            .withIndex("by_phone", (q) => q.eq("phone", m.address).gte("at", now - RATE_LIMIT.windowMs))
            .take(RATE_LIMIT.max + 1)
        : await ctx.db
            .query("telegramInbound")
            .withIndex("by_user", (q) => q.eq("tgUserId", m.address).gte("at", now - RATE_LIMIT.windowMs))
            .take(RATE_LIMIT.max + 1);
    const overLimit = recent.length >= RATE_LIMIT.max;
    const row = { payload: overLimit ? undefined : m.payload, status: overLimit ? ("limitada" as const) : ("recebida" as const), at: now };
    const inboundId: string =
      provider === "whatsapp"
        ? await ctx.db.insert("whatsappInbound", { wamid: m.key, phone: m.address, type: m.type, ...row })
        : await ctx.db.insert("telegramInbound", { updateId: m.key, tgUserId: m.address, kind: m.type, ...row });
    let session = await sessionOf(ctx, provider, m.address);
    if (!session) {
      await insertSession(ctx, provider, m.address, { lastInboundAt: now });
      session = (await sessionOf(ctx, provider, m.address))!;
    } else {
      await patchSession(ctx, provider, session._id, { lastInboundAt: now });
    }
    if (overLimit) {
      limited++;
      // Um aviso por janela do rate limit (não responde a cada mensagem do flood).
      if (!session.limitNoticeAt || now - session.limitNoticeAt > RATE_LIMIT.windowMs) {
        await patchSession(ctx, provider, session._id, { limitNoticeAt: now });
        await ctx.scheduler.runAfter(0, internal.messaging.sendNotice, { provider, to: m.address, text: LIMIT_MESSAGE });
      }
      continue;
    }
    accepted++;
    await ctx.scheduler.runAfter(0, internal.messaging.processInbound, { provider, inboundId });
  }
  return { accepted, duplicates, limited };
}

/** `simple`: negócio real (mensagens curtas); `ravi`: os textos prontos não citam os agentes. */
export type Slim = { businessId: Id<"businesses">; userId: Id<"users">; role: Tenant["role"]; name: string; simple: boolean; ravi: boolean; semAcesso: boolean };
export const slimOf = (t: Tenant): Slim => ({ businessId: t.businessId, userId: t.userId, role: t.role, name: t.business.name, simple: !t.business.isDemo, ravi: raviOnly(t.business), semAcesso: !temAcesso(t.business) });
type InboundContext = { inboundId: string; at: number; event: InboundEvent; candidates: Slim[]; current: Slim | null; porLigar: boolean };

export const inboundContext = internalQuery({
  args: { provider: providerValidator, inboundId: v.string() },
  handler: async (ctx, { provider, inboundId }): Promise<InboundContext | null> => {
    const inbound = await getInbound(ctx, provider, inboundId);
    if (!inbound || inbound.status !== "recebida") return null;
    const candidates = await candidatesFor(ctx, provider, inbound.address);
    const session = await sessionOf(ctx, provider, inbound.address);
    const current = currentTenant(candidates, session);
    return {
      inboundId: inbound._id,
      at: inbound.at,
      event: eventOf(provider, inbound),
      candidates: candidates.map(slimOf),
      current: current ? slimOf(current) : null,
      porLigar: provider === "telegram" && candidates.length > 0 && (await ownUnlinked(ctx, inbound.address)).length > 0,
    };
  },
});

/** Fim do processamento: a mensagem não guarda conteúdo depois de tratada (só o id para idempotência). */
export const finishInbound = internalMutation({
  args: { provider: providerValidator, inboundId: v.string(), status: v.union(v.literal("processada"), v.literal("erro")) },
  handler: async (ctx, { provider, inboundId, status }): Promise<void> => {
    const row = await getInbound(ctx, provider, inboundId);
    if (row) await patchInbound(ctx, provider, row._id, { status, payload: undefined });
  },
});

/** Endereço desconhecido: um aviso por dia (sem vazar nada, sem gastar orçamento de negócio nenhum). */
export const claimUnknownNotice = internalMutation({
  args: { provider: providerValidator, address: v.string() },
  handler: async (ctx, { provider, address }): Promise<boolean> => {
    const session = await sessionOf(ctx, provider, address);
    const now = Date.now();
    if (session?.unknownNoticeAt && now - session.unknownNoticeAt < 24 * 3600000) return false;
    if (session) await patchSession(ctx, provider, session._id, { unknownNoticeAt: now });
    else await insertSession(ctx, provider, address, { lastInboundAt: now, unknownNoticeAt: now });
    return true;
  },
});

/** Endereço em mais de um negócio: guarda a mensagem para depois da escolha (ou limpa, em "trocar negócio"). */
export const askBusiness = internalMutation({
  args: { provider: providerValidator, address: v.string(), inboundId: v.optional(v.string()) },
  handler: async (ctx, { provider, address, inboundId }): Promise<void> => {
    const session = await sessionOf(ctx, provider, address);
    if (!session) return;
    await patchSession(ctx, provider, session._id, {
      businessId: undefined,
      userId: undefined,
      threadId: undefined,
      pendingInboundId: inboundId,
    });
  },
});

/** Escolha na lista: revalida que o negócio é deste endereço e reprocessa a mensagem que estava esperando. */
export const chooseBusiness = internalMutation({
  args: { provider: providerValidator, address: v.string(), businessId: v.string() },
  handler: async (ctx, { provider, address, businessId }): Promise<{ name: string; chave?: string; lote?: string } | null> => {
    const id = ctx.db.normalizeId("businesses", businessId);
    const tenant = id ? (await candidatesFor(ctx, provider, address)).find((c) => c.businessId === id) : undefined;
    const session = await sessionOf(ctx, provider, address);
    if (!tenant || !session) return null;
    const pending = session.pendingInboundId ? await getInbound(ctx, provider, session.pendingInboundId) : null;
    await patchSession(ctx, provider, session._id, {
      businessId: tenant.businessId,
      userId: tenant.userId,
      threadId: undefined,
      pendingInboundId: undefined,
      assuntoAt: Date.now(),
      trocaCitadaAt: undefined,
    });
    if (pending && pending.address === address && pending.status === "recebida" && Date.now() - pending.at < 3600000) {
      await ctx.scheduler.runAfter(0, internal.messaging.processInbound, { provider, inboundId: pending._id });
    }
    // Escolheu pela lista com a pergunta "de qual negócio?" aberta: vale como resposta dela.
    return { name: tenant.business.name, ...(session.pergunta && session.pergunta.motivo !== "ligar" ? { lote: session.pergunta.lote, chave: chaveDoNegocio(tenant.businessId) } : {}) };
  },
});

const queuedText = (m: InboundRow): string => {
  try {
    return String((JSON.parse(m.payload ?? "{}") as { text?: unknown }).text ?? "").trim();
  } catch {
    return "";
  }
};

/** Identidade do turno no canal: o telefone (WhatsApp) ou a conta (Telegram) que fez o pedido. */
const originOf = (provider: Provider, address: string) => (provider === "whatsapp" ? { phone: address } : { telegramUserId: address });

/** Abre a vez: junta o que estava na fila com o texto novo, limpa a fila e agenda a resposta. */
async function runTurn(ctx: MutationCtx, provider: Provider, address: string, tenant: Tenant, text: string, queued: InboundRow[]) {
  const session = await sessionOf(ctx, provider, address);
  // Fila de um negócio com a conversa já em outro: responde no dela, sem mudar o assunto.
  const outroAssunto = Boolean(session?.businessId && session.businessId !== tenant.businessId && queued.length && !text);
  for (const q of queued) await patchInbound(ctx, provider, q._id, { status: "processada", payload: undefined });
  // Sem threadId: startTurn usa a conversa ativa (a mesma da web) ou abre outra herdando o resumo.
  const result = await startTurn(ctx, {
    businessId: tenant.businessId,
    userId: tenant.userId,
    text: joinTexts([...queued.map(queuedText), text]),
    channel: provider,
    ...originOf(provider, address),
    threadTgUserId: threadScope(tenant, provider, address),
  });
  if (session && !outroAssunto)
    await patchSession(ctx, provider, session._id, { threadId: result.threadId, businessId: tenant.businessId, userId: tenant.userId });
  return result;
}

/**
 * Texto (ou áudio transcrito, ou legenda) → pergunta na conversa do usuário. Se o copiloto ainda está
 * respondendo a anterior, a mensagem entra na fila (nada se perde): ela é respondida, junto com as outras
 * que chegarem, quando a resposta atual sair.
 */
export async function startChannelTurnHandler(
  ctx: MutationCtx,
  args: { provider: Provider; address: string; businessId: Id<"businesses">; userId: Id<"users">; text: string; inboundId?: string },
): Promise<{ queued: true } | { queued: false; threadId: Id<"chatThreads">; messageId: Id<"chatMessages"> }> {
  const { provider, address, businessId, userId, text, inboundId } = args;
  const tenant = await requireChannelTenant(ctx, provider, address, { businessId, userId }, "copiloto_usar");
  const thread = await activeThreadFor(ctx, tenant.businessId, tenant.userId, Date.now(), threadScope(tenant, provider, address));
  if (inboundId && text.trim() && thread && (await threadBusy(ctx, thread._id))) {
    const row = await getInbound(ctx, provider, inboundId);
    if (row) {
      await patchInbound(ctx, provider, row._id, { status: "na_fila", payload: JSON.stringify({ text: text.trim() }) });
      return { queued: true };
    }
  }
  // O que ficou na fila (ex.: a resposta anterior caiu sem terminar) vai junto, antes do texto novo.
  return { queued: false, ...(await runTurn(ctx, provider, address, tenant, text, daqui(await queuedInbound(ctx, provider, address), tenant.businessId))) };
}

/** O que está na fila para este negócio (sem dono marcado: quem tem um negócio só). */
const daqui = (rows: InboundRow[], businessId: Id<"businesses">) => rows.filter((r) => !r.negocioId || r.negocioId === businessId);

export const startChannelTurn = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    inboundId: v.optional(v.string()),
  },
  handler: (ctx, args) => startChannelTurnHandler(ctx, args),
});

/** Resposta entregue: a próxima da fila (todas as que chegaram, juntas) vira a pergunta seguinte. */
export const startQueuedTurn = internalMutation({
  args: { provider: providerValidator, address: v.string() },
  handler: async (ctx, { provider, address }): Promise<boolean> => queuedTurn(ctx, provider, address),
});

/** Conversa única: uma resposta terminou — as mensagens dos canais que esperavam por ela ganham a vez. */
export const drainQueueFor = internalMutation({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }): Promise<boolean> => {
    for (const provider of PROVIDERS)
      for (const address of await addressesFor(ctx, provider, businessId, userId))
        if (await queuedTurn(ctx, provider, address)) return true; // uma vez por resposta: a próxima drena o resto
    return false;
  },
});

async function queuedTurn(ctx: MutationCtx, provider: Provider, address: string): Promise<boolean> {
  const queued = await queuedInbound(ctx, provider, address);
  if (!queued.length) return false;
  const session = await sessionOf(ctx, provider, address);
  const candidates = await candidatesFor(ctx, provider, address);
  // Cada mensagem é respondida no negócio dela, mesmo que a conversa já esteja em outro.
  for (const dono of new Set(queued.map((q) => q.negocioId))) {
    const rows = queued.filter((q) => q.negocioId === dono);
    const tenant = dono
      ? (candidates.find((c) => c.businessId === dono && c.userId === session?.userId) ?? candidates.find((c) => c.businessId === dono) ?? null)
      : currentTenant(candidates, session);
    if (!tenant || !temAcesso(tenant.business) || !can(tenant.role, "copiloto_usar")) {
      for (const q of rows) await patchInbound(ctx, provider, q._id, { status: "erro", payload: undefined });
      continue;
    }
    const thread = await activeThreadFor(ctx, tenant.businessId, tenant.userId, Date.now(), threadScope(tenant, provider, address));
    if (thread && (await threadBusy(ctx, thread._id))) continue; // a vez chega no fim desta resposta
    await runTurn(ctx, provider, address, tenant, "", rows);
    return true;
  }
  return false;
}

/**
 * Botões ✅/✖️: mesma lógica do `copilot.confirmAction`, com a identidade vinda do canal. Só vale do mesmo
 * usuário (e do mesmo telefone/conta) que fez o pedido; na demo (usuário compartilhado), só da MESMA conta
 * do Telegram que recebeu o cartão (lib/telegramLinks.confirmDenied). Irreversível pede o 2º toque (`final`).
 */
export async function confirmFromChannelHandler(
  ctx: MutationCtx,
  args: { provider: Provider; address: string; messageId: string; accept: boolean; final?: boolean },
): Promise<ConfirmOutcome> {
  const { provider, address, messageId, accept, final } = args;
  const id = ctx.db.normalizeId("chatMessages", messageId);
  const msg = id ? await ctx.db.get(id) : null;
  const thread = msg ? await ctx.db.get(msg.threadId) : null;
  if (!msg || !thread?.userId) throw new ConvexError("Essa conversa não foi encontrada.");
  // A conversa precisa ser do usuário ligado a ESTE endereço, com a membership ainda valendo.
  const tenant = await requireChannelTenant(
    ctx,
    provider,
    address,
    { businessId: thread.businessId, userId: thread.userId },
    "copiloto_usar",
  ).catch((error) => {
    if (error instanceof ConvexError && error.data === SEM_ACESSO) throw error;
    throw new ConvexError("Essa conversa não foi encontrada.");
  });
  const out = await resolvePendingAction(ctx, { msg, thread, tenant, accept, final, channel: provider, ...originOf(provider, address) });
  if (out.already) return { ...out, ...(await staleCardOf(ctx, msg)) };
  // QA-T4: legenda/estilo trocados com o post ainda esperando OK: o próximo passo (Aprovar) vem junto.
  const items = actionsOf(msg);
  if (accept && out.ok && !out.already && !out.needsFinal && items.length === 1 && /^(?:editar_legenda|mudar_estilo|trocar_musica)$/.test(items[0].tool)) {
    const pid = ctx.db.normalizeId("posts", String((parseArgs(items[0].args) as { post_id?: unknown }).post_id ?? ""));
    const post = pid ? await ctx.db.get(pid) : null;
    if (post?.status === "aprovacao" && can(tenant.role, "conteudo_publicar")) return { ...out, nextPost: { postId: post._id, title: post.title, seen: shownKey(post) } };
  }
  return out;
}

export const confirmFromChannel = internalMutation({
  args: { provider: providerValidator, address: v.string(), messageId: v.string(), accept: v.boolean(), final: v.optional(v.boolean()) },
  handler: (ctx, args) => confirmFromChannelHandler(ctx, args),
});

/** P1: toque numa das 3 opções do cartão de aprovação (mesma revalidação do ✅/✖️). */
export const approvalChoiceFromChannel = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    messageId: v.string(),
    choice: v.union(v.literal("agora"), v.literal("sugerido"), v.literal("agendar")),
  },
  handler: async (
    ctx,
    { provider, address, messageId, choice },
  ): Promise<{ ok: boolean; message: string; already?: boolean; ask?: boolean; cards?: OutMsg[]; cancelled?: boolean; post?: CardPostState }> => {
    const id = ctx.db.normalizeId("chatMessages", messageId);
    const msg = id ? await ctx.db.get(id) : null;
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    if (!msg || !thread?.userId) throw new ConvexError("Essa conversa não foi encontrada.");
    const tenant = await requireChannelTenant(
      ctx,
      provider,
      address,
      { businessId: thread.businessId, userId: thread.userId },
      "copiloto_usar",
    ).catch(() => {
      throw new ConvexError("Essa conversa não foi encontrada.");
    });
    // QA-F1: post bloqueado pela trava não vira "aprovado e publicando": cartão com as 3 saídas, uma vez.
    const card = approvalChoiceOf(msg);
    const postId = card ? ctx.db.normalizeId("posts", card.postId) : null;
    const post = postId ? await ctx.db.get(postId) : null;
    if (post && post.businessId === thread.businessId) {
      const blocked = await blockedTapMessages(ctx, post, tenant, provider, address);
      if (blocked) return { ok: false, message: "", already: !blocked.length, cards: blocked };
    }
    const out = await resolveApprovalChoice(ctx, { msg, thread, tenant, choice, channel: provider, ...originOf(provider, address) });
    // QA-T4: cartão já resolvido (ou cancelado por "cancela"): o clique responde com o estado do post.
    if (out.already) return { ...out, ...(await staleCardOf(ctx, msg)) };
    return out;
  },
});

/** QA-T4: o post do cartão (estado + quando sai) e se o cartão foi cancelado, para responder o clique velho. */
async function staleCardOf(ctx: QueryCtx | MutationCtx, msg: Doc<"chatMessages">): Promise<{ cancelled: boolean; post: CardPostState }> {
  const items = actionsOf(msg);
  const cancelled = items.length > 0 && items.every((i) => i.outcome?.status === "recusada");
  const raw = items.map((i) => (parseArgs(i.args) as { post_id?: unknown }).post_id).find((x) => typeof x === "string");
  const id = typeof raw === "string" ? ctx.db.normalizeId("posts", raw) : null;
  const post = id ? await ctx.db.get(id) : null;
  if (!post || post.businessId !== (await ctx.db.get(msg.threadId))?.businessId) return { cancelled, post: null };
  return {
    cancelled,
    post: { title: post.title, status: post.status, ...(post.status === "agendado" ? { when: formatWhenBr(post.scheduledFor) } : {}) },
  };
}

const ALREADY_PUBLISHING = "Esse post já está saindo agora. Acompanhe em Posts.";

/**
 * Negócio real · o dono tocou em [Pode]. Com Instagram: sai no melhor horário e o aviso volta nesta conversa.
 * Sem Instagram: nada é publicado; a foto e o texto vão para ele guardar. Toque repetido ou em post antigo
 * responde com o estado, sem publicar de novo.
 */
const ASK_DELAY_MS = 60000;

async function approveSimple(ctx: MutationCtx, post: Doc<"posts">, tenant: Tenant, provider: Provider, address: string, story = false): Promise<string> {
  if (post.status !== "aprovacao") return simpleStatusText(post);
  const now = Date.now();
  const scope = threadScope(tenant, provider, address);
  const threadId =
    (await activeThreadFor(ctx, post.businessId, tenant.userId, now, scope))?._id ??
    (await openThread(ctx, { businessId: post.businessId, userId: tenant.userId, title: "Posts", channel: provider, now, tgUserId: scope }));
  await approvePost(ctx, post, { owner: { threadId, channel: provider }, story });
  const fresh = (await ctx.db.get(post._id))!;
  const handoff = fresh.status === "aprovado";
  const text = handoff ? "Combinado! Já te mando tudo para você postar." : `Pronto! Vai sair ${formatWhenBr(fresh.scheduledFor)}${fresh.story ? ", e depois nos stories" : ""}. Eu aviso aqui quando sair.`;
  if (handoff)
    await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, {
      businessId: post.businessId,
      userId: tenant.userId,
      postId: post._id,
      provider,
      to: address,
    });
  await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: `*“${post.title}”*: ${text}`, status: "ok", createdAt: now, channel: provider });
  await ctx.db.patch(threadId, { updatedAt: now, editFlow: undefined });
  // Depois do Pode, com a conversa livre, talvez uma pergunta para conhecer melhor a marca.
  if (provider === "telegram") await ctx.scheduler.runAfter(ASK_DELAY_MS, internal.brandTalk.maybeAsk, { businessId: post.businessId, userId: tenant.userId });
  return text;
}

const CHANGED_LEAD = "Esse post mudou depois que eu te mostrei. Olha como ficou agora.";

/**
 * O post mudou depois da prévia deste botão: nada é aprovado, a prévia de agora vai com botões novos. A marca na
 * conversa (":ok", como a do pedido de OK) deixa o "pode" escrito valer para esta prévia.
 */
async function showAgain(ctx: MutationCtx, post: Doc<"posts">, tenant: Tenant, provider: Provider, address: string): Promise<[]> {
  const now = Date.now();
  const scope = threadScope(tenant, provider, address);
  const threadId =
    (await activeThreadFor(ctx, post.businessId, tenant.userId, now, scope))?._id ??
    (await openThread(ctx, { businessId: post.businessId, userId: tenant.userId, title: "Posts", channel: provider, now, tgUserId: scope }));
  await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: `*“${post.title}”*: ${CHANGED_LEAD}`, status: "ok", createdAt: now, channel: provider, noticeKey: `${post._id}:ok` });
  await ctx.db.patch(threadId, { updatedAt: now });
  await ctx.scheduler.runAfter(0, internal.messaging.sendPostPreview, { businessId: post.businessId, userId: tenant.userId, postId: post._id, provider, to: address, lead: CHANGED_LEAD });
  return [];
}

/** Botão de um post que já andou: onde ele está agora, em uma frase. */
function simpleStatusText(post: Doc<"posts">): string {
  switch (post.status) {
    case "agendado":
      return post.scheduledFor > Date.now() ? `Esse post já está marcado para ${formatWhenBr(post.scheduledFor)}.` : "Esse post já está saindo.";
    case "publicando":
      return "Esse post já está saindo.";
    case "publicado":
      return neverWentOut(post)
        ? "Esse post ainda não está no seu Instagram, porque ele não está conectado. Conecte em Ajustes, no site, que eu posto os próximos."
        : "Esse post já saiu.";
    case "aprovado":
      return "Esse post já está pronto. É só guardar a foto e copiar o texto que eu te mandei.";
    case "rejeitado":
      return "Esse post foi descartado. Quer outro? É só me dizer o assunto.";
    default:
      return "Esse post ainda não está pronto.";
  }
}

/** [Quero mudar]: pergunta o que muda e guarda qual post é (a próxima mensagem edita ESTE post). null = demo. */
export const askPostEdit = internalMutation({
  args: { provider: providerValidator, address: v.string(), postId: v.string() },
  handler: async (ctx, { provider, address, postId }): Promise<string | null> => {
    const id = ctx.db.normalizeId("posts", postId);
    const post = id ? await ctx.db.get(id) : null;
    const business = post ? await ctx.db.get(post.businessId) : null;
    if (!post || !business || business.isDemo) return null;
    const session = await sessionOf(ctx, provider, address);
    const tenant = await requireChannelTenant(
      ctx,
      provider,
      address,
      { businessId: post.businessId, userId: session?.businessId === post.businessId ? session.userId : undefined },
      "conteudo_criar",
    );
    if (!visibleToViewer(post.createdByUserId, tenant.userId)) throw new ConvexError("Post não encontrado.");
    // Pronto para ele postar, mas mudou de ideia: volta a esperar o OK (nunca foi ao ar).
    if (post.status === "aprovado") await ctx.db.patch(post._id, { status: "aprovacao", ownerChoice: undefined });
    else if (post.status !== "aprovacao" && post.status !== "agendado") return simpleStatusText(post);
    const now = Date.now();
    const scope = threadScope(tenant, provider, address);
    const threadId =
      (await activeThreadFor(ctx, post.businessId, tenant.userId, now, scope))?._id ??
      (await openThread(ctx, { businessId: post.businessId, userId: tenant.userId, title: "Mudar o post", channel: provider, now, tgUserId: scope }));
    await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: `*“${post.title}”*: ${EDIT_ASK_TEXT}`, status: "ok", createdAt: now, channel: provider });
    await ctx.db.patch(threadId, { updatedAt: now, editFlow: { postId: post._id, expiresAt: now + EDIT_FLOW_MS }, storyFlow: undefined, scheduleFlow: undefined });
    return EDIT_ASK_TEXT;
  },
});

/** Botões da prévia de um story avulso, no negócio real e na demo. */
export const storyDecision = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    storyId: v.string(),
    decision: v.union(v.literal("aprovar_story"), v.literal("mudar_story"), v.literal("cancelar_story")),
    versao: v.number(),
  },
  handler: async (ctx, { provider, address, storyId, decision, versao }): Promise<string> => {
    const id = ctx.db.normalizeId("stories", storyId);
    const story = id ? await ctx.db.get(id) : null;
    if (!story) throw new ConvexError("Não achei esse story.");
    const session = await sessionOf(ctx, provider, address);
    const tenant = await requireChannelTenant(
      ctx,
      provider,
      address,
      { businessId: story.businessId, userId: session?.businessId === story.businessId ? session.userId : undefined },
      decision === "mudar_story" ? "conteudo_criar" : "conteudo_publicar",
    );
    if (!visibleToViewer(story.createdByUserId, tenant.userId)) throw new ConvexError("Não achei esse story.");
    // Demo: vários Telegrams na mesma conta. O botão só vale para quem recebeu a prévia.
    const origem = story.threadId ? await ctx.db.get(story.threadId) : null;
    const scope = threadScope(tenant, provider, address);
    if (scope && origem?.tgUserId && origem.tgUserId !== scope) throw new ConvexError("Não achei esse story.");
    const now = Date.now();
    const threadId =
      (await activeThreadFor(ctx, story.businessId, tenant.userId, now, scope))?._id ??
      (await openThread(ctx, { businessId: story.businessId, userId: tenant.userId, title: "Story", channel: provider, now, tgUserId: scope }));
    const mudar = decision === "mudar_story" && (story.etapa === "aprovacao" || story.story?.status === "esperando");
    const text = mudar
      ? STORY_ASK_TEXT
      : decision === "aprovar_story"
        ? await aprovarStory(ctx, tenant, story, { versao })
        : decision === "cancelar_story"
          ? await cancelarStory(ctx, story)
          : estadoDoStory(story);
    await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: text, status: "ok", createdAt: now, channel: provider });
    await ctx.db.patch(threadId, { updatedAt: now, scheduleFlow: undefined, editFlow: undefined, storyFlow: mudar ? { storyId: story._id, expiresAt: now + EDIT_FLOW_MS } : undefined });
    return text;
  },
});

/** Pergunta com resposta certa ("o que você sabe da minha loja?") ou pedido para parar de perguntar. null = segue a conversa. */
export const brandAnswer = internalMutation({
  args: { provider: providerValidator, address: v.string(), businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: async (ctx, { provider, address, businessId, userId, text }): Promise<string | null> => {
    const business = await ctx.db.get(businessId);
    if (!business || business.isDemo || !(await addressesFor(ctx, provider, businessId, userId)).includes(address)) return null;
    const answer = await fixedAnswer(ctx, business, userId, text);
    if (!answer) return null;
    // Fica na conversa: "isso está errado" ou "esquece a segunda" precisam do contexto.
    const now = Date.now();
    const thread = await activeThreadFor(ctx, businessId, userId, now);
    const threadId = thread?._id ?? (await openThread(ctx, { businessId, userId, title: "Conversa", channel: provider, now }));
    await ctx.db.insert("chatMessages", { threadId, role: "user", content: text, status: "ok", createdAt: now, channel: provider });
    await ctx.db.insert("chatMessages", { threadId, role: "assistant", content: answer, status: "ok", createdAt: now + 1, channel: provider });
    await ctx.db.patch(threadId, { updatedAt: now });
    return answer;
  },
});

/** Material da marca pelo chat (foto ou PDF): o teto do brand.materialImpl. */
const MATERIAL_MAX_BYTES = 6_000_000;

/** Quanto tempo a próxima mensagem ainda é lida como a mudança pedida. */
const EDIT_FLOW_MS = 30 * 60000;

/**
 * "pode" escrito (em vez do botão) logo depois da prévia: vale como o toque, só se a última mensagem do Ravi
 * foi sobre aquele post e ele ainda espera o OK. Senão null e a mensagem segue para a conversa.
 */
export const postOfTypedOk = internalQuery({
  args: { provider: providerValidator, address: v.string(), businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: async (ctx, { provider, address, businessId, userId, text }): Promise<{ postId: Id<"posts">; changed: boolean; story?: boolean } | null> => {
    if (!/^\s*(sim|pode|pode sim|sim,? pode|pode postar|sim,? pode postar|pode ser|ok|tá bom|ta bom|ficou bom|gostei)\s*[.!👍]*\s*$/iu.test(text)) return null;
    const business = await ctx.db.get(businessId);
    if (!business || business.isDemo || !(await addressesFor(ctx, provider, businessId, userId)).includes(address)) return null;
    const thread = await activeThreadFor(ctx, businessId, userId, Date.now());
    const last = thread
      ? await ctx.db
          .query("chatMessages")
          .withIndex("by_thread", (q) => q.eq("threadId", thread._id))
          .order("desc")
          .first()
      : null;
    if (!last || last.role !== "assistant" || last.status !== "ok") return null;
    const raw = last.editedPostId ?? (last.noticeKey?.endsWith(":ok") ? last.noticeKey.slice(0, -3) : undefined);
    const id = raw ? ctx.db.normalizeId("posts", raw) : null;
    const post = id ? await ctx.db.get(id) : null;
    if (post?.businessId !== businessId || post.status !== "aprovacao") return null;
    return { postId: post._id, changed: post.editedAt !== undefined && post.editedAt > (last.editedPostAt ?? last.createdAt), ...(post.storyShown === shownKey(post) ? { story: true } : {}) };
  },
});

/** Aprova carimbando também a publicação imediata (igual a Aprovar + Publicar agora no Estúdio). */
export const postDecision = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    postId: v.string(),
    decision: v.union(v.literal("aprovar_post"), v.literal("rejeitar_post")),
    // O que o botão mostrou (lib/shownKey) ou, no "pode" escrito, se o post mudou depois da última mensagem.
    seen: v.optional(v.string()),
    changed: v.optional(v.boolean()),
    // A prévia que a pessoa aprovou mostrava também um story.
    story: v.optional(v.boolean()),
  },
  handler: async (ctx, { provider, address, postId, decision, seen, changed, story }): Promise<string | OutMsg[]> => {
    const id = ctx.db.normalizeId("posts", postId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post) throw new ConvexError("Post não encontrado.");
    const session = await sessionOf(ctx, provider, address);
    const tenant = await requireChannelTenant(
      ctx,
      provider,
      address,
      { businessId: post.businessId, userId: session?.businessId === post.businessId ? session.userId : undefined },
      "conteudo_publicar",
    );
    if (!visibleToViewer(post.createdByUserId, tenant.userId)) throw new ConvexError("Post não encontrado.");
    if (decision === "aprovar_post" && post.status === "aprovacao" && (changed ?? changedSinceShown(post, seen)))
      return showAgain(ctx, post, tenant, provider, address);
    // QA-F1: post bloqueado pela trava não tenta publicar de novo a cada toque. O cartão com o motivo e as
    // saídas vai UMA vez para quem tocou; toque repetido no mesmo estado = silêncio (o clique já foi respondido).
    if (decision === "aprovar_post") {
      const blocked = await blockedTapMessages(ctx, post, tenant, provider, address);
      if (blocked) return blocked;
      await notePublishRequest(ctx, post._id, { userId: tenant.userId, provider, address });
      if (!tenant.business.isDemo) return approveSimple(ctx, (await ctx.db.get(post._id))!, tenant, provider, address, story);
    }
    if (decision === "rejeitar_post") {
      if (post.status !== "aprovacao") return "Esse post já saiu da fila de aprovação.";
      await rejectPost(ctx, post);
      return post.trendId ? "Post rejeitado. O assunto dele voltou para as tendências." : "Post rejeitado.";
    }
    if (post.status === "aprovacao") {
      // Exigências da publicação: o MP4 do Reel e os JPEGs dos slides. Faltando, o servidor gera e manda aqui.
      const missingVideo = post.format === "reel" && !(post.render.status === "pronto" && post.render.url);
      // Post da Nina sem slides: o approvePost gera os JPEGs no servidor e a publicação espera (A10).
      const missingSlides = Boolean(post.slides?.length) && (post.slideImages?.length ?? 0) !== post.slides!.length;
      if (missingVideo || missingSlides) {
        // QA-A: sem o render do servidor configurado, "eu mando aqui quando ficar pronto" nunca chegaria.
        if (!renderEndpoint({ RENDER_API_URL: process.env.RENDER_API_URL, APP_URL: process.env.APP_URL, SITE_URL: process.env.SITE_URL, RENDER_SECRET: process.env.RENDER_SECRET }))
          return missingVideo
            ? "Este Reel ainda não tem vídeo. Abra a prévia pelo link que mandei e toque em Gerar vídeo: o vídeo volta aqui e aí é só tocar em Aprovar."
            : "As imagens dos slides ainda não foram geradas. Abra a prévia pelo link que mandei (ou a tela Posts no app) para gerar e aprovar.";
        if (post.serverRender?.status !== "erro" && tenant.userId)
          await ctx.scheduler.runAfter(0, internal.render.requestRenderForPost, {
            postId: post._id,
            notifyUserId: tenant.userId,
            ...(threadScope(tenant, provider, address) ? { notifyTelegramUserId: address } : {}),
          });
        return post.serverRender?.status === "erro"
          ? "Não consegui gerar o vídeo/as imagens por aqui. Abra a prévia pelo link que mandei ou a tela Posts no app."
          : missingVideo
            ? "O vídeo deste Reel ainda está sendo gerado. Eu mando aqui quando ficar pronto e aí é só tocar em Aprovar."
            : "As imagens dos slides estão sendo montadas. Eu mando aqui quando ficarem prontas e aí é só tocar em Aprovar.";
      }
      // P1: "Aprovar e publicar" não decide sozinho: abre o cartão "quando publicar?" na conversa (o mesmo
      // do copiloto) e ele sai com as 3 opções. Toque repetido com o cartão ainda aberto: silêncio.
      const now = Date.now();
      const scope = threadScope(tenant, provider, address);
      let thread = await activeThreadFor(ctx, post.businessId, tenant.userId, now, scope);
      if (thread) {
        const recent = await ctx.db
          .query("chatMessages")
          .withIndex("by_thread", (q) => q.eq("threadId", thread!._id))
          .order("desc")
          .take(12);
        // QA-T6: editado depois do cartão: o cartão sai de novo, já com o post atualizado.
        if (recent.some((m) => approvalChoiceOf(m)?.postId === post._id && now - m.createdAt < 30 * 60000 && !(post.editedAt && post.editedAt > m.createdAt)))
          return "";
      } else {
        const id = await openThread(ctx, { businessId: post.businessId, userId: tenant.userId, title: "Aprovar post", channel: provider, now, tgUserId: scope });
        thread = (await ctx.db.get(id))!;
      }
      const card = approvalChoiceCard(post, await suggestedSlot(ctx, post));
      const pending = { tool: "aprovar_post", args: JSON.stringify(card.args), label: card.label };
      const messageId = await ctx.db.insert("chatMessages", {
        threadId: thread._id,
        role: "assistant",
        // QA-T5: nada de mensagem vazia na conversa (no app virava um balão em branco antes do "Feito").
        content: `Quando publicar *“${post.title}”*? Escolha nos botões abaixo.`,
        status: "ok",
        toolCalls: [{ name: "aprovar_post", args: pending.args, status: "aguardando_confirmacao" }],
        pendingAction: pending,
        pendingActions: [pending],
        createdAt: now,
        channel: provider,
        origin: { userId: tenant.userId, ...originOf(provider, address) },
      });
      await ctx.db.patch(thread._id, { updatedAt: now });
      await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, { messageId });
      return "";
    } else if (post.status !== "agendado") {
      if (post.status === "publicando") return ALREADY_PUBLISHING;
      return post.status === "publicado" ? "Esse post já foi publicado." : "Esse post já saiu da fila de aprovação.";
    } else if (post.scheduledFor <= Date.now() && Date.now() - post.scheduledFor < 5 * 60000 && !post.publishBlock) {
      // 2º toque em "Aprovar e publicar" (até 5 min): o 1º já carimbou a publicação imediata; não agenda
      // outra. Depois disso deixa reagendar (claimPublish é atômico: nunca publica duas vezes).
      return ALREADY_PUBLISHING;
    } else if (post.scheduledFor > Date.now()) {
      // QA-C: cartão velho — o post já foi aprovado (no app ou por outra pessoa) e está agendado. O clique
      // não passa por cima do horário nem pula a confirmação dupla do "publicar agora".
      return `Esse post já foi aprovado e está agendado para ${new Date(post.scheduledFor).toLocaleString("pt-BR", {
        timeZone: "America/Sao_Paulo",
        weekday: "short",
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })}. Para publicar antes, peça "publica agora".`;
    }
    // P1: o aviso de "publicado" volta para a conversa deste canal (a do Telegram da demo, se for o caso).
    const owner = await activeThreadFor(ctx, post.businessId, tenant.userId, Date.now(), threadScope(tenant, provider, address));
    if (owner) await ctx.db.patch(post._id, { ownerChoice: { at: Date.now(), threadId: owner._id, channel: provider } });
    const fresh = (await ctx.db.get(post._id))!;
    await publishPostNow(ctx, fresh);
    return (await publishIsSimulated(ctx, tenant.business))
      ? `Publicando agora (simulado: sem Instagram conectado).${owner ? " Eu aviso aqui quando sair, com o link." : " O resultado aparece em Posts."}`
      : `Publicando agora no Instagram.${owner ? " Eu aviso aqui quando sair, com o link." : " O resultado aparece em Posts."}`;
  },
});

/** Mídia recebida → biblioteca: mesmo caminho do upload da web (tetos, orçamento, análise da Nina). */
export const saveInboundMedia = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    businessId: v.id("businesses"),
    userId: v.id("users"),
    storageId: v.id("_storage"),
    filename: v.string(),
    contentType: v.string(),
    /** Veio com legenda: a conversa já cuida do pedido, a rotina não faz outro post com ela. */
    withCaption: v.optional(v.boolean()),
    inboundId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<{ mediaId: Id<"media">; duplicate: boolean; movida?: boolean }> => {
    // Mais de um negócio: a pessoa pode ter corrigido de quem é a foto enquanto ela baixava.
    const row = args.inboundId ? await getInbound(ctx, args.provider, args.inboundId) : null;
    const movida = Boolean(row?.negocioId && row.negocioId !== args.businessId);
    const tenant = await requireChannelTenant(
      ctx,
      args.provider,
      args.address,
      movida ? { businessId: row!.negocioId! } : { businessId: args.businessId, userId: args.userId },
      "midia_enviar",
    );
    const lote = row?.lote ? (await sessionOf(ctx, args.provider, args.address))?.ultimoLote : undefined;
    // `origin`: quando a Nina terminar de assistir, a confirmação ("Guardei na sua galeria...") volta para este chat.
    const salva = await insertLibraryMedia(ctx, tenant, {
      storageId: args.storageId,
      filename: args.filename,
      contentType: args.contentType,
      origin: { provider: args.provider, to: args.address, ...(args.withCaption ? { withCaption: true } : {}) },
    });
    await ctx.db.patch(salva.mediaId, {
      enviada: {
        to: args.address,
        at: Date.now(),
        // A repetida já era deste negócio: não entra no que a correção leva para outro.
        ...(row?.lote && !salva.duplicate ? { lote: row.lote, ...(lote?.id === row.lote && lote.deduzido ? { deduzido: true } : {}) } : {}),
      },
    });
    return { ...salva, ...(movida ? { movida } : {}) };
  },
});

/** Áudio custa uma unidade (a transcrição chama o Gemini), igual à URL de upload do diário. */
export const chargeAudio = internalMutation({
  args: { provider: providerValidator, address: v.string(), businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, args): Promise<void> => {
    const tenant = await requireChannelTenant(
      ctx,
      args.provider,
      args.address,
      { businessId: args.businessId, userId: args.userId },
      "copiloto_usar",
    );
    await consumeBudget(ctx, tenant.businessId, 1);
  },
});

// ---------- Processamento ----------

/** Voz pelo canal: até 3 min (o teto em bytes do diário continua valendo). */
const MAX_CHANNEL_AUDIO_SECONDS = 180;
const AUDIO_TOO_LONG = "Áudio longo demais (até 3 minutos). Pode mandar em partes ou escrever?";

const errorText = (error: unknown) => (error instanceof ConvexError ? String(error.data) : GENERIC_ERROR);

export const processInbound = internalAction({
  args: { provider: providerValidator, inboundId: v.string() },
  handler: async (ctx, { provider, inboundId }): Promise<void> => {
    const data = await ctx.runQuery(internal.messaging.inboundContext, { provider, inboundId });
    if (!data) return;
    const { event, candidates } = data;
    const io = providerOf(provider);
    const address = event.externalUserId;
    // Na voz do Ravi: com mais de um negócio sem escolha feita, vale o primeiro (todos reais ou a demo).
    const voice = (data.current ?? candidates[0])?.ravi ?? false;
    // Cuida de mais de um negócio: toda resposta diz de qual está falando (convex/qualNegocio).
    const varios = new Set(candidates.map((c) => c.businessId)).size > 1;
    // Ou cuida de outro que ainda não está neste Telegram: se falar dele, o Ravi oferece.
    const roteia = varios || data.porLigar;
    let current = data.current;
    let assunto: Slim | null = null;
    const reply = (...messages: OutMsg[]) => io.send(ctx, address, comNome(voice ? raviMessages(messages) : messages, assunto?.name), assunto?.businessId);
    /** Decide o negócio da mensagem; false = ela já foi respondida ou ficou guardada. */
    const decidir = async (transcrito?: string): Promise<boolean> => {
      const rota: Rota = await ctx.runMutation(internal.qualNegocio.rotear, { provider, inboundId, ...(transcrito !== undefined ? { transcrito } : {}) });
      if (rota.retirar) await io.retire?.(ctx, [rota.retirar]);
      keep = rota.acao === "guarda";
      if (rota.msgs.length) await io.send(ctx, address, rota.msgs, rota.acao === "segue" ? rota.atual.businessId : undefined);
      if (rota.acao !== "segue") return false;
      current = rota.atual;
      if (varios) assunto = rota.atual;
      return true;
    };
    let keep = false;
    let failed = false;
    try {
      // Clique de botão: o Telegram para de girar o relógio já (o resultado vem como mensagem).
      if (event.kind === "button") await io.acknowledge(event);
      if (io.identity && (await io.identity(ctx, event, candidates.length > 0, candidates.some((c) => c.simple)))) return;
      const acao = event.kind === "button" ? parseReplyId(event.payload.replyId) : null;
      if (event.kind === "button" && candidates.length && (varios || acao?.kind === "lote")) {
        if (acao?.kind === "lote") {
          const out = await ctx.runMutation(internal.qualNegocio.responder, { provider, address, loteId: acao.loteId, chave: acao.seen });
          if (out.retirar) await io.retire?.(ctx, [out.retirar]);
          await reply(...out.msgs);
          return;
        }
        if (acao?.kind !== "negocio") {
          assunto = await ctx.runMutation(internal.qualNegocio.assuntoDoBotao, { provider, address, replyId: event.payload.replyId, mensagem: event.payload.replyToId });
          current = assunto ?? current;
        }
      } else if (roteia && event.kind !== "contact" && event.kind !== "button") {
        const mime = libraryMime(event);
        const comando = event.kind === "text" && !event.payload.noCommand && command(event.payload.text);
        const guardavel = mime && !isHeic(mime) && (event.payload.fileSize ?? 0) <= io.limits.maxInboundMediaBytes;
        if ((event.kind === "text" && !comando) || (guardavel && event.kind !== "audio")) {
          if (!(await decidir())) return;
        } else if (!comando) {
          // Áudio: primeiro ouvir, depois decidir. O que não dá para usar recebe um recado que vale para qualquer negócio.
          const ouvem = candidates.filter((c) => !c.semAcesso && can(c.role, "copiloto_usar"));
          current = (event.kind === "audio" ? (ouvem.find((c) => c.businessId === current?.businessId) ?? ouvem[0]) : current) ?? current ?? candidates[0];
        }
      }
      const route = routeEvent(event, { candidates: candidates.length, hasCurrent: Boolean(current) });
      switch (route.type) {
        case "unknown":
          if (await ctx.runMutation(internal.messaging.claimUnknownNotice, { provider, address }))
            await reply(
              provider === "telegram"
                ? { kind: "contact_request", body: withConnectLink(UNKNOWN_MESSAGE.telegram, siteBase() ?? ""), button: "📱 Compartilhar meu número" }
                : { kind: "text", text: UNKNOWN_MESSAGE.whatsapp },
            );
          return;
        case "choose_business": {
          const chosen = await ctx.runMutation(internal.messaging.chooseBusiness, { provider, address, businessId: route.businessId });
          if (chosen?.lote && chosen.chave) {
            const out = await ctx.runMutation(internal.qualNegocio.responder, { provider, address, loteId: chosen.lote, chave: chosen.chave });
            if (out.retirar) await io.retire?.(ctx, [out.retirar]);
            await reply(...out.msgs);
            return;
          }
          await reply({
            kind: "text",
            text: chosen ? `Pronto, agora falamos de *${chosen.name}*. Pode perguntar.` : BUSINESS_NOT_FOUND,
          });
          return;
        }
        case "brand_choice": {
          const text = await ctx.runMutation(internal.messaging.brandChoiceFromChannel, { provider, address, businessId: route.businessId, use: route.use });
          // O cartão tocado fica sem botões (o id do cartão é o do negócio).
          await io.retire?.(ctx, [route.businessId]);
          await reply({ kind: "text", text });
          return;
        }
        case "help":
          await reply({ kind: "text", text: voice ? SIMPLE_HELP_MESSAGE : HELP_MESSAGE[provider] });
          return;
        case "confirm": {
          // Cliques em botões resolvem o negócio pelo próprio documento (revalidado na mutation).
          const out = await ctx.runMutation(internal.messaging.confirmFromChannel, {
            provider,
            address,
            messageId: route.messageId,
            accept: route.accept,
            final: route.final,
          });
          // QA-T4: o cartão tocado fica velho: sem botões (Telegram) antes do resultado / do 2º passo.
          await io.retire?.(ctx, [route.messageId]);
          await reply(...confirmMessages(out, route));
          return;
        }
        case "post_decision": {
          const out = await ctx.runMutation(internal.messaging.postDecision, {
            provider,
            address,
            postId: route.postId,
            decision: route.decision,
            seen: route.seen,
            ...(route.story ? { story: true } : {}),
          });
          const msgs: OutMsg[] = typeof out === "string" ? [{ kind: "text", text: out }] : out;
          // QA-T4: decidido pela prévia: os botões dela saem (o próximo cartão chega em seguida).
          if (route.decision === "rejeitar_post" || msgs.length) await io.retire?.(ctx, [route.postId]);
          if (msgs.length) await reply(...msgs);
          return;
        }
        case "block_action": {
          // QA-F1: saídas do post bloqueado (cadastrar oferta, Nina reescreve, publicar mesmo assim).
          const msgs = await ctx.runMutation(internal.messaging.blockActionFromChannel, {
            provider,
            address,
            postId: route.postId,
            action: route.action,
            seen: route.seen,
          });
          // Sem resposta, a prévia nova já vem: os botões dela não podem sair junto com os velhos.
          if (msgs.length) await io.retire?.(ctx, [route.postId]);
          if (msgs.length) await reply(...msgs);
          return;
        }
        case "approval_choice": {
          const out = await ctx.runMutation(internal.messaging.approvalChoiceFromChannel, {
            provider,
            address,
            messageId: route.messageId,
            choice: route.choice,
          });
          if (out.cards) {
            if (out.cards.length) await reply(...out.cards);
            return;
          }
          await io.retire?.(ctx, [route.messageId]);
          // QA-T4: cartão já resolvido ou cancelado: o estado do post e o próximo passo (nunca silêncio).
          if (out.already) {
            await reply({ kind: "text", text: staleCardText(out.post ?? null, Boolean(out.cancelled)) });
            return;
          }
          await reply({
            kind: "text",
            text: out.ask ? toWhatsappText(out.message) : out.ok ? doneText(out.message) : `Não deu: ${out.message}`,
          });
          return;
        }
        case "edit_more":
          // QA-T6: "Mudar mais": o que dá para mudar pela conversa (a próxima mensagem dele é o pedido).
          await reply({ kind: "text", text: EDIT_MORE_TEXT });
          return;
        case "story": {
          const out = await ctx.runMutation(internal.messaging.storyDecision, { provider, address, storyId: route.storyId, decision: route.decision, versao: route.versao });
          if (route.decision !== "mudar_story") await io.retire?.(ctx, [route.storyId]);
          await reply({ kind: "text", text: out });
          return;
        }
        case "edit_post": {
          const ask = await ctx.runMutation(internal.messaging.askPostEdit, { provider, address, postId: route.postId });
          if (ask) {
            await reply({ kind: "text", text: ask });
            return;
          }
          const base = siteBase();
          await reply({
            kind: "text",
            text: base ? `Abra o Estúdio para editar: ${base}/estudio` : "Abra o Estúdio no app para editar este post.",
          });
          return;
        }
        case "ask_business":
          await ctx.runMutation(internal.messaging.askBusiness, { provider, address, inboundId: route.byCommand ? undefined : inboundId });
          keep = !route.byCommand; // a mensagem espera a escolha e é processada depois
          await reply(businessListMessage(route.byCommand, candidates));
          return;
        case "no_current":
          await reply({ kind: "text", text: BUSINESS_NOT_FOUND });
          return;
        case "ignore":
          return;
        case "stale_button":
          await reply({ kind: "text", text: STALE_BUTTON_MESSAGE });
          return;
        case "unsupported":
          await reply({ kind: "text", text: UNSUPPORTED_MESSAGE });
          return;
      }
      if (!current) return;
      // Sem plano ativo: um recado, sem baixar arquivo nem gastar IA. /sair, ajuda e trocar de negócio seguem valendo.
      if (current.semAcesso) {
        await reply({ kind: "text", text: SEM_ACESSO });
        return;
      }
      let who = { provider, address, businessId: current.businessId, userId: current.userId };
      const ask = async (text: string) => {
        const known = current?.simple ? await ctx.runMutation(internal.messaging.brandAnswer, { ...who, text }) : null;
        if (known) return void (await reply({ kind: "text", text: known }));
        const turn = await ctx.runMutation(internal.messaging.startChannelTurn, { ...who, text, inboundId });
        if (turn.queued) keep = true; // fica na fila com o texto; respondida quando a resposta atual sair
        await io.typing(event);
      };
      switch (route.type) {
        case "preview_post": {
          // QA-T6: "Ver prévia" depois de editar: a prévia atualizada (o servidor gera imagens/vídeo novos).
          const postId = route.postId as Id<"posts">;
          const sent: SendResult = await ctx
            .runAction(internal.messaging.sendPostPreview, { businessId: current.businessId, userId: current.userId, postId, provider, to: address })
            .catch(() => ({ sent: 0, skipped: 0, reason: "falhou" }));
          if (!sent.sent && sent.reason && !/andamento|render/.test(sent.reason)) await reply({ kind: "text", text: "Não consegui mandar a prévia agora. Abra o post em Posts, no app." });
          return;
        }
        case "text":
          if (!can(current.role, "copiloto_usar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "copiloto_usar") });
            return;
          }
          {
            const okPost = current.simple ? await ctx.runQuery(internal.messaging.postOfTypedOk, { ...who, text: route.text }) : null;
            if (okPost) {
              const out = await ctx.runMutation(internal.messaging.postDecision, { provider, address, ...okPost, decision: "aprovar_post" });
              if (out.length) await io.retire?.(ctx, [okPost.postId]);
              await reply(...(typeof out === "string" ? [{ kind: "text" as const, text: out }] : out));
              return;
            }
          }
          await ask(route.text);
          return;
        case "audio": {
          if (!can(current.role, "copiloto_usar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "copiloto_usar") });
            return;
          }
          if (!hasGemini()) {
            await reply({ kind: "text", text: NO_AUDIO_MESSAGE });
            return;
          }
          const mime = audioMime(event.payload.mimeType);
          if (!mime || !event.payload.mediaRef) {
            await reply({ kind: "text", text: UNSUPPORTED_MESSAGE });
            return;
          }
          // Teto ANTES de cobrar e de baixar (o Telegram informa tamanho e duração no próprio update).
          if (
            (event.payload.fileSize ?? 0) > MAX_AUDIO_BYTES ||
            (event.payload.durationSec ?? 0) > MAX_CHANNEL_AUDIO_SECONDS
          ) {
            await reply({ kind: "text", text: AUDIO_TOO_LONG });
            return;
          }
          await ctx.runMutation(internal.messaging.chargeAudio, who);
          // Privacidade: o áudio fica só em memória (nunca vai para o storage), igual ao diário.
          const file = await io.download(event.payload.mediaRef, MAX_AUDIO_BYTES, AUDIO_TOO_LONG);
          const ouvido = await transcribeAudio(file.bytes, mime);
          if (roteia) {
            if (!(await decidir(ouvido))) return;
            if (current.semAcesso || !can(current.role, "copiloto_usar")) {
              await reply({ kind: "text", text: current.semAcesso ? SEM_ACESSO : deniedMessage(current.role, "copiloto_usar") });
              return;
            }
            who = { ...who, businessId: current.businessId, userId: current.userId };
          }
          await ask(ouvido);
          return;
        }
        case "media": {
          // Foto ou PDF logo depois da pergunta das cores: material da marca (não entra na biblioteca).
          const raw = (event.payload.mimeType ?? "").split(";")[0].trim().toLowerCase();
          const material = event.payload.mediaRef && !event.payload.caption?.trim() && (raw === "application/pdf" || (raw.startsWith("image/") && !isHeic(raw)));
          if (material && (event.payload.fileSize ?? 0) <= MATERIAL_MAX_BYTES && (await ctx.runMutation(internal.brandTalk.takeMaterial, { businessId: current.businessId, userId: current.userId }))) {
            const file = await io.download(event.payload.mediaRef!, MATERIAL_MAX_BYTES, "Esse arquivo é grande demais. Mande uma foto ou um PDF menor.");
            const storageId = await ctx.storage.store(new Blob([file.bytes], { type: raw }));
            await ctx.scheduler.runAfter(0, internal.brand.fromChat, { businessId: current.businessId, userId: current.userId, storageId });
            await reply({ kind: "text", text: "Recebi. Vou tirar as cores daí e já te mostro." });
            return;
          }
          const mime = libraryMime(event);
          if (!mime) {
            await reply({ kind: "text", text: MEDIA_ONLY_MESSAGE });
            return;
          }
          if (isHeic(mime)) {
            await reply({ kind: "text", text: HEIC_CHAT_MESSAGE });
            return;
          }
          // Capacidade ANTES de baixar qualquer coisa (revalidada na mutation que cria a mídia).
          if (!can(current.role, "midia_enviar")) {
            await reply({ kind: "text", text: deniedMessage(current.role, "midia_enviar") });
            return;
          }
          const max = io.limits.maxInboundMediaBytes;
          // Tamanho vem no update (Telegram): acima do teto nem chama o getFile (que não baixa > 20 MB).
          if ((event.payload.fileSize ?? 0) > max) {
            await reply({ kind: "text", text: mediaTooBigText(max) });
            return;
          }
          const file = await io.download(event.payload.mediaRef!, max, mediaTooBigText(max));
          const storageId = await ctx.storage.store(new Blob([file.bytes], { type: mime }));
          let saved: { duplicate: boolean; movida?: boolean };
          try {
            saved = await ctx.runMutation(internal.messaging.saveInboundMedia, {
              ...who,
              storageId,
              filename: event.payload.filename ?? defaultFilename(provider, mime, data.at),
              contentType: mime,
              ...(event.payload.caption?.trim() ? { withCaption: true } : {}),
              ...(roteia ? { inboundId } : {}),
            });
          } catch (error) {
            await ctx.storage.delete(storageId).catch(() => undefined);
            throw error;
          }
          const video = mime.startsWith("video/");
          // QA-T8 (C15) / QA 30/11: uma confirmação só, foto OU vídeo. A mídia nova recebe o "Guardei na sua
          // galeria: parece ser…" da Nina assim que ela termina de olhar (o vídeo também: antes vinham o
          // "Recebi o vídeo" e depois o "Guardei"); a falha também avisa (media.markFailed). A repetida não
          // tem análise: o aviso sai já.
          if (saved.movida) return; // corrigida no caminho: já foi para o outro negócio, e o pedido dela também muda
          if (saved.duplicate) await reply({ kind: "text", text: duplicateText(video) });
          else await io.typing(event);
          // Legenda vira pedido de post para o copiloto só para quem pode criar post (dono, marketing…). Papel
          // que só manda foto (Operação, a Bia do caixa) não abre conversa: antes vinham "seu papel não permite"
          // e um cartão de diário junto da confirmação.
          const caption = event.payload.caption?.trim();
          if (caption && can(current.role, "copiloto_usar") && can(current.role, "conteudo_criar")) await ask(captionQuestion(provider, video, caption));
          return;
        }
      }
    } catch (error) {
      failed = !(error instanceof ConvexError);
      if (failed) console.error(`${provider}.process`, event.kind, (error as Error).message);
      await reply({ kind: "text", text: errorText(error) }).catch(() => undefined);
    } finally {
      if (!keep) await ctx.runMutation(internal.messaging.finishInbound, { provider, inboundId, status: failed ? "erro" : "processada" });
    }
  },
});

// ---------- Saída ----------

/** Resposta do copiloto terminou (agendado por copilot.patchMessage em mensagens de canal). */
export const replyContext = internalQuery({
  args: { messageId: v.id("chatMessages") },
  handler: async (
    ctx,
    { messageId },
  ): Promise<{
    provider: Provider;
    to: string;
    content: string;
    status: string;
    pending: { label: string; count: number; irreversible: boolean } | null;
    formatChoice: { pedido: string; recomendado: string; aberto?: boolean } | null;
    approvalChoice: { suggested: string; suggestedShort: string; suggestedDayTime: string; reason?: string } | null;
    suggestions: string[];
    editedPost: { postId: string; canApprove: boolean; seen: string } | null;
    /** Negócio real: o post editado agora volta em prévia, com [Pode] e [Quero mudar]. */
    resendPostId: Id<"posts"> | null;
    simple: boolean;
    postChoices: Array<{ postId: string; title: string; seen: string }>;
    /** A mensagem é a prévia de um story avulso que ainda espera o OK: vai com a arte e os botões. */
    story: { id: Id<"stories">; kind: "image" | "video"; link: string; buttons: OutButton[] } | null;
    businessId: Id<"businesses">;
    userId: Id<"users">;
    /** Nome do negócio, quando a pessoa cuida de mais de um; e se a mensagem chegou sozinha (não é resposta). */
    negocio: string | null;
    aviso: boolean;
  } | null> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    // Conversa única: só vai para o canal o que é dele (a pergunta veio de lá, ou o aviso é para lá).
    const channel = msg ? channelOf(msg, thread) : "web";
    if (!msg || !thread?.userId || !isMessagingChannel(channel)) return null;
    const to = await addressFor(ctx, channel, thread.businessId, thread.userId, thread._id);
    if (!to) return null;
    const business = await ctx.db.get(thread.businessId);
    const simple = !business?.isDemo;
    // Texto pronto do sistema (sem `origin`: ninguém perguntou) sai na voz do Ravi; a resposta do modelo já
    // recebeu a instrução (lib/ravi.RAVI_VOICE) e pode citar uma cliente chamada Nina.
    const ravi = raviOnly(business);
    return {
      provider: channel,
      to,
      simple,
      resendPostId: simple && msg.editedPostId && msg.status === "ok" ? msg.editedPostId : null,
      content: ravi && !msg.origin ? raviText(msg.content) : msg.content,
      status: msg.status,
      pending: (() => {
        const open = actionsOf(msg).filter((a) => !a.outcome);
        if (!open.length || !msg.pendingAction) return null;
        return {
          label: ravi ? raviText(msg.pendingAction.label) : msg.pendingAction.label,
          count: open.length,
          // QA-T7 · C08: ligar a autonomia tem 2º toque, mas desfaz: o aviso "não dá para desfazer" não vale para ela.
          irreversible: open.some((a) => a.tool !== "definir_autonomia" && isIrreversible(a.tool, parseArgs(a.args))),
        };
      })(),
      // QA-T4: botões de sugestão só na resposta a uma pergunta (aviso automático não tem `origin`).
      suggestions: msg.origin && msg.status === "ok" ? (msg.suggestions ?? []).flatMap((t) => suggestionKeyOf(t) ?? []) : [],
      // S1: sugestão de formato desta resposta (botões "Fazer X" / "Manter Y").
      formatChoice: msg.formatChoice
        ? { pedido: msg.formatChoice.pedido, recomendado: msg.formatChoice.recomendado, ...(msg.formatChoice.aberto ? { aberto: true } : {}) }
        : null,
      approvalChoice: (() => {
        const c = approvalChoiceOf(msg);
        if (!c?.suggestedAt) return null;
        return {
          suggested: formatWhenBr(c.suggestedAt),
          suggestedShort: shortWhenBr(c.suggestedAt),
          suggestedDayTime: dayTimeBr(c.suggestedAt),
          ...(c.reason ? { reason: c.reason } : {}),
        };
      })(),
      // QA-T6: a resposta editou um post: Aprovar (se ele espera OK e o papel aprova) / Ver prévia / Mudar mais.
      editedPost: await (async () => {
        if (!msg.editedPostId || simple) return null;
        const post = await ctx.db.get(msg.editedPostId);
        if (!post || post.status === "publicado" || post.status === "rejeitado") return null;
        const tenant = await membershipOf(ctx, thread.userId!, thread.businessId);
        return { postId: post._id, canApprove: post.status === "aprovacao" && Boolean(tenant && can(tenant.role, "conteudo_publicar")), seen: shownKey(post) };
      })(),
      // QA-T7 · C03: "Qual você quer publicar agora? 1. A 2. B": os posts citados viram os botões da pergunta
      // (o toque abre o cartão "Publicar agora / Agendar / Sugerido" daquele post).
      postChoices: await (async () => {
        if (!msg.origin || msg.status !== "ok" || msg.pendingAction || msg.formatChoice || msg.editedPostId) return [];
        if (!asksWhichPost(msg.content, true)) return [];
        const tenant = await membershipOf(ctx, thread.userId!, thread.businessId);
        if (!tenant || !can(tenant.role, "conteudo_publicar")) return [];
        const posts = (
          await ctx.db
            .query("posts")
            .withIndex("by_business", (q) => q.eq("businessId", thread.businessId))
            .order("desc")
            .take(80)
        ).filter((p) => p.status === "aprovacao" && visibleToViewer(p.createdByUserId, thread.userId!));
        const shown = shownInText(msg.content, posts.map((p) => ({ id: p._id, title: p.title })));
        return shown.length >= 1 && shown.length <= 3 ? shown.map((x) => ({ postId: x.id, title: x.title, seen: shownKey(posts.find((p) => p._id === x.id)!) })) : [];
      })(),
      story: msg.story ? await storyPreview(ctx, msg.story, thread) : null,
      businessId: thread.businessId,
      userId: thread.userId,
      negocio: await nomeSeVarios(ctx, channel, to, thread.businessId),
      aviso: !msg.origin,
    };
  },
});

async function storyPreview(ctx: QueryCtx, shown: { id: Id<"stories">; versao: number }, thread: Doc<"chatThreads">) {
  const story = await ctx.db.get(shown.id);
  const media = story && story.etapa === "aprovacao" && story.versao === shown.versao ? await midiaDoStory(ctx, story) : null;
  if (!media) return null;
  const tenant = await membershipOf(ctx, thread.userId!, thread.businessId);
  return { id: shown.id, ...media, buttons: storyButtons(shown.id, shown.versao, Boolean(tenant && can(tenant.role, "conteudo_publicar"))) };
}

export const deliverReply = internalAction({
  // previewPostId: retorno de um pedido do copiloto (a Nina terminou) — o texto e, logo depois, a prévia.
  // pendingOnlyPostId (QA-T5): pedido de OK atrasado: só sai se o post ainda espera aprovação.
  args: { messageId: v.id("chatMessages"), previewPostId: v.optional(v.id("posts")), pendingOnlyPostId: v.optional(v.id("posts")) },
  handler: async (ctx, { messageId, previewPostId: asked, pendingOnlyPostId }): Promise<void> => {
    const data = await ctx.runQuery(internal.messaging.replyContext, { messageId });
    if (!data) return;
    const previewPostId = asked ?? data.resendPostId ?? undefined;
    if (pendingOnlyPostId && (await ctx.runQuery(internal.messaging.postStatusOf, { postId: pendingOnlyPostId })) !== "aprovacao") return;
    const io = providerOf(data.provider);
    // QA-T4: "posta o X" com o post barrado pela trava: no lugar das 3 saídas em texto (sem botão), o
    // cartão do bloqueio com os 3 botões. Já avisado a esta conta: segue o texto do modelo.
    const block: OutMsg[] | null = data.pending ? null : await ctx.runMutation(internal.messaging.blockCardForReply, { messageId });
    const messages: OutMsg[] = block?.length
      ? block
      : data.story
        ? [{ kind: data.story.kind, link: data.story.link, caption: noDash(toWhatsappText(data.content)), buttons: data.story.buttons }]
        : replyMessages(data, messageId, data.provider);
    // A prévia de antes deste story perde os botões.
    if (data.story) await io.retire?.(ctx, [data.story.id]);
    // T9: aviso de texto simples + prévia: o texto vai DENTRO da prévia (uma mensagem por evento). Se a
    // prévia não sair (sem canal, falha), o texto sai sozinho, como antes.
    const lead = previewPostId && messages.length === 1 && messages[0].kind === "text" ? messages[0].text : null;
    const dono = data.negocio ? data.businessId : undefined;
    if (dono && data.aviso) await ctx.runMutation(internal.qualNegocio.anotarAviso, { provider: data.provider, address: data.to, businessId: dono });
    if (!lead) await io.send(ctx, data.to, comNome(messages, data.negocio), dono);
    if (previewPostId) {
      const res: PreviewResult = await sendPreview(ctx, {
        businessId: data.businessId,
        userId: data.userId,
        postId: previewPostId,
        provider: data.provider,
        to: data.to,
        // QA-T4: o texto já diz que a prévia vem; "estou montando as imagens" seria um 2º aviso.
        quietRender: true,
        ...(lead ? { lead } : {}),
      }).catch((error: unknown) => {
        console.error("messaging.deliverReply.preview", (error as Error).message);
        return { sent: 0, skipped: 0 } as PreviewResult;
      });
      if (lead && !res.leadSent) await io.send(ctx, data.to, comNome(messages, data.negocio), dono);
    }
    // Mensagens que chegaram enquanto esta resposta era gerada: agora é a vez delas (primeiro as deste
    // canal; senão as do outro canal, que esperavam a mesma conversa).
    const started = await ctx.runMutation(internal.messaging.startQueuedTurn, { provider: data.provider, address: data.to });
    if (!started) await ctx.runMutation(internal.messaging.drainQueueFor, { businessId: data.businessId, userId: data.userId });
  },
});

export const postStatusOf = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<string | null> => (await ctx.db.get(postId))?.status ?? null,
});

export const sendNotice = internalAction({
  // businessId: o aviso fala com o dono deste negócio (na voz do Ravi, se a flag dos agentes estiver desligada).
  args: { provider: providerValidator, to: v.string(), text: v.string(), businessId: v.optional(v.id("businesses")) },
  handler: async (ctx, { provider, to, text, businessId }): Promise<void> => {
    const ravi = businessId ? await ctx.runQuery(internal.messaging.speaksAsRavi, { businessId }) : false;
    const negocio: string | null = businessId ? await ctx.runQuery(internal.qualNegocio.nomeNoCanal, { provider, address: to, businessId }) : null;
    if (negocio && businessId) await ctx.runMutation(internal.qualNegocio.anotarAviso, { provider, address: to, businessId });
    await providerOf(provider).send(ctx, to, comNome([{ kind: "text", text: ravi ? raviText(text) : text }], negocio), negocio ? businessId : undefined);
  },
});

export const speaksAsRavi = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<boolean> => raviOnly(await ctx.db.get(businessId)),
});

/** O horário chegou e o negócio real está sem Instagram: o post pronto vai para quem publica. */
export const sendApproved = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<void> => {
    const post = await ctx.runQuery(internal.posts.getInternal, { postId });
    if (!post) return;
    const users = await ctx.runQuery(internal.messaging.noticeRecipients, { businessId: post.businessId, kind: "ok" });
    for (const userId of users) await sendPreview(ctx, { businessId: post.businessId, userId, postId }).catch(() => undefined);
  },
});

export const channelTarget = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users"), provider: v.optional(providerValidator) },
  handler: async (ctx, { businessId, userId, provider }): Promise<{ provider: Provider; to: string } | null> => {
    if (!(await membershipOf(ctx, userId, businessId))) return null;
    if (provider) {
      const to = await addressFor(ctx, provider, businessId, userId);
      return to ? { provider, to } : null;
    }
    const best = await preferredChannel(ctx, businessId, userId);
    return best ? { provider: best.provider, to: best.to } : null;
  },
});

/** Para o agente principal: texto livre ao membro no canal dele (no WhatsApp, só dentro da janela de 24h). */
export async function sendTextTo(
  ctx: ActionCtx,
  args: { businessId: Id<"businesses">; userId: Id<"users">; text: string },
): Promise<SendResult> {
  const target = await ctx.runQuery(internal.messaging.channelTarget, { businessId: args.businessId, userId: args.userId });
  if (!target) return { sent: 0, skipped: 0, reason: "sem telefone cadastrado" };
  return providerOf(target.provider).send(ctx, target.to, textMessages(args.text, target.provider));
}

export const sendText = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: (ctx, args): Promise<SendResult> => sendTextTo(ctx, args),
});

/** Aviso da sugestão das cores, com [Pode usar] e [Não gostei] (este volta ao padrão, sem editar nada). */
export const sendBrandChoice = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: async (ctx, { businessId, userId, text }): Promise<SendResult> => {
    const target = await ctx.runQuery(internal.messaging.channelTarget, { businessId, userId });
    if (!target) return { sent: 0, skipped: 0, reason: "sem canal" };
    const voice = await ctx.runQuery(internal.messaging.speaksAsRavi, { businessId });
    const msg: OutMsg = {
      kind: "buttons",
      body: text,
      buttons: [
        { id: replyId({ kind: "marca_usar", businessId }), title: "Pode usar" },
        { id: replyId({ kind: "marca_nao", businessId }), title: "Não gostei" },
      ],
    };
    return providerOf(target.provider).send(ctx, target.to, voice ? raviMessages([msg]) : [msg]);
  },
});

/** Toque em [Pode usar] / [Não gostei]: revalida quem tocou (membro, com acesso, pode editar a marca). */
export const brandChoiceFromChannel = internalMutation({
  args: { provider: providerValidator, address: v.string(), businessId: v.string(), use: v.boolean() },
  handler: async (ctx, { provider, address, businessId, use }): Promise<string> => {
    const id = ctx.db.normalizeId("businesses", businessId);
    if (!id) return STALE_BUTTON_MESSAGE;
    const tenant = await requireChannelTenant(ctx, provider, address, { businessId: id }, "negocio_editar");
    if (tenant.business.isDemo) return "Na demonstração as cores ficam só de exemplo.";
    if (!use) {
      await dropBrandKit(ctx, id);
      return "Tudo bem, tirei. Seus posts continuam com as cores de sempre.";
    }
    return (await confirmSuggestion(ctx, id)) ? "Combinado. Os próximos posts saem com as cores da sua marca." : STALE_BUTTON_MESSAGE;
  },
});

type PreviewContext =
  | { ok: false; reason: string }
  | {
      ok: true;
      provider: Provider;
      to: string;
      /** Demo: a prévia (e o render/vídeo que ela pedir) é só deste Telegram. */
      demo: boolean;
      canPublish: boolean;
      status: Doc<"posts">["status"];
      format: Doc<"posts">["format"];
      title: string;
      caption: string;
      videoUrl: string | null;
      videoTooBig: boolean;
      imageUrls: string[];
      /** T9: arquivos para baixar (Status, TikTok): o MP4 do Reel ou as imagens dos slides/foto. */
      downloadUrls: string[];
      /** Falta o MP4 do Reel ou os JPEGs dos slides: o servidor pode gerar antes de mandar a prévia. */
      needsRender: boolean;
      renderStatus: NonNullable<Doc<"posts">["serverRender"]>["status"] | null;
      /** Negócio real: prévia curta (lib/messaging/core.simplePreviewMessages). */
      simple: boolean;
      seen: string;
      reason: string | null;
      story: { line: string; on: boolean } | null;
      when?: string;
      connectUrl?: string;
      /** Nome do negócio, quando a pessoa cuida de mais de um. */
      negocio: string | null;
    };

/** A linha do story na prévia, para o horário em que o post sairia com o [Pode]. */
async function storyOf(ctx: QueryCtx, post: Doc<"posts">): Promise<{ line: string; on: boolean } | null> {
  const offer = await storyOffer(ctx, post, await approvalSlot(ctx, post));
  return offer ? { line: offer.line, on: offer.decision.quando !== "nao" } : null;
}

/** A prévia que acabou de sair falava de story? O "pode" escrito logo depois vale para o que ela mostrou. */
export const markStoryShown = internalMutation({
  args: { postId: v.id("posts"), seen: v.optional(v.string()) },
  handler: async (ctx, { postId, seen }) => {
    const post = await ctx.db.get(postId);
    if (post && post.storyShown !== seen) await ctx.db.patch(postId, { storyShown: seen });
  },
});

const previewArgs = {
  businessId: v.id("businesses"),
  userId: v.id("users"),
  postId: v.id("posts"),
  provider: v.optional(providerValidator),
  // Demo: a conta do Telegram que pediu (a conta do app é compartilhada; a prévia vai só para ela).
  to: v.optional(v.string()),
  // T9: o aviso que vem junto ("A Nina terminou…"): vai dentro da prévia, não numa mensagem a mais.
  lead: v.optional(v.string()),
  // T9: o "estou gerando o vídeo" volta como texto (quem chamou responde com ele) em vez de sair aqui.
  deferNotice: v.optional(v.boolean()),
};

export const previewContext = internalQuery({
  args: previewArgs,
  handler: async (ctx, { businessId, userId, postId, provider, to }): Promise<PreviewContext> => {
    const tenant = await membershipOf(ctx, userId, businessId);
    const post = await ctx.db.get(postId);
    if (!tenant || !post || post.businessId !== businessId || !visibleToViewer(post.createdByUserId, userId))
      return { ok: false, reason: "post não encontrado" };
    const demo = Boolean(tenant.business.isDemo);
    // Demo + Telegram com a conta de quem pediu: só ela, e só se ainda estiver vinculada. Sem ela, a
    // prévia não vai para "algum" dos Telegrams da demo.
    const demoTg = demo && provider === "telegram";
    const target = demoTg
      ? to && (await addressesFor(ctx, "telegram", businessId, userId)).includes(to)
        ? { provider: "telegram" as const, to }
        : null
      : provider
        ? await addressFor(ctx, provider, businessId, userId).then((to) => (to ? { provider, to } : null))
        : await preferredChannel(ctx, businessId, userId);
    if (!target) return { ok: false, reason: "sem telefone cadastrado" };
    let videoUrl: string | null = null;
    let videoTooBig = false;
    if (post.format === "reel" && post.render.status === "pronto" && post.render.url) {
      videoUrl = post.render.url;
      // Vídeo gerado no navegador fica no storage: confere o tamanho contra o limite do canal.
      const storageId =
        post.render.provider === "navegador" && post.render.jobId ? ctx.db.system.normalizeId("_storage", post.render.jobId) : null;
      const meta = storageId ? await ctx.db.system.get(storageId) : null;
      if (meta && meta.size > LIMITS[target.provider].maxOutboundVideoBytes) videoTooBig = true;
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
      provider: target.provider,
      to: target.to,
      negocio: await nomeSeVarios(ctx, target.provider, target.to, businessId),
      demo,
      canPublish: can(tenant.role, "conteudo_publicar"),
      status: post.status,
      format: post.format,
      title: post.title,
      caption,
      videoUrl,
      videoTooBig,
      imageUrls: imageUrls.slice(0, 10),
      downloadUrls: videoUrl ? [videoUrl] : imageUrls.slice(0, 10),
      needsRender:
        (post.format === "reel" && !videoUrl) ||
        (post.format !== "reel" && (post.slides?.length ?? 0) > 0 && slideUrls.length !== post.slides!.length) ||
        (post.format !== "reel" && !post.slides?.length && Boolean(post.hook || post.cta)),
      renderStatus: post.serverRender?.status ?? null,
      simple: !demo,
      seen: shownKey(post),
      reason: demo ? null : plainReason(post),
      story: demo || post.status !== "aprovacao" ? null : await storyOf(ctx, post),
      ...(post.status === "agendado" ? { when: formatWhenBr(post.scheduledFor) } : {}),
      ...(!demo && siteBase() && (await needsHandoff(ctx, tenant.business)) ? { connectUrl: `${siteBase()}/configuracoes#integracoes` } : {}),
    };
  },
});

/**
 * Prévia de um post no canal do membro (o pedido: o canal da conversa; senão o preferido): vídeo do Reel
 * ou imagens dos slides, a legenda e os botões "Aprovar e publicar" / "Editar no app" / "Rejeitar".
 */
export const sendPostPreview = internalAction({
  args: previewArgs,
  handler: async (ctx, args): Promise<PreviewResult> => sendPreview(ctx, args),
});

/** T9: `leadSent` = o aviso (`lead`) já saiu (dentro da prévia/do "estou gerando") ou sai com a prévia pronta. */
export type PreviewResult = SendResult & { leadSent?: boolean; renderNotice?: string };

async function sendPreview(
  ctx: ActionCtx,
  args: {
    businessId: Id<"businesses">;
    userId: Id<"users">;
    postId: Id<"posts">;
    provider?: Provider;
    to?: string;
    quietRender?: boolean;
    lead?: string;
    deferNotice?: boolean;
  },
): Promise<PreviewResult> {
  const { quietRender, lead, deferNotice, ...ctxArgs } = args;
  const p = await ctx.runQuery(internal.messaging.previewContext, ctxArgs);
  if (!p.ok) return { sent: 0, skipped: 0, reason: p.reason };
  // Demo: sem a conta exata de quem pediu (ex.: pedido feito na web), a prévia não vai para "algum" Telegram.
  if (p.demo && p.provider === "telegram" && !args.to)
    return { sent: 0, skipped: 0, reason: "na demo a prévia vai só para o Telegram de quem pediu: peça por lá" };
  const io = providerOf(p.provider);
  // Demo no Telegram: quem pediu é a conta, não o usuário (compartilhado) — ela segue junto no render/link.
  const tg = p.demo && p.provider === "telegram" ? p.to : undefined;
  const intro = leadForPreview(p.simple && lead ? raviText(lead) : lead);
  const dono = p.negocio ? args.businessId : undefined;
  // Sem vídeo/slides ainda: o servidor gera e a prévia completa chega sozinha quando ficar pronto
  // (render.done → sendPostPreview). Se o servidor não estiver configurado ou já falhou, segue o link /previa.
  if (p.needsRender && p.renderStatus !== "erro" && p.renderStatus !== "pronto") {
    // T9: imagens saem em segundos: o aviso viaja com o render e chega dentro da prévia pronta.
    const carry = intro && p.format !== "reel" ? intro : undefined;
    const r: { ok: boolean; already?: boolean } = await ctx.runAction(internal.render.requestRenderForPost, {
      postId: args.postId,
      notifyUserId: args.userId,
      ...(tg ? { notifyTelegramUserId: tg } : {}),
      ...(carry ? { notifyLead: carry } : {}),
    });
    // Já estava gerando (outro pedido avisou): não repete o aviso; a prévia chega sozinha quando ficar pronta.
    if (r.ok && r.already) return { sent: 0, skipped: 0, reason: "render já em andamento (aviso já enviado)", leadSent: Boolean(carry) };
    // Imagens saem em segundos: com o aviso já dado, só a prévia. Reel (1 a 2 min) avisa sempre.
    if (r.ok && p.format !== "reel" && (quietRender || carry))
      return { sent: 0, skipped: 0, reason: "render rápido; a prévia chega em seguida", leadSent: Boolean(carry) };
    // T9: Reel: o aviso e o "estou gerando o vídeo" numa mensagem só (ou devolvido para a resposta do copiloto).
    if (r.ok && deferNotice) return { sent: 0, skipped: 0, renderNotice: [intro, renderingText(p)].filter(Boolean).join("\n\n") };
    if (r.ok)
      return { ...(await io.send(ctx, p.to, comNome([{ kind: "text", text: [intro, renderingText(p)].filter(Boolean).join("\n\n") }], p.negocio), dono)), leadSent: true };
  }
  // Link da prévia completa (vale 48 h): Reel sem vídeo toca no celular e gera o MP4 lá (o vídeo volta
  // neste chat); foto/carrossel mostra as imagens como vão para o Instagram.
  const token: string = await ctx.runMutation(internal.preview.createLink, {
    businessId: args.businessId,
    userId: args.userId,
    postId: args.postId,
    ...(tg ? { telegramUserId: tg } : {}),
  });
  const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
  const sent = await io.send(ctx, p.to, comNome(previewMessages(p, args.postId, `${site}/previa/${token}`, p.provider, intro), p.negocio, "ultima"), dono);
  if (p.simple && p.status === "aprovacao" && p.canPublish)
    await ctx.runMutation(internal.messaging.markStoryShown, { postId: args.postId, ...(sent.sent && p.story?.on ? { seen: p.seen } : {}) });
  return { ...sent, leadSent: true };
}

// ---------- Avisos proativos: urgentes, pedido de OK, "feito sozinho" e resumo diário ----------
// O aviso entra na conversa ativa do membro (a mesma da web: ele responde ali mesmo, com contexto) e vai
// pelo canal preferido dele. WhatsApp fora da janela de 24h: template WHATSAPP_TEMPLATE_RESUMO, se houver;
// senão e-mail (Resend), como os alertas — menos para avaliação negativa, cujo e-mail o alerts.notify já manda.

type NoticeKind = "urgente" | "ok" | "auto" | "resumo";

/** Quem recebe cada aviso: membros com canal (telefone ou Telegram) e a capacidade certa. */
export const noticeRecipients = internalQuery({
  args: { businessId: v.id("businesses"), kind: v.union(v.literal("urgente"), v.literal("ok"), v.literal("auto")) },
  handler: async (ctx, { businessId, kind }): Promise<Id<"users">[]> => {
    const members = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId))
      .take(50);
    const out: Id<"users">[] = [];
    for (const m of members) {
      if (!(await hasAnyChannel(ctx, m))) continue;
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

/** Para onde vai o aviso: canal + endereço (e se está na janela) e o e-mail para o plano B. */
export const noticeTarget = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: async (ctx, { businessId, userId }) => {
    const tenant = await membershipOf(ctx, userId, businessId);
    if (!tenant) return null;
    const best = await preferredChannel(ctx, businessId, userId);
    const user = await ctx.db.get(userId);
    // Demo no Telegram: o aviso vai para cada Telegram vinculado (o escolhido primeiro), cada um na sua conversa.
    const fanout =
      tenant.business.isDemo && best?.provider === "telegram"
        ? [best.to, ...(await addressesFor(ctx, "telegram", businessId, userId)).filter((a) => a !== best.to)]
        : null;
    return {
      provider: best?.provider ?? null,
      to: best?.to ?? null,
      fanout,
      inWindow: Boolean(best && inServiceWindow(best.provider, best.lastInboundAt)),
      email: user?.email && !isDemoUser(user) && !tenant.business.isDemo ? user.email : null,
      businessName: tenant.business.name,
      negocio: best ? await nomeSeVarios(ctx, best.provider, best.to, businessId) : null,
      ravi: raviOnly(tenant.business),
    };
  },
});

/**
 * Grava o aviso na conversa ativa do membro (abre uma, herdando o resumo, se a última já esqueceu).
 * `tgUserId` (demo): na conversa daquela conta do Telegram, que precisa estar vinculada.
 */
export async function postNoticeHandler(
  ctx: MutationCtx,
  {
    businessId,
    userId,
    text,
    channel,
    tgUserId,
    postId,
    pendingOnly,
  }: {
    businessId: Id<"businesses">;
    userId: Id<"users">;
    text: string;
    channel: "web" | Provider;
    tgUserId?: string;
    /** QA-T5: aviso sobre este post (no máximo um por pessoa a cada 6 h). */
    postId?: Id<"posts">;
    /** QA-T5: pedido de OK: só se o post ainda espera aprovação (aprovado/publicado no site = não manda). */
    pendingOnly?: boolean;
  },
): Promise<Id<"chatMessages"> | null> {
  const tenant = await membershipOf(ctx, userId, businessId);
  if (!tenant) return null;
  if (tgUserId && !(tenant.business.isDemo && (await addressesFor(ctx, "telegram", businessId, userId)).includes(tgUserId))) return null;
  const now = Date.now();
  let noticeKey: string | undefined;
  if (postId) {
    const post = await ctx.db.get(postId);
    if (!post || (pendingOnly && post.status !== "aprovacao")) return null;
    noticeKey = `${postId}:${pendingOnly ? "ok" : corta(text, 24)}`;
    if (await noticeAlreadySent(ctx, businessId, userId, noticeKey, now, tgUserId)) return null;
  }
  let thread = await activeThreadFor(ctx, businessId, userId, now, tgUserId);
  if (!thread) {
    // Mesma regra das perguntas: a conversa nova herda o resumo da anterior (o dono responde com contexto).
    const id = await openThread(ctx, { businessId, userId, title: "Avisos do Ravi", channel, now, tgUserId });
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
    ...(noticeKey ? { noticeKey } : {}),
  });
  await ctx.db.patch(thread._id, { updatedAt: now });
  return messageId;
}

/**
 * QA-T5: a mesma pessoa já recebeu este aviso nas últimas 6 h? Na demo a pessoa é a conta do Telegram
 * (pode estar vinculada a mais de uma sessão de convidado): procura em todas as conversas dela no negócio.
 */
async function noticeAlreadySent(
  ctx: MutationCtx,
  businessId: Id<"businesses">,
  userId: Id<"users">,
  key: string,
  now: number,
  tgUserId?: string,
): Promise<boolean> {
  const since = now - 6 * 3600000;
  const threads = (
    await ctx.db
      .query("chatThreads")
      .withIndex("by_business", (q) => q.eq("businessId", businessId).gte("updatedAt", since))
      .order("desc")
      .take(100)
  ).filter((t) => (tgUserId ? t.tgUserId === tgUserId : t.userId === userId && !t.tgUserId));
  for (const t of threads) {
    const recent = await ctx.db
      .query("chatMessages")
      .withIndex("by_thread", (q) => q.eq("threadId", t._id).gte("createdAt", since))
      .order("desc")
      .take(40);
    if (recent.some((m) => m.noticeKey === key)) return true;
  }
  return false;
}

export const channelValidator = v.union(v.literal("web"), v.literal("whatsapp"), v.literal("telegram"));

export const postNotice = internalMutation({
  args: {
    businessId: v.id("businesses"),
    userId: v.id("users"),
    text: v.string(),
    channel: channelValidator,
    tgUserId: v.optional(v.string()),
    postId: v.optional(v.id("posts")),
    pendingOnly: v.optional(v.boolean()),
  },
  handler: (ctx, args) => postNoticeHandler(ctx, args),
});

async function deliverNotice(
  ctx: ActionCtx,
  args: { businessId: Id<"businesses">; userId: Id<"users">; text: string; kind: NoticeKind; postId?: Id<"posts">; pendingOnly?: boolean },
): Promise<Provider | "template" | "email" | "nada"> {
  const target = await ctx.runQuery(internal.messaging.noticeTarget, { businessId: args.businessId, userId: args.userId });
  if (!target) return "nada";
  if (target.ravi) args = { ...args, text: raviText(args.text) };
  const base = {
    businessId: args.businessId,
    userId: args.userId,
    text: args.text,
    ...(args.postId ? { postId: args.postId } : {}),
    ...(args.pendingOnly ? { pendingOnly: true } : {}),
  };
  const pendingOnlyPostId = args.pendingOnly ? args.postId : undefined;
  if (target.fanout && telegramProvider.configured()) {
    // Demo: o texto (resumo, urgente, pedido de OK) vai para todos; a prévia do post, só para o primeiro
    // (o canal escolhido/o mais recente) — nada de mandar o mesmo vídeo para a equipe inteira.
    let first = true;
    for (const tgUserId of [...new Set(target.fanout)]) {
      const messageId = await ctx.runMutation(internal.messaging.postNotice, { ...base, channel: "telegram", tgUserId });
      if (!messageId) continue;
      await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, {
        messageId,
        ...(args.postId && first ? { previewPostId: args.postId } : {}),
        ...(pendingOnlyPostId ? { pendingOnlyPostId } : {}),
      });
      first = false;
    }
    return "telegram";
  }
  if (target.provider && target.to && providerOf(target.provider).configured() && target.inWindow) {
    const messageId = await ctx.runMutation(internal.messaging.postNotice, { ...base, channel: target.provider });
    if (messageId)
      await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, {
        messageId,
        ...(args.postId ? { previewPostId: args.postId } : {}),
        ...(pendingOnlyPostId ? { pendingOnlyPostId } : {}),
      });
    return target.provider;
  }
  // Fora da janela: fica registrado na conversa (aparece no app) e sai pelo template ou pelo e-mail.
  const recorded = await ctx.runMutation(internal.messaging.postNotice, { ...base, channel: "web" });
  if (!recorded && args.postId) return "nada"; // QA-T5: já avisado ou já resolvido
  const template = process.env.WHATSAPP_TEMPLATE_RESUMO?.trim();
  if (target.provider === "whatsapp" && target.to && whatsappProvider.configured() && template) {
    if (target.negocio) await ctx.runMutation(internal.qualNegocio.anotarAviso, { provider: "whatsapp", address: target.to, businessId: args.businessId });
    const res = await whatsappProvider.send(ctx, target.to, [
      { kind: "template", name: template, language: process.env.WHATSAPP_TEMPLATE_LANG?.trim() || "pt_BR", bodyText: target.negocio ? `${target.negocio}: ${args.text}` : args.text },
    ], target.negocio ? args.businessId : undefined);
    if (res.sent) return "template";
  }
  // Avaliação negativa já tem e-mail próprio (alerts.notify, com opt-in e horário silencioso).
  if (args.kind === "urgente" || !target.email) return "nada";
  const subject = args.kind === "resumo" ? `Resumo do dia · ${target.businessName}` : `Ravi · ${target.businessName}`;
  // M13: sem "toque no botão"/"me diga" (o e-mail não tem botão nem resposta) e com o link do app.
  const site = process.env.APP_URL || process.env.SITE_URL || "";
  const link = site ? emailNoticeLink(site, args.postId, target.ravi) : null;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.5;white-space:pre-wrap">${escapeHtml(
    emailNoticeText(toWhatsappText(args.text).replace(/\*/g, "")),
  )}</div>${
    link
      ? `<p style="margin-top:18px"><a href="${escapeHtml(link.href)}" style="background:#c2410c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none;font-family:system-ui,sans-serif">${link.label}</a></p>`
      : ""
  }`;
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

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Evento do negócio (publicado sozinho, resposta automática, post esperando OK) para quem deve saber. */
/**
 * P1: o post que o dono escolheu quando publicar saiu (ou travou): o aviso entra na conversa em que ele
 * escolheu e vai pelo mesmo canal (Telegram/WhatsApp), com o link do post (Instagram) ou da prévia (demo).
 */
export const notifyPublished = internalMutation({
  args: {
    postId: v.id("posts"),
    outcome: v.union(v.literal("publicado"), v.literal("falhou")),
    permalink: v.optional(v.string()),
    reason: v.optional(v.string()),
    // T9: nota do mesmo evento (ex.: a música caiu) vai neste aviso, não numa mensagem a mais.
    note: v.optional(v.string()),
  },
  handler: async (ctx, { postId, outcome, permalink, reason, note }): Promise<Id<"chatMessages"> | null> => {
    const post = await ctx.db.get(postId);
    const target = post?.ownerChoice;
    const thread = target?.threadId ? await ctx.db.get(target.threadId) : null;
    if (!post || !target || !thread?.userId || thread.businessId !== post.businessId) return null;
    let text: string;
    if (outcome === "falhou") {
      text = `⚠️ O post *“${post.title}”* não saiu: ${(reason ?? "erro na publicação").replace(/[.!]+$/, "")}. Ele continua agendado; me peça "publica agora" para tentar de novo ou veja em Posts.`;
    } else if (post.publishMode === "instagram") {
      text = `✅ Saiu no Instagram: *“${post.title}”*.${permalink ? `\nVeja o post: ${permalink}` : ""}`;
    } else {
      // Publicação simulada (sem Instagram conectado): o link mostra o post como ficou.
      const token = await previewToken(ctx, {
        businessId: post.businessId,
        userId: thread.userId,
        postId,
        ...(thread.tgUserId ? { telegramUserId: thread.tgUserId } : {}),
      });
      const site = (process.env.APP_URL || process.env.SITE_URL || "").replace(/\/+$/, "");
      text = `✅ Publicado: *“${post.title}”* (simulado: sem Instagram conectado).\nVeja como ficou: ${site}/previa/${token}`;
    }
    if (note) text = `${text}\n${note}`;
    const channel = target.channel ?? "web";
    const now = Date.now();
    const messageId = await ctx.db.insert("chatMessages", { threadId: thread._id, role: "assistant", content: text, status: "ok", createdAt: now, channel });
    await ctx.db.patch(thread._id, { updatedAt: now });
    if (isMessagingChannel(channel)) await ctx.scheduler.runAfter(0, internal.messaging.deliverReply, { messageId });
    return messageId;
  },
});

export const notifyEvent = internalAction({
  args: {
    businessId: v.id("businesses"),
    kind: v.union(v.literal("ok"), v.literal("auto")),
    text: v.string(),
    postId: v.optional(v.id("posts")),
  },
  handler: async (ctx, { businessId, kind, text, postId }): Promise<void> => {
    const users = await ctx.runQuery(internal.messaging.noticeRecipients, { businessId, kind });
    for (const userId of users) await deliverNotice(ctx, { businessId, userId, text, kind, postId });
  },
});

/** Recado do Ravi a uma pessoa, no canal dela (pedido de foto da rotina). */
export const notifyMember = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), text: v.string() },
  handler: async (ctx, { businessId, userId, text }): Promise<void> => {
    await deliverNotice(ctx, { businessId, userId, text, kind: "ok" });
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
    const reviews = await ctx.runQuery(internal.messaging.reviewsForNotice, { businessId, signalIds });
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
    const users = await ctx.runQuery(internal.messaging.noticeRecipients, { businessId, kind: "urgente" });
    for (const userId of users) await deliverNotice(ctx, { businessId, userId, text, kind: "urgente" });
  },
});

/** Pedido de OK: posts que a Nina deixou na fila fora do copiloto (ciclo, botão) — o copiloto já manda os dele. */
export const okRequests = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users"), postIds: v.array(v.id("posts")) },
  handler: async (ctx, { businessId, userId, postIds }): Promise<void> => {
    for (const postId of postIds.slice(0, 2)) {
      const p = await ctx.runQuery(internal.messaging.previewContext, { businessId, userId, postId });
      if (!p.ok || p.status !== "aprovacao") continue;
      await deliverNotice(ctx, {
        businessId,
        userId,
        kind: "ok",
        text: p.simple
          ? `Fiz um post para você: *“${p.title}”*. Olha como ficou.`
          : `📝 A Nina deixou um post esperando o seu OK: *“${p.title}”*. Veja a prévia e decida pelos botões.`,
        postId,
        pendingOnly: true,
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
    // A9: a nota é a mesma das telas (oficial do canal quando há leitura), não a média das guardadas.
    const stats = await signalStats(ctx, businessId);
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
      // M11: a mesma contagem da Hoje/Escuta ("precisa de você").
      negativesOpen: own.filter(needsYouSignal).length,
      followers: snapshot?.followers ?? null,
      // M12: sem os insights da conta liberados o alcance vem 0; a tela mostra "—" e o resumo omite.
      reach: snapshot?.accountInsightsOk ? snapshot.reach : null,
      rating: stats.headline?.rating ?? null,
    };
  },
});

export async function sendDigestTo(ctx: ActionCtx, args: { businessId: Id<"businesses">; userId: Id<"users"> }): Promise<void> {
  const data = await ctx.runQuery(internal.messaging.digestContext, args);
  if (!data) return;
  await deliverNotice(ctx, { ...args, text: digestText(data), kind: "resumo" });
}

/** Resumo diário (cron decide quem está na hora: scheduled.noticesTick). */
export const sendDigest = internalAction({
  args: { businessId: v.id("businesses"), userId: v.id("users") },
  handler: (ctx, args): Promise<void> => sendDigestTo(ctx, args),
});

// ---------------------------------------------------------------------------------------------
// QA-F1 · Post bloqueado pela trava anti-promessa: aviso só para quem pediu, uma vez, com as 3 saídas.
// ---------------------------------------------------------------------------------------------

/** Termos do bloqueio (o antigo só tinha o motivo: lê os termos entre aspas). */
const blockLabels = (block: Doc<"posts">["publishBlock"]): string[] =>
  block?.terms?.length ? [...new Set(block.terms.map((t) => t.label))] : [...(block?.reason ?? "").matchAll(/"([^"]{1,40})"/g)].map((m) => m[1]);

const blockCardOf = (post: Doc<"posts">, role: Tenant["role"]) => ({
  postId: post._id as string,
  title: post.title,
  reason: post.publishBlock?.reason ?? "",
  labels: blockLabels(post.publishBlock),
  promise: isPromiseBlocked(post),
  canOverride: can(role, "negocio_editar"),
  seen: shownKey(post),
});

/** null = não está bloqueado (segue o fluxo normal); [] = já avisado (silêncio); senão, o cartão. */
async function blockedTapMessages(
  ctx: MutationCtx,
  post: Doc<"posts">,
  tenant: Tenant,
  provider: Provider,
  address: string,
): Promise<OutMsg[] | null> {
  // A trava vem ANTES de aprovar: bloqueio vigente, ou o texto de agora seria bloqueado (regra + juiz em cache).
  if (post.status !== "aprovacao" || !(await ensurePromiseBlock(ctx, post))) return null;
  const fresh = (await ctx.db.get(post._id))!;
  // Negócio real: a pergunta é simples e se repete a cada toque (silêncio confundiria).
  if (!tenant.business.isDemo) return simpleBlockMessages(blockCardOf(fresh, tenant.role));
  if (!(await claimBlockNotice(ctx, fresh, `${provider}:${address}`))) return [];
  return blockCardMessages(blockCardOf(fresh, tenant.role), provider);
}

/**
 * QA-T4: a resposta do copiloto tentou aprovar/publicar e a trava barrou (ferramenta com erro): o cartão
 * do bloqueio (uma vez por post + motivo + conta), para o dono escolher pelos botões. null = não é o caso.
 */
/** QA-T4: tira os botões dos cartões velhos no Telegram (agendado de mutations: "cancela" por escrito). */
export const retireCards = internalAction({
  args: { refs: v.array(v.string()) },
  handler: async (ctx, { refs }): Promise<void> => {
    await providerOf("telegram").retire?.(ctx, refs);
  },
});

export const blockCardForReply = internalMutation({
  args: { messageId: v.id("chatMessages") },
  handler: async (ctx, { messageId }): Promise<OutMsg[] | null> => {
    const msg = await ctx.db.get(messageId);
    const thread = msg ? await ctx.db.get(msg.threadId) : null;
    if (!msg || !thread?.userId) return null;
    const call = (msg.toolCalls ?? []).find((c) => (c.name === "aprovar_post" || c.name === "publicar_agora") && c.status === "erro");
    if (!call) return null;
    const postId = ctx.db.normalizeId("posts", String((parseArgs(call.args ?? "") as { post_id?: unknown }).post_id ?? ""));
    const post = postId ? await ctx.db.get(postId) : null;
    const channel = channelOf(msg, thread);
    if (!post || post.businessId !== thread.businessId || !isMessagingChannel(channel)) return null;
    const tenant = await membershipOf(ctx, thread.userId, thread.businessId);
    const address = await addressFor(ctx, channel, thread.businessId, thread.userId, thread._id);
    if (!tenant || !address || !can(tenant.role, "conteudo_publicar")) return null;
    return blockedTapMessages(ctx, post, tenant, channel, address);
  },
});

export const blockActionFromChannel = internalMutation({
  args: {
    provider: providerValidator,
    address: v.string(),
    postId: v.string(),
    action: v.union(v.literal("oferta_post"), v.literal("reescrever_post"), v.literal("forcar_post"), v.literal("forcar_post_final")),
    seen: v.optional(v.string()),
  },
  handler: async (ctx, { provider, address, postId, action, seen }): Promise<OutMsg[]> => {
    const id = ctx.db.normalizeId("posts", postId);
    const post = id ? await ctx.db.get(id) : null;
    if (!post) throw new ConvexError("Post não encontrado.");
    const session = await sessionOf(ctx, provider, address);
    const tenant = await requireChannelTenant(
      ctx,
      provider,
      address,
      { businessId: post.businessId, userId: session?.businessId === post.businessId ? session.userId : undefined },
      "conteudo_publicar",
    );
    if (!visibleToViewer(post.createdByUserId, tenant.userId)) throw new ConvexError("Post não encontrado.");
    // "Sim, é verdade" cadastra a oferta e aprova: só vale para o texto que foi mostrado.
    if (action === "oferta_post" && post.status === "aprovacao" && changedSinceShown(post, seen)) return showAgain(ctx, post, tenant, provider, address);
    if (!tenant.business.isDemo) {
      // [Sim, é verdade] guarda o que ele confirmou e segue o mesmo caminho do [Pode]; [Não, tire isso] reescreve.
      let said = "";
      const out = await resolvePromiseBlockFor(ctx, post, tenant, blockActionOf(action), {
        who: `${provider}:${address}`,
        provider,
        address,
        release: async () => {
          said = await approveSimple(ctx, (await ctx.db.get(post._id))!, tenant, provider, address);
        },
      });
      if (said) return [{ kind: "text", text: said }];
      if (out.silent && post.status !== "aprovacao") return [{ kind: "text", text: simpleStatusText(post) }];
      if (blockActionOf(action) === "reescrever" && (out.ok || out.silent)) return [{ kind: "text", text: "Certo, vou tirar isso e já te mando de novo." }];
      if (out.confirm) return overrideConfirmMessages(blockCardOf(post, tenant.role), provider);
      return out.text ? [{ kind: "text", text: raviText(out.text) }] : [];
    }
    const out = await resolvePromiseBlockFor(ctx, post, tenant, blockActionOf(action), { who: `${provider}:${address}`, provider, address });
    if (out.silent) return [];
    if (out.confirm) return overrideConfirmMessages(blockCardOf(post, tenant.role), provider);
    return out.text ? [{ kind: "text", text: out.text }] : [];
  },
});

type BlockTarget = { who: string; userId: Id<"users">; role: Tenant["role"]; provider?: Provider; address?: string };

/**
 * Para quem vai o aviso do bloqueio: quem pediu a publicação, no canal em que pediu (Telegram/WhatsApp) ou
 * na conversa do app (web). Sem pedido registrado (publicação automática): quem aprova posts, cada um no
 * canal preferido — nunca para todos os vínculos da demo.
 */
export const blockNoticeTargets = internalQuery({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }) => {
    const post = await ctx.db.get(postId);
    if (!post?.publishBlock) return null;
    const business = await ctx.db.get(post.businessId);
    const req = post.publishRequest;
    const targets: BlockTarget[] = [];
    if (req?.provider && req.address) {
      const tenant = (await candidatesFor(ctx, req.provider, req.address)).find(
        (c) => c.businessId === post.businessId && (!req.userId || c.userId === req.userId),
      );
      if (tenant) targets.push({ who: `${req.provider}:${req.address}`, userId: tenant.userId, role: tenant.role, provider: req.provider, address: req.address });
    } else if (req?.userId) {
      const tenant = await membershipOf(ctx, req.userId, post.businessId);
      if (tenant) targets.push({ who: `web:${req.userId}`, userId: req.userId, role: tenant.role });
    } else {
      const members = await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", post.businessId))
        .take(50);
      for (const m of members) {
        if (!can(m.role, "conteudo_publicar") || !visibleToViewer(post.createdByUserId, m.userId)) continue;
        const best = await preferredChannel(ctx, post.businessId, m.userId);
        targets.push(
          best
            ? { who: `${best.provider}:${best.to}`, userId: m.userId, role: m.role, provider: best.provider, address: best.to }
            : { who: `web:${m.userId}`, userId: m.userId, role: m.role },
        );
      }
    }
    return { businessId: post.businessId, demo: Boolean(business?.isDemo), post, targets };
  },
});

export const notifyPublishBlock = internalAction({
  args: { postId: v.id("posts") },
  handler: async (ctx, { postId }): Promise<void> => {
    const data = await ctx.runQuery(internal.messaging.blockNoticeTargets, { postId });
    if (!data) return;
    for (const target of data.targets) {
      // Uma vez por post + motivo + pessoa (nova tentativa do mesmo bloqueio não repete o aviso).
      if (!(await ctx.runMutation(internal.posts.claimBlockNoticeInternal, { postId, who: target.who }))) continue;
      const card = blockCardOf(data.post, target.role);
      const msgs = data.demo ? blockCardMessages(card, target.provider ?? "telegram") : simpleBlockMessages(card);
      const body = msgs.map((m) => (m.kind === "buttons" ? m.body : m.kind === "text" ? m.text : "")).join("\n");
      await ctx.runMutation(internal.messaging.postNotice, {
        businessId: data.businessId,
        userId: target.userId,
        text: body,
        channel: target.provider ?? "web",
        ...(target.provider === "telegram" && data.demo && target.address ? { tgUserId: target.address } : {}),
      });
      if (target.provider && target.address && providerOf(target.provider).configured()) {
        const onde = { provider: target.provider, address: target.address, businessId: data.businessId };
        const negocio: string | null = await ctx.runQuery(internal.qualNegocio.nomeNoCanal, onde);
        if (negocio) await ctx.runMutation(internal.qualNegocio.anotarAviso, onde);
        await providerOf(target.provider).send(ctx, target.address, comNome(msgs, negocio), negocio ? data.businessId : undefined);
      }
    }
  },
});
