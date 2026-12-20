// Telegram vinculado a uma membership: UM helper para as duas regras.
// - Fora da demo: memberships.telegramUserId (um Telegram por membership, como sempre foi).
// - Demo (business.isDemo): a conta é compartilhada (todos entram como o mesmo usuário), então a
//   membership aceita vários Telegrams na tabela telegramLinks (até DEMO_TELEGRAM_LIMIT; o mais antigo
//   sai). Cada Telegram tem a própria sessão e a própria conversa (chatThreads.tgUserId).
// Na demo, userId NÃO identifica a pessoa: quem manda/confirma é sempre o tgUserId.
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { DEMO_LOGIN } from "../../lib/demo-login";
import { can } from "./permissions";
import { membershipOf, type Tenant } from "./tenancy";
import { phoneVariants } from "./whatsapp";

type DbCtx = { db: GenericDatabaseReader<DataModel> };

export const DEMO_TELEGRAM_LIMIT = 10;

type LinkLike = { telegramUserId: string; linkedAt: number };

/**
 * Telegrams que valem para a membership, o vínculo mais novo primeiro. Demo: os da tabela (mais o campo
 * antigo da membership, de antes desta regra, sem precisar de migração). Fora da demo: só o campo.
 */
export function resolveTelegrams(
  isDemo: boolean,
  membership: { telegramUserId?: string } | null,
  links: LinkLike[],
  limit = DEMO_TELEGRAM_LIMIT,
): string[] {
  if (!isDemo) return membership?.telegramUserId ? [membership.telegramUserId] : [];
  const ordered = [...links].sort((a, b) => b.linkedAt - a.linkedAt).map((l) => l.telegramUserId);
  if (membership?.telegramUserId) ordered.push(membership.telegramUserId);
  return [...new Set(ordered)].slice(0, limit);
}

/**
 * Novo vínculo na demo: o mesmo Telegram só renova a data (não ocupa duas vagas); passou do limite, saem
 * os mais antigos. Devolve o que gravar e o que apagar.
 */
export function planDemoLink<L extends LinkLike>(
  existing: L[],
  tgUserId: string,
  limit = DEMO_TELEGRAM_LIMIT,
): { refresh: L | null; evict: L[] } {
  const same = existing.filter((l) => l.telegramUserId === tgUserId);
  const refresh = same[0] ?? null;
  const others = existing.filter((l) => l.telegramUserId !== tgUserId).sort((a, b) => b.linkedAt - a.linkedAt);
  // Vagas: o novo (ou o renovado) ocupa uma; ficam os limit-1 outros mais novos.
  return { refresh, evict: [...same.slice(1), ...others.slice(limit - 1)] };
}

export type ConfirmOrigin = { userId: Id<"users"> | string; phone?: string; telegramUserId?: string } | undefined;
export type ConfirmCaller = {
  userId: Id<"users"> | string;
  channel: "web" | "whatsapp" | "telegram";
  phone?: string;
  telegramUserId?: string;
};

const samePhone = (a: string, b: string) => {
  const va = phoneVariants(a);
  return phoneVariants(b).some((x) => va.includes(x));
};

export const CONFIRM_NOT_FOUND = "Essa conversa não foi encontrada.";
export const CONFIRM_OTHER_PHONE = "Essa confirmação só vale do mesmo número que fez o pedido.";
export const CONFIRM_OTHER_TELEGRAM = "Essa confirmação só vale da mesma conta do Telegram que fez o pedido.";

/**
 * Quem confirma é quem pediu? Sempre: mesmo usuário; mesmo telefone/conta quando os dois lados têm.
 * Demo (usuário compartilhado, então o userId não prova nada): no Telegram, o pedido PRECISA ter vindo
 * desta mesma conta (e a conversa ser dela); um pedido feito pelo Telegram não se confirma pela web.
 */
export function confirmDenied(
  origin: ConfirmOrigin,
  caller: ConfirmCaller,
  opts: { demo: boolean; threadTgUserId?: string },
): string | null {
  if (origin && origin.userId !== caller.userId) return CONFIRM_NOT_FOUND;
  if (caller.phone && origin?.phone && !samePhone(caller.phone, origin.phone)) return CONFIRM_OTHER_PHONE;
  if (caller.telegramUserId && origin?.telegramUserId && caller.telegramUserId !== origin.telegramUserId) return CONFIRM_OTHER_TELEGRAM;
  if (!opts.demo) return null;
  if (caller.channel === "telegram") {
    if (!caller.telegramUserId || origin?.telegramUserId !== caller.telegramUserId) return CONFIRM_OTHER_TELEGRAM;
    if (opts.threadTgUserId !== undefined && opts.threadTgUserId !== caller.telegramUserId) return CONFIRM_OTHER_TELEGRAM;
  } else if (origin?.telegramUserId || opts.threadTgUserId !== undefined) {
    return CONFIRM_OTHER_TELEGRAM;
  }
  return null;
}

// ---------- Banco ----------

async function linksOf(ctx: DbCtx, membershipId: Id<"memberships">): Promise<Doc<"telegramLinks">[]> {
  return ctx.db
    .query("telegramLinks")
    .withIndex("by_membership", (q) => q.eq("membershipId", membershipId))
    .take(50);
}

/** Telegrams da membership (o vínculo mais novo primeiro), pela regra do negócio (demo ou não). */
export async function telegramsOfMembership(
  ctx: DbCtx,
  membership: Doc<"memberships"> | null,
  business?: Pick<Doc<"businesses">, "isDemo"> | null,
): Promise<string[]> {
  if (!membership) return [];
  const isDemo = Boolean((business === undefined ? await ctx.db.get(membership.businessId) : business)?.isDemo);
  return resolveTelegrams(isDemo, membership, isDemo ? await linksOf(ctx, membership._id) : []);
}

/** Telegrams do usuário no negócio. */
export async function telegramsOf(ctx: DbCtx, businessId: Id<"businesses">, userId: Id<"users">): Promise<string[]> {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  return telegramsOfMembership(ctx, membership);
}

/** O membro tem algum canal (telefone ou Telegram)? */
export async function hasAnyChannel(ctx: DbCtx, membership: Doc<"memberships">): Promise<boolean> {
  return Boolean(membership.phone) || (await telegramsOfMembership(ctx, membership)).length > 0;
}

/** Memberships ligadas a esta conta do Telegram (campo de sempre + vínculos da demo). */
export async function membershipsOfTelegram(ctx: DbCtx, tgUserId: string): Promise<Doc<"memberships">[]> {
  const rows = await ctx.db
    .query("memberships")
    .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", tgUserId))
    .take(20);
  const links = await ctx.db
    .query("telegramLinks")
    .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", tgUserId))
    .take(20);
  const seen = new Set(rows.map((m) => m._id as string));
  for (const l of links) {
    if (seen.has(l.membershipId)) continue;
    const m = await ctx.db.get(l.membershipId);
    if (!m) continue;
    // Vínculo da demo só vale enquanto o negócio for demo e o vínculo for desta mesma membership.
    const business = await ctx.db.get(m.businessId);
    if (!business?.isDemo || m.userId !== l.userId || m.businessId !== l.businessId) continue;
    seen.add(m._id);
    rows.push(m);
  }
  return rows;
}

type Vinculo = { membership: Doc<"memberships">; tenant: Tenant };

/** Vínculos da pessoa com negócio de verdade, conferidos agora (a demo nunca entra). */
async function realMemberships(ctx: MutationCtx | QueryCtx, userId: Id<"users">): Promise<Vinculo[]> {
  const rows = await ctx.db
    .query("memberships")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(50);
  const out: Vinculo[] = [];
  for (const membership of rows) {
    const tenant = await membershipOf(ctx, membership.userId, membership.businessId);
    if (tenant && !tenant.business.isDemo) out.push({ membership, tenant });
  }
  return out;
}

/**
 * Este Telegram é mesmo da pessoa? Sim se ela o ligou logada no app, ou se está no negócio de que é dona (o
 * telefone do dono só ele cadastra). Num negócio dos outros, o dono de lá digita o telefone dela: com isso
 * ele não pode chegar aos negócios dela.
 */
const isProven = (m: Doc<"memberships">) => Boolean(m.telegramUserId) && (m.role === "dono" || m.telegramProvado === m.telegramUserId);

/** Negócios do usuário sem Telegram nenhum (os já ligados, nesta conta ou em outra, ficam de fora). */
const withoutTelegram = (rows: Vinculo[]) => rows.filter(({ membership, tenant }) => !membership.telegramUserId && can(tenant.role, "copiloto_usar"));

/** Negócios da MESMA pessoa desta conta do Telegram que ainda não estão ligados. Só serve para oferecer. */
export async function ownUnlinked(ctx: MutationCtx | QueryCtx, tgUserId: string): Promise<Vinculo[]> {
  const linked = await ctx.db
    .query("memberships")
    .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", tgUserId))
    .take(20);
  const has = new Set(linked.map((m) => m.businessId));
  const out: Vinculo[] = [];
  for (const userId of new Set(linked.filter(isProven).map((m) => m.userId))) {
    const rows = await realMemberships(ctx, userId);
    // O vínculo que prova precisa valer agora (e não ser da demo).
    if (!rows.some(({ membership }) => membership.telegramUserId === tgUserId && isProven(membership))) continue;
    for (const r of withoutTelegram(rows)) {
      if (has.has(r.tenant.businessId)) continue;
      has.add(r.tenant.businessId);
      out.push(r);
    }
  }
  return out;
}

const linkProven = (ctx: MutationCtx, m: Doc<"memberships">, tgUserId: string) => ctx.db.patch(m._id, { telegramUserId: tgUserId, telegramProvado: tgUserId });

/** A pessoa tocou em "Sim": liga só este negócio, se ele ainda está entre os dela sem Telegram. */
export async function linkOwn(ctx: MutationCtx, tgUserId: string, businessId: Id<"businesses">): Promise<boolean> {
  const found = (await ownUnlinked(ctx, tgUserId)).find((x) => x.tenant.businessId === businessId);
  if (found) await linkProven(ctx, found.membership, tgUserId);
  return Boolean(found);
}

/** "Conectar Telegram" com o código: este negócio e os outros dela que estão sem Telegram. Devolve os nomes. */
export async function linkAllOwn(ctx: MutationCtx, membership: Doc<"memberships">, tgUserId: string): Promise<string[]> {
  await linkProven(ctx, membership, tgUserId);
  const others = withoutTelegram(await realMemberships(ctx, membership.userId));
  for (const { membership: m } of others) await linkProven(ctx, m, tgUserId);
  return others.map(({ tenant }) => tenant.business.name).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

/** O Telegram que a pessoa já usa em outro negócio dela. Nenhum, ou mais de um: null (aí é pelo código). */
export async function sameTelegram(ctx: MutationCtx | QueryCtx, userId: Id<"users">): Promise<string | null> {
  const used = new Set((await realMemberships(ctx, userId)).filter(({ membership }) => isProven(membership)).map(({ membership }) => membership.telegramUserId!));
  return used.size === 1 ? [...used][0] : null;
}

/** App: um toque liga este negócio ao Telegram que ela já usa. */
export async function linkSameTelegram(ctx: MutationCtx, membership: Doc<"memberships">): Promise<boolean> {
  const tg = membership.telegramUserId ? null : await sameTelegram(ctx, membership.userId);
  if (tg) await linkProven(ctx, membership, tg);
  return Boolean(tg);
}

/**
 * Demo: a membership principal, a da conta compartilhada (demo@bocaaboca.app, papel equipe). Todo Telegram
 * da demo age como essa mesma entidade, mesmo que o código tenha sido gerado numa sessão de convidado
 * (visitante anônimo legado), que não aprova nem publica. Null se a conta ainda não entrou na demo.
 */
export async function demoPrincipalMembership(ctx: DbCtx, businessId: Id<"businesses">): Promise<Doc<"memberships"> | null> {
  const users = await ctx.db
    .query("users")
    .withIndex("email", (q) => q.eq("email", DEMO_LOGIN.email))
    .take(5);
  for (const u of users) {
    const m = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", u._id))
      .unique();
    if (m) return m;
  }
  return null;
}

/** Demo: liga mais um Telegram à membership (sem derrubar os outros; acima do limite sai o mais antigo). */
export async function addDemoLink(ctx: MutationCtx, membership: Doc<"memberships">, tgUserId: string, now: number): Promise<void> {
  // Vínculo de antes desta regra (no campo): vira linha da tabela, como o mais antigo.
  if (membership.telegramUserId) {
    const legacy = membership.telegramUserId;
    await ctx.db.patch(membership._id, { telegramUserId: undefined });
    if (legacy !== tgUserId && !(await linksOf(ctx, membership._id)).some((l) => l.telegramUserId === legacy))
      await ctx.db.insert("telegramLinks", {
        membershipId: membership._id,
        businessId: membership.businessId,
        userId: membership.userId,
        telegramUserId: legacy,
        linkedAt: 0,
      });
  }
  const { refresh, evict } = planDemoLink(await linksOf(ctx, membership._id), tgUserId);
  for (const l of evict) await ctx.db.delete(l._id);
  if (refresh) await ctx.db.patch(refresh._id, { linkedAt: now });
  else
    await ctx.db.insert("telegramLinks", {
      membershipId: membership._id,
      businessId: membership.businessId,
      userId: membership.userId,
      telegramUserId: tgUserId,
      linkedAt: now,
    });
}

/**
 * Tira esta conta do Telegram das memberships (de todos, ou só das de `onlyUser`, ou de todos menos
 * `exceptUser`): o campo e os vínculos da demo. Devolve se sobrou algum vínculo da conta.
 */
export async function removeTelegram(
  ctx: MutationCtx,
  tgUserId: string,
  filter: { onlyUser?: Id<"users">; exceptUser?: Id<"users"> } = {},
): Promise<{ left: boolean }> {
  const hit = (userId: Id<"users">) =>
    (!filter.onlyUser || userId === filter.onlyUser) && (!filter.exceptUser || userId !== filter.exceptUser);
  let left = false;
  const rows = await ctx.db
    .query("memberships")
    .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", tgUserId))
    .take(50);
  for (const m of rows) {
    if (hit(m.userId)) await ctx.db.patch(m._id, { telegramUserId: undefined });
    else left = true;
  }
  const links = await ctx.db
    .query("telegramLinks")
    .withIndex("by_telegram_user", (q) => q.eq("telegramUserId", tgUserId))
    .take(50);
  for (const l of links) {
    if (hit(l.userId)) await ctx.db.delete(l._id);
    else left = true;
  }
  return { left };
}

/** Demo, "Desconectar todos": todos os Telegrams desta membership. Devolve as contas que saíram. */
export async function removeAllDemoLinks(ctx: MutationCtx, membership: Doc<"memberships">): Promise<string[]> {
  const out: string[] = [];
  for (const l of await linksOf(ctx, membership._id)) {
    out.push(l.telegramUserId);
    await ctx.db.delete(l._id);
  }
  if (membership.telegramUserId) {
    out.push(membership.telegramUserId);
    await ctx.db.patch(membership._id, { telegramUserId: undefined });
  }
  return [...new Set(out)];
}
