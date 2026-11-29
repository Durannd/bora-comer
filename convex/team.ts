// Equipe do negócio: membros, papéis, WhatsApp de cada um e convites por e-mail.
// Quem gerencia: capacidade membros_gerir (só o dono). Cada membro edita o PRÓPRIO WhatsApp.
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { ASSIGNABLE_ROLES, normalizePhone, type Role } from "./lib/permissions";
import { isDemoUser, tenantMutation, tenantQuery } from "./lib/tenancy";
import { roleValidator } from "./schema";

const MAX_MEMBERS = 30;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const cleanEmail = (e: string) => e.trim().toLowerCase();

function assignable(role: Role): void {
  if (!ASSIGNABLE_ROLES.includes(role)) throw new ConvexError("Papel inválido para convite.");
}

/** Telefone opcional: vazio limpa; inválido recusa; já usado por OUTRA pessoa recusa (o WhatsApp identifica pelo número). */
/** "+4917659803977" → "+49 ••••••• 77": mostra que existe sem expor o número. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.length < 6 ? "cadastrado" : `+${digits.slice(0, 2)} ${"•".repeat(Math.max(3, digits.length - 4))} ${digits.slice(-2)}`;
}

async function phoneFor(ctx: MutationCtx, raw: string | undefined, userId?: Id<"users">): Promise<string | undefined> {
  if (raw === undefined || !raw.trim()) return undefined;
  const phone = normalizePhone(raw);
  if (!phone) throw new ConvexError("WhatsApp inválido. Use DDD + número, ex.: (41) 99999-0000.");
  const others = await ctx.db
    .query("memberships")
    .withIndex("by_phone", (q) => q.eq("phone", phone))
    .collect();
  if (others.some((m) => m.userId !== userId)) throw new ConvexError("Este WhatsApp já está cadastrado para outra pessoa.");
  return phone;
}

/** Membros e convites pendentes. Telefones e e-mails só aparecem para quem gerencia a equipe (e o próprio). */
export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const manager = ctx.tenant.role === "dono";
    // Demo compartilhada: todos os visitantes entram na mesma conta; o WhatsApp dela é de uma pessoa real.
    const isDemo = Boolean((await ctx.db.get(businessId))?.isDemo);
    const rows = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", businessId))
      .take(MAX_MEMBERS * 2);
    const members = await Promise.all(
      rows
        .filter((m) => m.role !== "convidado")
        .map(async (m) => {
          const user = await ctx.db.get(m.userId);
          const self = m.userId === ctx.tenant.userId;
          return {
            membershipId: m._id,
            role: m.role,
            self,
            name: user?.name ?? null,
            email: manager || self ? (user?.email ?? null) : null,
            phone: isDemo ? (m.phone ? maskPhone(m.phone) : null) : manager || self ? (m.phone ?? null) : m.phone ? "cadastrado" : null,
            since: m.createdAt,
          };
        }),
    );
    const invites = manager
      ? (
          await ctx.db
            .query("invites")
            .withIndex("by_business", (q) => q.eq("businessId", businessId))
            .take(MAX_MEMBERS)
        )
          .filter((i) => !i.acceptedAt)
          .map((i) => ({ inviteId: i._id, email: i.email, role: i.role, phone: i.phone ?? null, createdAt: i.createdAt }))
      : [];
    return { members, invites, canManage: manager, myRole: ctx.tenant.role };
  },
});

export const invite = tenantMutation({
  perm: "membros_gerir",
  args: { email: v.string(), role: roleValidator, phone: v.optional(v.string()) },
  handler: async (ctx, { email, role, phone }) => inviteMember(ctx, ctx.tenant, { email, role, phone }),
});

/** Convite (tela Equipe e copiloto): já membro → atualiza papel; conta existente → entra; senão, convite pendente. */
export async function inviteMember(
  ctx: MutationCtx,
  tenant: { businessId: Id<"businesses">; userId: Id<"users">; business: Doc<"businesses"> },
  { email, role, phone }: { email: string; role: Role; phone?: string },
): Promise<{ status: "atualizado" | "adicionado" | "convidado" }> {
  {
    const businessId = tenant.businessId;
    if (tenant.business.isDemo) throw new ConvexError("A demo não recebe convites.");
    assignable(role);
    const clean = cleanEmail(email);
    if (!EMAIL.test(clean)) throw new ConvexError("E-mail inválido.");
    const count = (
      await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", businessId))
        .take(MAX_MEMBERS + 1)
    ).length;
    if (count >= MAX_MEMBERS) throw new ConvexError(`No máximo ${MAX_MEMBERS} pessoas por negócio.`);
    const normalizedPhone = await phoneFor(ctx, phone);
    // Já é membro? Só atualiza o papel.
    const existingUser = await ctx.db
      .query("users")
      .withIndex("email", (q) => q.eq("email", clean))
      .first();
    if (existingUser && !isDemoUser(existingUser)) {
      const member = await ctx.db
        .query("memberships")
        .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", existingUser._id))
        .unique();
      if (member?.role === "dono") throw new ConvexError("Essa pessoa já é dona do negócio.");
      if (member) {
        await ctx.db.patch(member._id, { role, ...(normalizedPhone && { phone: normalizedPhone }) });
        return { status: "atualizado" as const };
      }
      await ctx.db.insert("memberships", {
        userId: existingUser._id,
        businessId,
        role,
        createdAt: Date.now(),
        ...(normalizedPhone && { phone: await phoneFor(ctx, normalizedPhone, existingUser._id) }),
      });
      return { status: "adicionado" as const };
    }
    const pending = await ctx.db
      .query("invites")
      .withIndex("by_email", (q) => q.eq("email", clean))
      .collect();
    const same = pending.find((i) => i.businessId === businessId && !i.acceptedAt);
    if (same) await ctx.db.patch(same._id, { role, phone: normalizedPhone });
    else
      await ctx.db.insert("invites", {
        businessId,
        email: clean,
        role,
        phone: normalizedPhone,
        invitedBy: tenant.userId,
        createdAt: Date.now(),
      });
    return { status: "convidado" as const };
  }
}

export const cancelInvite = tenantMutation({
  perm: "membros_gerir",
  args: { inviteId: v.id("invites") },
  handler: async (ctx, { businessId, inviteId }) => {
    const inv = await ctx.db.get(inviteId);
    if (!inv || inv.businessId !== businessId) throw new ConvexError("Convite não encontrado.");
    await ctx.db.delete(inviteId);
  },
});

async function memberOf(ctx: MutationCtx, businessId: Id<"businesses">, membershipId: Id<"memberships">): Promise<Doc<"memberships">> {
  const m = await ctx.db.get(membershipId);
  if (!m || m.businessId !== businessId) throw new ConvexError("Pessoa não encontrada.");
  return m;
}

export const setRole = tenantMutation({
  perm: "membros_gerir",
  args: { membershipId: v.id("memberships"), role: roleValidator },
  handler: async (ctx, { businessId, membershipId, role }) => {
    assignable(role);
    const m = await memberOf(ctx, businessId, membershipId);
    if (m.role === "dono") throw new ConvexError("O papel do dono não muda por aqui.");
    await ctx.db.patch(membershipId, { role });
  },
});

export const remove = tenantMutation({
  perm: "membros_gerir",
  args: { membershipId: v.id("memberships") },
  handler: async (ctx, { businessId, membershipId }) => {
    const m = await memberOf(ctx, businessId, membershipId);
    if (m.role === "dono") throw new ConvexError("O dono não pode ser removido.");
    await ctx.db.delete(membershipId);
  },
});

/** WhatsApp de um membro: o dono edita o de qualquer um; cada pessoa edita o próprio. */
export const setPhone = tenantMutation({
  args: { membershipId: v.id("memberships"), phone: v.string() },
  handler: async (ctx, { businessId, membershipId, phone }) => {
    const m = await memberOf(ctx, businessId, membershipId);
    if ((await ctx.db.get(businessId))?.isDemo) throw new ConvexError("Na demo o WhatsApp é fixo. Crie seu negócio para cadastrar o seu número.");
    if (m.userId !== ctx.tenant.userId && ctx.tenant.role !== "dono") throw new ConvexError("Só o dono edita o WhatsApp de outra pessoa.");
    const normalized = await phoneFor(ctx, phone, m.userId);
    await ctx.db.patch(membershipId, { phone: normalized });
    return { phone: normalized ?? null };
  },
});

/** Login: convites pendentes para o e-mail do usuário viram memberships (chamado pelo callback do Convex Auth). */
export const acceptInvites = internalMutation({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => acceptInvitesFor(ctx, userId),
});

export async function acceptInvitesFor(ctx: Pick<MutationCtx, "db">, userId: Id<"users">): Promise<number> {
  const user = await ctx.db.get(userId);
  if (!user?.email || isDemoUser(user)) return 0;
  const pending = await ctx.db
    .query("invites")
    .withIndex("by_email", (q) => q.eq("email", cleanEmail(user.email!)))
    .collect();
  let n = 0;
  for (const inv of pending) {
    if (inv.acceptedAt) continue;
    const existing = await ctx.db
      .query("memberships")
      .withIndex("by_business_user", (q) => q.eq("businessId", inv.businessId).eq("userId", userId))
      .unique();
    if (!existing) {
      const phoneTaken = inv.phone
        ? (await ctx.db
            .query("memberships")
            .withIndex("by_phone", (q) => q.eq("phone", inv.phone))
            .first()) !== null
        : false;
      await ctx.db.insert("memberships", {
        userId,
        businessId: inv.businessId,
        role: inv.role,
        createdAt: Date.now(),
        ...(inv.phone && !phoneTaken && { phone: inv.phone }),
      });
      n++;
    }
    await ctx.db.patch(inv._id, { acceptedAt: Date.now() });
  }
  return n;
}
