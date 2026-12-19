// Multi-tenant: toda função pública resolve QUEM chama (Convex Auth) e EM QUAL negócio (memberships)
// antes de tocar no banco. O businessId vindo do cliente é só uma pergunta — a resposta é a membership.
//
// Duas famílias de wrappers (convex-helpers/customFunctions):
// - tenantQuery/Mutation/Action: recebem `businessId`, conferem a membership e injetam `ctx.tenant`.
// - docQuery/Mutation/Action(table, arg): recebem o id de um documento do tenant (ex.: `actionId`),
//   carregam o documento, conferem a membership no negócio DELE e injetam `ctx.tenant` + `ctx.doc`.
// Um id de outro negócio nunca chega no handler (guarda contra ids cruzados).
import { getAuthUserId } from "@convex-dev/auth/server";
import { customAction, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import type { GenericId, VId } from "convex/values";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id, TableNames } from "../_generated/dataModel";
import { action, mutation, query, type ActionCtx, type MutationCtx, type QueryCtx } from "../_generated/server";
import { isDemoEmail } from "../../lib/demo-login";
import { exigeAcesso } from "./acesso";

import { deniedMessage, rolesWith, type Capability, type Role } from "./permissions";
export type { Role };

/** Qualquer membro (inclusive o convidado da demo): leitura e ações com orçamento. */
export const ANY_ROLE: Role[] = ["dono", "equipe", "convidado"];
/** Quem opera o negócio de verdade: base de conhecimento, perfil, mídia, publicação, coletas. */
export const STAFF: Role[] = ["dono", "equipe"];
/** Só o dono: chaves de API e conexões (o "cofre"). */
export const OWNER: Role[] = ["dono"];

export const NO_ACCESS = "Sem acesso a este negócio.";
export const NOT_SIGNED_IN = "Entre na sua conta para continuar.";
const NOT_FOUND = "Item não encontrado.";

/** Recusa legível: a capacidade mais "baixa" que o papel não tem entre as exigidas. */
function roleDenied(role: Role, roles: Role[]): string {
  if (role === "convidado") return deniedMessage(role, "negocio_editar");
  if (roles.length === 1 && roles[0] === "dono") return "Só o dono do negócio pode fazer isso.";
  return `Seu papel não permite esta ação. Peça ao dono do negócio.`;
}
export type { Capability };

/** Tabelas particionadas por negócio (todas têm `businessId`). */
export type TenantTable = {
  [T in TableNames]: Doc<T> extends { businessId: Id<"businesses"> } ? T : never;
}[TableNames];

export type Tenant = {
  userId: Id<"users">;
  role: Role;
  businessId: Id<"businesses">;
  business: Doc<"businesses">;
};

type DbCtx = QueryCtx | MutationCtx;

export async function requireUser(ctx: DbCtx | ActionCtx): Promise<Id<"users">> {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError(NOT_SIGNED_IN);
  return userId;
}

/** Visitante da demo: sessão anônima (legado) ou a conta de demonstração compartilhada. */
export function isDemoUser(user: Pick<Doc<"users">, "isAnonymous" | "email">): boolean {
  return Boolean(user.isAnonymous) || isDemoEmail(user.email);
}

/** Membership do usuário no negócio, ou null. Aplica a regra "demo só para sessão anônima e vice-versa". */
export async function membershipOf(ctx: Pick<DbCtx, "db">, userId: Id<"users">, businessId: Id<"businesses">): Promise<Tenant | null> {
  const business = await ctx.db.get(businessId);
  if (!business) return null;
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  if (!membership) return null;
  const user = await ctx.db.get(userId);
  if (!user) return null;
  // Contas reais nunca veem a demo; visitantes da demo nunca veem negócio real.
  if (Boolean(business.isDemo) !== isDemoUser(user)) return null;
  return { userId, role: membership.role, businessId, business };
}

/** Exige login + membership no negócio (e um dos papéis, se informado) + plano ativo, salvo `semPlano`. */
export async function requireMember(
  ctx: DbCtx,
  businessId: Id<"businesses">,
  roles?: Role[],
  perm?: Capability,
  semPlano = false,
): Promise<Tenant> {
  const userId = await requireUser(ctx);
  const tenant = await membershipOf(ctx, userId, businessId);
  if (!tenant) throw new ConvexError(NO_ACCESS);
  requireRole(tenant, roles, perm);
  if (!semPlano) exigeAcesso(tenant.business);
  return tenant;
}

/** Papéis exigidos: lista explícita, ou os que têm a capacidade (convex/lib/permissions). */
export const rolesFor = (roles?: Role[], perm?: Capability): Role[] | undefined => roles ?? (perm ? rolesWith(perm) : undefined);

export function requireRole(tenant: Pick<Tenant, "role">, roles?: Role[], perm?: Capability): void {
  const allowed = rolesFor(roles, perm);
  if (allowed && !allowed.includes(tenant.role))
    throw new ConvexError(perm ? deniedMessage(tenant.role, perm) : roleDenied(tenant.role, allowed));
}

/**
 * Catálogo/checkout do Ravi Close: a capacidade `catalogo_editar` decide quem entra (dono, equipe,
 * operação e — propositalmente — convidado). A exceção do convidado vale só na demo: se sobrar uma
 * membership convidada legada num negócio real, ela não vira brecha de escrita comercial.
 */
export function requireCatalogEditor(tenant: Pick<Tenant, "role" | "business">): void {
  requireRole(tenant, undefined, "catalogo_editar");
  if (tenant.role === "convidado" && !tenant.business.isDemo) throw new ConvexError(deniedMessage(tenant.role, "catalogo_editar"));
}

/** Guarda de id cruzado: o documento precisa existir e ser do negócio verificado. */
export async function requireOwned<T extends TenantTable>(
  ctx: DbCtx,
  table: T,
  id: Id<T>,
  tenant: Pick<Tenant, "businessId">,
): Promise<Doc<T>> {
  const normalized = ctx.db.normalizeId(table, id);
  const doc = normalized ? await ctx.db.get(normalized) : null;
  if (!doc || (doc as unknown as { businessId: Id<"businesses"> }).businessId !== tenant.businessId) throw new ConvexError(NOT_FOUND);
  return doc as Doc<T>;
}

/** Igual a requireOwned, mas para ids opcionais (undefined passa direto). */
export async function requireOwnedOptional<T extends TenantTable>(
  ctx: DbCtx,
  table: T,
  id: Id<T> | undefined,
  tenant: Pick<Tenant, "businessId">,
): Promise<Doc<T> | undefined> {
  return id === undefined ? undefined : requireOwned(ctx, table, id, tenant);
}

/** Carrega um documento do tenant e exige membership no negócio dele, com plano ativo. */
export async function requireDocAccess<T extends TenantTable>(
  ctx: DbCtx,
  table: T,
  id: Id<T>,
  roles?: Role[],
  perm?: Capability,
): Promise<{ doc: Doc<T>; tenant: Tenant }> {
  const userId = await requireUser(ctx);
  const normalized = ctx.db.normalizeId(table, id);
  const doc = normalized ? await ctx.db.get(normalized) : null;
  // Mesmo erro para "não existe" e "é de outro negócio": não vaza a existência do id.
  if (!doc) throw new ConvexError(NOT_FOUND);
  const tenant = await membershipOf(ctx, userId, (doc as unknown as { businessId: Id<"businesses"> }).businessId);
  if (!tenant) throw new ConvexError(NOT_FOUND);
  requireRole(tenant, roles, perm);
  exigeAcesso(tenant.business);
  return { doc: doc as Doc<T>, tenant };
}

/** `perm`: capacidade exigida (preferível); `roles`: lista explícita de papéis (legado). */
type Extra = { roles?: Role[]; perm?: Capability };
/** `semPlano`: funciona sem plano ativo. Só para o próprio plano e para a pessoa tirar as contas dela daqui. */
type TenantExtra = Extra & { semPlano?: boolean };

// ---------- Wrappers por businessId ----------

export const tenantQuery = customQuery(query, {
  args: { businessId: v.id("businesses") },
  input: async (ctx, { businessId }, extra: TenantExtra) => {
    const tenant = await requireMember(ctx, businessId, extra.roles, extra.perm, extra.semPlano);
    return { ctx: { tenant }, args: { businessId } };
  },
});

export const tenantMutation = customMutation(mutation, {
  args: { businessId: v.id("businesses") },
  input: async (ctx, { businessId }, extra: TenantExtra) => {
    const tenant = await requireMember(ctx, businessId, extra.roles, extra.perm, extra.semPlano);
    return { ctx: { tenant }, args: { businessId } };
  },
});

/** Actions não leem o banco: a verificação roda numa query interna (com a identidade de quem chamou). */
export const tenantAction = customAction(action, {
  args: { businessId: v.id("businesses") },
  input: async (ctx, { businessId }, extra: Extra) => {
    const tenant: Tenant = await ctx.runQuery(internal.tenancy.check, { businessId, roles: extra.roles, perm: extra.perm });
    return { ctx: { tenant }, args: { businessId } };
  },
});

// ---------- Wrappers por id de documento ----------

type DocArgs<T extends TenantTable, A extends string> = Record<A, VId<Id<T>>>;

export function docQuery<T extends TenantTable, A extends string>(table: T, arg: A) {
  return customQuery(query, {
    args: { [arg]: v.id(table) } as DocArgs<T, A>,
    input: async (ctx, args, extra: Extra) => {
      const id = (args as Record<string, GenericId<T>>)[arg];
      const { doc, tenant } = await requireDocAccess(ctx, table, id, extra.roles, extra.perm);
      return { ctx: { tenant, doc }, args: { [arg]: id } as Record<A, Id<T>> };
    },
  });
}

export function docMutation<T extends TenantTable, A extends string>(table: T, arg: A) {
  return customMutation(mutation, {
    args: { [arg]: v.id(table) } as DocArgs<T, A>,
    input: async (ctx, args, extra: Extra) => {
      const id = (args as Record<string, GenericId<T>>)[arg];
      const { doc, tenant } = await requireDocAccess(ctx, table, id, extra.roles, extra.perm);
      return { ctx: { tenant, doc }, args: { [arg]: id } as Record<A, Id<T>> };
    },
  });
}

export function docAction<T extends TenantTable, A extends string>(table: T, arg: A) {
  return customAction(action, {
    args: { [arg]: v.id(table) } as DocArgs<T, A>,
    input: async (ctx, args, extra: Extra) => {
      const id = (args as Record<string, GenericId<T>>)[arg];
      const { doc, tenant } = (await ctx.runQuery(internal.tenancy.checkDoc, { table, id, roles: extra.roles, perm: extra.perm })) as unknown as {
        doc: Doc<T>;
        tenant: Tenant;
      };
      return { ctx: { tenant, doc }, args: { [arg]: id } as Record<A, Id<T>> };
    },
  });
}

// ---------- Só login (sem negócio): onboarding, "meus negócios", upload ----------

export const authedQuery = customQuery(query, {
  args: {},
  input: async (ctx) => ({ ctx: { userId: await requireUser(ctx) }, args: {} }),
});

export const authedMutation = customMutation(mutation, {
  args: {},
  input: async (ctx) => ({ ctx: { userId: await requireUser(ctx) }, args: {} }),
});

/** Action só com login (onboarding antes de o negócio existir). Quem recebe businessId confere o papel no handler. */
export const authedAction = customAction(action, {
  args: {},
  input: async (ctx) => ({ ctx: { userId: await requireUser(ctx) }, args: {} }),
});

// ---------- Biblioteca por visitante (demo pública) ----------
// Mídia e posts criados por um CONVIDADO da demo ganham dono (`uploaderUserId` / `createdByUserId`) e só
// aparecem para a sessão dele; o que a equipe subiu e o seed não têm dono e aparecem para todos.
// Sem usuário (cron, scheduler) só o compartilhado aparece: nada de um visitante vaza para o post de outro.

/** A linha é visível para `viewer`? Sem dono → todos; com dono → só ele; sem viewer → só as sem dono. */
export function visibleToViewer(ownerId: Id<"users"> | undefined, viewer: Id<"users"> | null | undefined): boolean {
  return !ownerId || (viewer !== null && viewer !== undefined && ownerId === viewer);
}

/** Dono privado a gravar numa linha nova: só quando quem cria é convidado (dono/equipe criam para todos). */
export function guestOwnerOf(tenant: Pick<Tenant, "role" | "userId">): Id<"users"> | undefined {
  return tenant.role === "convidado" ? tenant.userId : undefined;
}

/**
 * Quem está vendo, pela identidade da chamada. Funciona também em funções internas chamadas por uma action
 * do usuário (a identidade atravessa runQuery/runMutation/runAction); no scheduler e nos crons não há
 * identidade e a resposta é null (só o compartilhado).
 */
export async function viewerOf(ctx: DbCtx): Promise<Id<"users"> | null> {
  return getAuthUserId(ctx);
}

/** Igual a `guestOwnerOf`, mas resolvendo o papel pela identidade da chamada (funções internas). */
export async function guestOwnerFromAuth(ctx: DbCtx, businessId: Id<"businesses">): Promise<Id<"users"> | undefined> {
  const userId = await getAuthUserId(ctx);
  if (!userId) return undefined;
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_business_user", (q) => q.eq("businessId", businessId).eq("userId", userId))
    .unique();
  return membership?.role === "convidado" ? userId : undefined;
}
