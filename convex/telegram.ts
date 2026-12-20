// Telegram: identidade (vínculo pelo app com código de uso único, ou pelo contato compartilhado), registro
// dos envios e o setup do webhook. O comportamento do copiloto é o MESMO do WhatsApp (convex/messaging).
//
// Identidade segura: o Telegram não entrega o telefone. A conta (from.id) só vira membro por
//  (a) /start <código> gerado em Ajustes (uso único, 15 min, ligado à membership + usuário; só o hash no
//      banco; até 5 tentativas erradas por conta em 10 min), ou
//  (b) contato compartilhado que é o PRÓPRIO número (contact.user_id === from.id) e bate com
//      memberships.phone (mesma normalização do WhatsApp).
// Papel e capacidade são reconferidos a cada passo (candidatesFor → membershipOf). /sair desvincula.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { ingestRows, preferredChannel } from "./messaging";
import {
  BOT_COMMANDS,
  botUsername,
  deepLink,
  GROUP_NOTICE,
  hashLinkCode,
  LINK_ATTEMPTS,
  LINK_CODE_TTL_MS,
  linkCodeUsable,
  newLinkCode,
  TELEGRAM_API,
  telegramConfig,
} from "./lib/messaging/telegram";
import {
  addDemoLink,
  DEMO_TELEGRAM_LIMIT,
  demoPrincipalMembership,
  linkAllOwn,
  linkSameTelegram,
  planDemoLink,
  removeAllDemoLinks,
  removeTelegram,
  sameTelegram,
  telegramsOfMembership,
} from "./lib/telegramLinks";
import { tenantMutation, tenantQuery, membershipOf } from "./lib/tenancy";
import { phoneVariants } from "./lib/whatsapp";

const eventValidator = v.object({
  updateId: v.string(),
  tgUserId: v.string(),
  kind: v.string(),
  payload: v.string(),
});

/** Webhook (convex/telegramHttp) → mesma ingestão do WhatsApp: idempotência por update_id, rate limit, fila. */
export const ingest = internalMutation({
  args: { events: v.array(eventValidator) },
  handler: async (ctx, { events }) => {
    const out = await ingestRows(
      ctx,
      "telegram",
      events.map((e) => ({ key: e.updateId, address: e.tgUserId, type: e.kind, payload: e.payload })),
    );
    // Escreveu de novo: não está mais bloqueado (a resposta e os avisos voltam a ir).
    for (const e of events) await setBlocked(ctx, e.tgUserId, false);
    return out;
  },
});

async function setBlocked(ctx: MutationCtx, tgUserId: string, blocked: boolean): Promise<void> {
  const session = await ctx.db
    .query("telegramSessions")
    .withIndex("by_user", (q) => q.eq("tgUserId", tgUserId))
    .unique();
  if (blocked) {
    if (session && !session.blockedAt) await ctx.db.patch(session._id, { blockedAt: Date.now() });
    else if (!session) await ctx.db.insert("telegramSessions", { tgUserId, lastInboundAt: 0, blockedAt: Date.now() });
  } else if (session?.blockedAt) await ctx.db.patch(session._id, { blockedAt: undefined });
}

/**
 * my_chat_member (webhook): bloqueio/desbloqueio no privado marca a conta; o bot posto num GRUPO avisa
 * uma vez que só conversa no privado e sai (nada do negócio vai para o grupo). Idempotente pelo update_id.
 */
export const memberUpdate = internalMutation({
  args: {
    updateId: v.string(),
    kind: v.union(v.literal("blocked"), v.literal("unblocked"), v.literal("group_added")),
    tgUserId: v.optional(v.string()),
    chatId: v.optional(v.string()),
  },
  handler: async (ctx, { updateId, kind, tgUserId, chatId }): Promise<boolean> => {
    const dup = await ctx.db
      .query("telegramInbound")
      .withIndex("by_update", (q) => q.eq("updateId", updateId))
      .first();
    if (dup) return false;
    const who = tgUserId ?? chatId ?? "";
    await ctx.db.insert("telegramInbound", { updateId, tgUserId: who, kind: `my_chat_member:${kind}`, status: "processada", at: Date.now() });
    if (kind === "group_added") {
      if (chatId) await ctx.scheduler.runAfter(0, internal.telegram.leaveGroup, { chatId });
    } else if (tgUserId) await setBlocked(ctx, tgUserId, kind === "blocked");
    return true;
  },
});

/** Bot num grupo: uma mensagem fixa (nenhum dado do negócio) e sai. */
export const leaveGroup = internalAction({
  args: { chatId: v.string() },
  handler: async (_ctx, { chatId }): Promise<void> => {
    const cfg = telegramConfig();
    if (!cfg) return;
    const call = (method: string, body: Record<string, unknown>) =>
      fetch(`${TELEGRAM_API}/bot${cfg.token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      }).catch(() => undefined);
    await call("sendMessage", { chat_id: chatId, text: GROUP_NOTICE });
    await call("leaveChat", { chat_id: chatId });
  },
});

export const logOutbound = internalMutation({
  args: {
    rows: v.array(
      v.object({
        tgUserId: v.string(),
        kind: v.string(),
        status: v.union(v.literal("enviada"), v.literal("erro"), v.literal("desligado")),
        preview: v.string(),
        messageId: v.optional(v.string()),
        error: v.optional(v.string()),
        cardRef: v.optional(v.string()),
        keepLinks: v.optional(v.string()),
        businessId: v.optional(v.id("businesses")),
      }),
    ),
    /** O envio levou 403 (bot bloqueado): marca a conta para os avisos pararem. */
    blocked: v.optional(v.boolean()),
  },
  handler: async (ctx, { rows, blocked }): Promise<void> => {
    const at = Date.now();
    for (const row of rows) await ctx.db.insert("telegramOutbound", { ...row, at });
    if (blocked && rows[0]) await setBlocked(ctx, rows[0].tgUserId, true);
  },
});

// QA-T4: cartões ainda com botões (para tirar os botões quando o cartão fica velho).
export const liveCards = internalQuery({
  args: { refs: v.array(v.string()) },
  handler: async (ctx, { refs }) => {
    const out: Array<{ id: Id<"telegramOutbound">; tgUserId: string; messageId: string; keepLinks?: string }> = [];
    for (const ref of refs.slice(0, 10)) {
      const rows = await ctx.db
        .query("telegramOutbound")
        .withIndex("by_card", (q) => q.eq("cardRef", ref))
        .take(20);
      for (const r of rows) if (r.status === "enviada" && r.messageId && !r.retiredAt) out.push({ id: r._id, tgUserId: r.tgUserId, messageId: r.messageId, ...(r.keepLinks ? { keepLinks: r.keepLinks } : {}) });
    }
    return out;
  },
});

export const markRetired = internalMutation({
  args: { ids: v.array(v.id("telegramOutbound")) },
  handler: async (ctx, { ids }) => {
    const at = Date.now();
    for (const id of ids) await ctx.db.patch(id, { retiredAt: at });
  },
});

// ---------- Vínculo ----------

async function sessionOf(ctx: MutationCtx, tgUserId: string): Promise<Doc<"telegramSessions">> {
  const found = await ctx.db
    .query("telegramSessions")
    .withIndex("by_user", (q) => q.eq("tgUserId", tgUserId))
    .unique();
  if (found) return found;
  const id = await ctx.db.insert("telegramSessions", { tgUserId, lastInboundAt: Date.now() });
  return (await ctx.db.get(id))!;
}

type LinkResult = { ok: true; names: string[]; demo?: boolean } | { ok: false; reason: "invalido" | "limite" };

/** Conta tentativa errada (e diz se passou do limite). */
async function bumpAttempts(ctx: MutationCtx, session: Doc<"telegramSessions">, now: number): Promise<LinkResult> {
  const inWindow = session.linkAttemptsAt !== undefined && now - session.linkAttemptsAt < LINK_ATTEMPTS.windowMs;
  const attempts = (inWindow ? (session.linkAttempts ?? 0) : 0) + 1;
  await ctx.db.patch(session._id, { linkAttempts: attempts, linkAttemptsAt: inWindow ? session.linkAttemptsAt : now });
  return { ok: false, reason: attempts > LINK_ATTEMPTS.max ? "limite" : "invalido" };
}

const overLimit = (session: Doc<"telegramSessions">, now: number) =>
  session.linkAttemptsAt !== undefined &&
  now - session.linkAttemptsAt < LINK_ATTEMPTS.windowMs &&
  (session.linkAttempts ?? 0) >= LINK_ATTEMPTS.max;

/** /start com formato de código inválido: conta como tentativa errada. */
export const failLinkAttempt = internalMutation({
  args: { tgUserId: v.string() },
  handler: async (ctx, { tgUserId }): Promise<LinkResult> => {
    const session = await sessionOf(ctx, tgUserId);
    const now = Date.now();
    if (overLimit(session, now)) return { ok: false, reason: "limite" };
    return bumpAttempts(ctx, session, now);
  },
});

/**
 * /start <código>: consome o código (uma vez, dentro de 15 min) e liga a conta à membership de quem o
 * gerou. Uma conta do Telegram é de UMA pessoa: vínculos dela com memberships de outro usuário caem.
 * Demo: a membership compartilhada ganha MAIS um Telegram (os outros continuam; até 10, sai o mais antigo).
 * Fora da demo: o novo substitui o anterior (um Telegram por membership), e os outros negócios da mesma
 * pessoa que estão sem Telegram entram junto (os já ligados em outra conta ficam como estão).
 */
export const linkByCode = internalMutation({
  args: { tgUserId: v.string(), codeHash: v.string() },
  handler: async (ctx, { tgUserId, codeHash }): Promise<LinkResult> => {
    const session = await sessionOf(ctx, tgUserId);
    const now = Date.now();
    if (overLimit(session, now)) return { ok: false, reason: "limite" };
    const row = await ctx.db
      .query("telegramLinkCodes")
      .withIndex("by_hash", (q) => q.eq("codeHash", codeHash))
      .unique();
    if (!row || !linkCodeUsable(row, now)) return bumpAttempts(ctx, session, now);
    await ctx.db.patch(row._id, { usedAt: now });
    const source = await ctx.db.get(row.membershipId);
    const sourceTenant = source ? await membershipOf(ctx, row.userId, row.businessId) : null;
    if (!source || !sourceTenant || source.userId !== row.userId || source.businessId !== row.businessId)
      return bumpAttempts(ctx, session, now);
    // Demo: o Telegram age sempre como a conta compartilhada (papel equipe), nunca como o convidado que
    // gerou o código. Sem a conta principal na demo, fica a membership do código (como antes).
    const principal = sourceTenant.business.isDemo ? await demoPrincipalMembership(ctx, row.businessId) : null;
    const principalTenant = principal ? await membershipOf(ctx, principal.userId, principal.businessId) : null;
    const membership = principal && principalTenant ? principal : source;
    const tenant = principal && principalTenant ? principalTenant : sourceTenant;
    await removeTelegram(ctx, tgUserId, { exceptUser: membership.userId });
    let outros: string[] = [];
    if (tenant.business.isDemo) await addDemoLink(ctx, membership, tgUserId, now);
    else outros = await linkAllOwn(ctx, membership, tgUserId);
    await ctx.db.patch(session._id, {
      businessId: tenant.businessId,
      userId: tenant.userId,
      // Acabou de conectar este: é dele que a conversa fala.
      assuntoAt: now,
      trocaCitadaAt: undefined,
      threadId: undefined,
      pendingInboundId: undefined,
      linkAttempts: undefined,
      linkAttemptsAt: undefined,
      unknownNoticeAt: undefined,
    });
    return { ok: true, names: [tenant.business.name, ...outros], ...(tenant.business.isDemo ? { demo: true } : {}) };
  },
});

/**
 * Contato compartilhado (já conferido: é o número da própria conta). Liga a conta a TODAS as memberships
 * com esse telefone, como o WhatsApp reconhece o número. Nenhuma: null (mensagem fixa de "não reconhecido").
 */
export const linkByPhone = internalMutation({
  args: { tgUserId: v.string(), phone: v.string() },
  handler: async (ctx, { tgUserId, phone }): Promise<string[] | null> => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const variant of phoneVariants(phone)) {
      const rows = await ctx.db
        .query("memberships")
        .withIndex("by_phone", (q) => q.eq("phone", variant))
        .take(20);
      for (const m of rows) {
        if (seen.has(m._id)) continue;
        seen.add(m._id);
        const tenant = await membershipOf(ctx, m.userId, m.businessId);
        // Demo: só pelo código de Ajustes (cada visitante é um usuário; nada de um telefone valer por vários).
        if (!tenant || tenant.business.isDemo) continue;
        await ctx.db.patch(m._id, { telegramUserId: tgUserId });
        names.push(tenant.business.name);
      }
    }
    if (!names.length) return null;
    const session = await sessionOf(ctx, tgUserId);
    await ctx.db.patch(session._id, { businessId: undefined, userId: undefined, threadId: undefined, unknownNoticeAt: undefined });
    return [...new Set(names)].sort((a, b) => a.localeCompare(b, "pt-BR"));
  },
});

async function unlinkAll(ctx: MutationCtx, tgUserId: string, onlyUser?: Id<"users">): Promise<void> {
  const { left } = await removeTelegram(ctx, tgUserId, { onlyUser });
  if (!left) {
    const session = await ctx.db
      .query("telegramSessions")
      .withIndex("by_user", (q) => q.eq("tgUserId", tgUserId))
      .unique();
    if (session) await ctx.db.delete(session._id);
  }
}

/** /sair: a conta deixa de ser reconhecida em todos os negócios (na demo, sai só ESTE Telegram). */
export const unlinkAccount = internalMutation({
  args: { tgUserId: v.string() },
  handler: (ctx, { tgUserId }) => unlinkAll(ctx, tgUserId),
});

/**
 * Migração (idempotente; rodar uma vez pós-deploy, `dryRun: true` só conta): vínculos de Telegram da demo
 * feitos numa sessão de convidado passam para a membership principal (conta compartilhada, papel equipe),
 * mantendo a data do vínculo; as sessões dessas contas passam a agir como a conta principal (a conversa
 * recomeça, já que a antiga é do convidado). Acima do limite saem os vínculos mais antigos.
 */
export const migrateDemoGuestLinks = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, { dryRun }) => {
    const report = { moved: 0, merged: 0, sessions: 0, evicted: 0, semPrincipal: 0 };
    const demos = (await ctx.db.query("businesses").collect()).filter((b) => b.isDemo);
    for (const business of demos) {
      const principal = await demoPrincipalMembership(ctx, business._id);
      const members = await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", business._id))
        .collect();
      // Contas do Telegram que estão em memberships que não são a principal (tabela + campo antigo).
      const moving = new Map<string, number>();
      for (const m of members) {
        if (principal && m._id === principal._id) continue;
        if (m.telegramUserId) {
          if (!moving.has(m.telegramUserId)) moving.set(m.telegramUserId, 0);
          if (principal && !dryRun) await ctx.db.patch(m._id, { telegramUserId: undefined });
        }
        const links = await ctx.db
          .query("telegramLinks")
          .withIndex("by_membership", (q) => q.eq("membershipId", m._id))
          .collect();
        for (const l of links) {
          moving.set(l.telegramUserId, Math.max(moving.get(l.telegramUserId) ?? 0, l.linkedAt));
          if (principal && !dryRun) await ctx.db.delete(l._id);
        }
      }
      if (!moving.size) continue;
      if (!principal) {
        report.semPrincipal += moving.size;
        continue;
      }
      const existing = await ctx.db
        .query("telegramLinks")
        .withIndex("by_membership", (q) => q.eq("membershipId", principal._id))
        .collect();
      const have = new Map(existing.map((l) => [l.telegramUserId, l]));
      if (principal.telegramUserId && !have.has(principal.telegramUserId)) moving.set(principal.telegramUserId, 0);
      for (const [tg, linkedAt] of moving) {
        const same = have.get(tg);
        if (same) {
          report.merged++;
          if (!dryRun && linkedAt > same.linkedAt) await ctx.db.patch(same._id, { linkedAt });
        } else {
          report.moved++;
          if (!dryRun)
            await ctx.db.insert("telegramLinks", {
              membershipId: principal._id,
              businessId: business._id,
              userId: principal.userId,
              telegramUserId: tg,
              linkedAt,
            });
        }
        const session = await ctx.db
          .query("telegramSessions")
          .withIndex("by_user", (q) => q.eq("tgUserId", tg))
          .unique();
        if (session && session.userId !== principal.userId && (!session.businessId || session.businessId === business._id)) {
          report.sessions++;
          if (!dryRun)
            await ctx.db.patch(session._id, {
              businessId: business._id,
              userId: principal.userId,
              threadId: undefined,
              pendingInboundId: undefined,
            });
        }
      }
      if (dryRun) continue;
      if (principal.telegramUserId) await ctx.db.patch(principal._id, { telegramUserId: undefined });
      // Limite de Telegrams da demo: os mais antigos saem (mesma regra do vínculo novo).
      const all = await ctx.db
        .query("telegramLinks")
        .withIndex("by_membership", (q) => q.eq("membershipId", principal._id))
        .collect();
      const newest = [...all].sort((a, b) => b.linkedAt - a.linkedAt)[0];
      if (newest) {
        const { evict } = planDemoLink(all, newest.telegramUserId, DEMO_TELEGRAM_LIMIT);
        for (const l of evict) await ctx.db.delete(l._id);
        report.evicted += evict.length;
      }
    }
    return report;
  },
});

// ---------- Ajustes (app) ----------

/** Estado do Telegram do usuário neste negócio (e do canal dos avisos). */
export const linkStatus = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    const prefs = await ctx.db
      .query("ownerPrefs")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    const effective = await preferredChannel(ctx, businessId, ctx.tenant.userId);
    const telegrams = await telegramsOfMembership(ctx, membership, ctx.tenant.business);
    const demo = Boolean(ctx.tenant.business.isDemo);
    return {
      configured: telegramConfig() !== null && botUsername(process.env.TELEGRAM_BOT_USERNAME) !== null,
      botUsername: botUsername(process.env.TELEGRAM_BOT_USERNAME),
      linked: telegrams.length > 0,
      // Demo: quantas pessoas estão no bot pela conta compartilhada (só o número, nunca ids).
      demo,
      linkedCount: telegrams.length,
      // Já usa um Telegram em outro negócio dela: aqui basta um toque.
      canReuse: !demo && telegrams.length === 0 && (await sameTelegram(ctx, ctx.tenant.userId)) !== null,
      canUnlink: !demo || ctx.tenant.role === "dono",
      hasWhatsapp: Boolean(membership?.phone),
      noticeChannel: prefs?.noticeChannel ?? null,
      effectiveChannel: effective?.provider ?? null,
    };
  },
});

/**
 * "Conectar Telegram": código de uso único (15 min) ligado a esta membership e a este usuário, e o deep
 * link t.me/<bot>?start=<código>. Gerar um novo invalida o anterior; até 5 por 15 min.
 * Demo: a membership é compartilhada (várias pessoas gerando ao mesmo tempo), então um código novo NÃO
 * invalida o de outra pessoa; o teto sobe para 2× o limite de Telegrams. Uso único e 15 min continuam.
 */
export const createLinkCode = tenantMutation({
  perm: "copiloto_usar",
  args: {},
  handler: async (ctx, { businessId }): Promise<{ link: string; expiresAt: number }> => {
    const username = botUsername(process.env.TELEGRAM_BOT_USERNAME);
    if (!username || !telegramConfig()) throw new ConvexError("O Telegram ainda não está configurado neste ambiente.");
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    if (!membership) throw new ConvexError("Sem acesso a este negócio.");
    const now = Date.now();
    const recent = await ctx.db
      .query("telegramLinkCodes")
      .withIndex("by_membership", (q) => q.eq("membershipId", membership._id).gte("createdAt", now - LINK_CODE_TTL_MS))
      .collect();
    const demo = Boolean(ctx.tenant.business.isDemo);
    if (recent.length >= (demo ? 2 * DEMO_TELEGRAM_LIMIT : 5)) throw new ConvexError("Muitos códigos em pouco tempo. Espere uns minutos.");
    if (!demo) for (const r of recent) if (r.usedAt === undefined) await ctx.db.patch(r._id, { usedAt: now });
    const code = newLinkCode();
    const expiresAt = now + LINK_CODE_TTL_MS;
    await ctx.db.insert("telegramLinkCodes", {
      codeHash: hashLinkCode(code),
      businessId,
      userId: ctx.tenant.userId,
      membershipId: membership._id,
      expiresAt,
      createdAt: now,
    });
    return { link: deepLink(username, code), expiresAt };
  },
});

/** "Usar o Telegram que já conectei": liga este negócio à conta que a pessoa já usa em outro negócio dela. */
export const reuseTelegram = tenantMutation({
  perm: "copiloto_usar",
  args: {},
  handler: async (ctx, { businessId }): Promise<void> => {
    if (ctx.tenant.business.isDemo) throw new ConvexError("Na demo, conecte pelo código.");
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    if (!membership) throw new ConvexError("Sem acesso a este negócio.");
    if (membership.telegramUserId) return;
    if (!(await linkSameTelegram(ctx, membership))) throw new ConvexError("Não achei o seu Telegram. Toque em Conectar Telegram.");
  },
});

/**
 * Desconecta o Telegram do usuário (em todos os negócios dele; outras pessoas não são afetadas).
 * Demo: o app não sabe qual dos Telegrams é "o seu", então aqui só existe "Desconectar todos", e só para
 * o dono; cada pessoa sai sozinha mandando /sair no bot.
 */
export const unlink = tenantMutation({
  perm: "copiloto_usar",
  args: {},
  handler: async (ctx, { businessId }): Promise<void> => {
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", ctx.tenant.userId))
      .unique();
    if (!membership) return;
    if (ctx.tenant.business.isDemo) {
      if (ctx.tenant.role !== "dono") throw new ConvexError("Na demo, mande /sair no próprio Telegram para desconectar só ele.");
      for (const tg of await removeAllDemoLinks(ctx, membership)) await unlinkAll(ctx, tg, ctx.tenant.userId);
      return;
    }
    if (membership.telegramUserId) await unlinkAll(ctx, membership.telegramUserId, ctx.tenant.userId);
  },
});

// ---------- Setup ----------

/**
 * `npx convex run telegram:setupWebhook`: registra o webhook com as envs (TELEGRAM_BOT_TOKEN,
 * TELEGRAM_WEBHOOK_SECRET) em <CONVEX_SITE_URL>/telegram/webhook (message, callback_query e my_chat_member)
 * e o menu de comandos (setMyCommands: /start, /ajuda, /sair).
 * Devolve só o resultado (nunca o token nem o segredo).
 */
export const setupWebhook = internalAction({
  args: {},
  handler: async (): Promise<{ ok: boolean; url: string; commands: boolean; description?: string }> => {
    const cfg = telegramConfig();
    if (!cfg) throw new Error("Defina TELEGRAM_BOT_TOKEN e TELEGRAM_WEBHOOK_SECRET (A-Z, a-z, 0-9, _ e -) no Convex.");
    const site = (process.env.CONVEX_SITE_URL ?? "").replace(/\/+$/, "");
    if (!/^https:\/\//.test(site)) throw new Error("CONVEX_SITE_URL ausente ou sem https.");
    const url = `${site}/telegram/webhook`;
    const res = await fetch(`${TELEGRAM_API}/bot${cfg.token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        secret_token: cfg.secret,
        // my_chat_member: bloqueio/desbloqueio no privado e o bot posto num grupo (sai na hora).
        allowed_updates: ["message", "callback_query", "my_chat_member"],
        drop_pending_updates: true,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const out = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    const description = out.description?.split(cfg.token).join("<token>").split(cfg.secret).join("<segredo>");
    // Menu de comandos (o "/" do app do Telegram): só nos chats privados, onde o bot conversa.
    const menu = await fetch(`${TELEGRAM_API}/bot${cfg.token}/setMyCommands`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commands: BOT_COMMANDS, scope: { type: "all_private_chats" } }),
      signal: AbortSignal.timeout(20000),
    })
      .then((r) => r.json() as Promise<{ ok?: boolean }>)
      .catch(() => ({ ok: false }));
    return { ok: Boolean(out.ok), url, commands: Boolean(menu.ok), ...(description ? { description } : {}) };
  },
});
