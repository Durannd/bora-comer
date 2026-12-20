// Catálogo vivo do Ravi Close: fatos estruturados que o dono confirma e que o agente público usa.
import { corta } from "./lib/text";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { brDay } from "./lib/clicks";
import { findCatalogMatch } from "./lib/catalog";
import { cleanCategory, cleanSortOrder, cleanTags } from "./lib/catalogPresentation";
import { docMutation, requireCatalogEditor, tenantMutation, tenantQuery } from "./lib/tenancy";

const MAX_ITEMS = 100;
const MAX_CENTS = 100_000_000;

const availabilityValidator = v.union(v.literal("disponivel"), v.literal("acabou"), v.literal("pausado"));
const kindValidator = v.union(v.literal("produto"), v.literal("servico"));

type ItemInput = {
  name: string;
  kind?: "produto" | "servico";
  description?: string | null;
  priceCents?: number | null;
  unit?: string | null;
  availability?: "disponivel" | "acabou" | "pausado";
  stockQuantity?: number | null;
  depositCents?: number | null;
  durationMinutes?: number | null;
  category?: string | null;
  sortOrder?: number | null;
  featured?: boolean;
  tags?: string[];
  imageMediaId?: Id<"media"> | null;
  active?: boolean;
};

// null é a sentinela explícita de limpeza vinda do formulário. undefined continua significando
// "não mexer"; na escrita do Convex, undefined no patch remove o campo.
const CLEARABLE_KEYS = ["description", "priceCents", "unit", "stockQuantity", "depositCents", "durationMinutes", "category", "sortOrder", "imageMediaId"] as const;
type ClearableKey = (typeof CLEARABLE_KEYS)[number];
type NormalizedItemInput = Omit<ItemInput, ClearableKey> & {
  description?: string;
  priceCents?: number;
  unit?: string;
  stockQuantity?: number;
  depositCents?: number;
  durationMinutes?: number;
  category?: string;
  sortOrder?: number;
  imageMediaId?: Id<"media">;
};

function splitClearSentinels(input: ItemInput): { normalized: NormalizedItemInput; clearKeys: ClearableKey[] } {
  const normalized: Record<string, unknown> = { ...input };
  const clearKeys: ClearableKey[] = [];
  for (const key of CLEARABLE_KEYS) {
    if (input[key] !== null) continue;
    clearKeys.push(key);
    delete normalized[key];
  }
  return { normalized: normalized as NormalizedItemInput, clearKeys };
}

function cents(value: number | undefined, label: string): number | undefined {
  if (value === undefined) return undefined;
  if (!Number.isInteger(value) || value < 0 || value > MAX_CENTS) throw new ConvexError(`${label} inválido.`);
  return value;
}

function cleanInput(input: NormalizedItemInput, existing?: Doc<"catalogItems">): NormalizedItemInput {
  const name = corta(input.name.replace(/\s+/g, " ").trim(), 90);
  if (!name) throw new ConvexError("Nome do item é obrigatório.");
  const stock = input.stockQuantity;
  if (stock !== undefined && (!Number.isInteger(stock) || stock < 0 || stock > 100000)) throw new ConvexError("Estoque inválido.");
  const duration = input.durationMinutes;
  if (duration !== undefined && (!Number.isInteger(duration) || duration < 0 || duration > 10080)) throw new ConvexError("Duração inválida.");
  return {
    ...input,
    name,
    kind: input.kind ?? existing?.kind ?? "produto",
    description: input.description?.replace(/\s+/g, " ").trim().slice(0, 320) || undefined,
    priceCents: cents(input.priceCents, "Preço"),
    depositCents: cents(input.depositCents, "Sinal"),
    unit: input.unit?.replace(/\s+/g, " ").trim().slice(0, 24) || undefined,
    availability: input.availability ?? existing?.availability ?? "disponivel",
    stockQuantity: stock,
    durationMinutes: duration,
    category: cleanCategory(input.category),
    sortOrder: cleanSortOrder(input.sortOrder),
    featured: input.featured === undefined ? undefined : input.featured === true,
    tags: input.tags === undefined ? undefined : (cleanTags(input.tags) ?? []),
    imageMediaId: input.imageMediaId,
  };
}

/** Casamento único e conservador, compartilhado com copiloto, testes e agente comprador. */
export function bestCatalogMatch(items: Doc<"catalogItems">[], name: string): Doc<"catalogItems"> | null {
  return findCatalogMatch(name, items)?.item ?? null;
}

const PUBLIC_ID_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function randomPublicId(length = 18): string {
  let out = "";
  while (out.length < length) {
    const buf = new Uint8Array(24);
    crypto.getRandomValues(buf);
    for (const b of buf) if (b < 248 && out.length < length) out += PUBLIC_ID_ALPHABET[b % 62];
  }
  return out;
}

async function newPublicId(ctx: MutationCtx): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const candidate = randomPublicId();
    const taken = await ctx.db
      .query("catalogItems")
      .withIndex("by_public_id", (q) => q.eq("publicId", candidate))
      .first();
    if (!taken) return candidate;
  }
  throw new ConvexError("Não deu para gerar o identificador público do item.");
}

/** Garante identificador público opaco sem expor o _id Convex na loja/checkout. */
export async function ensureCatalogPublicId(ctx: MutationCtx, item: Doc<"catalogItems">): Promise<Doc<"catalogItems">> {
  if (item.publicId) return item;
  const publicId = await newPublicId(ctx);
  await ctx.db.patch(item._id, { publicId, updatedAt: item.updatedAt });
  return { ...item, publicId };
}

export async function ensureCatalogPublicIds(ctx: MutationCtx, businessId: Id<"businesses">): Promise<void> {
  const rows = await ctx.db
    .query("catalogItems")
    .withIndex("by_business_updated", (q) => q.eq("businessId", businessId))
    .take(MAX_ITEMS * 2);
  for (const item of rows) if (!item.publicId) await ensureCatalogPublicId(ctx, item);
}

export const ensurePublicIds = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    await ensureCatalogPublicIds(ctx, businessId);
  },
});

function patchOf(input: NormalizedItemInput): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries({
      name: input.name,
      kind: input.kind,
      description: input.description,
      priceCents: input.priceCents,
      unit: input.unit,
      availability: input.availability,
      stockQuantity: input.stockQuantity,
      depositCents: input.depositCents,
      durationMinutes: input.durationMinutes,
      category: input.category,
      sortOrder: input.sortOrder,
      featured: input.featured,
      tags: input.tags,
      imageMediaId: input.imageMediaId,
      active: input.active,
    }).filter(([, value]) => value !== undefined),
  );
}

function factKind(input: ItemInput, created: boolean): Doc<"catalogEvents">["kind"] {
  if (created) return "criacao";
  if (input.priceCents !== undefined) return "preco";
  if (input.availability !== undefined) return "disponibilidade";
  if (input.stockQuantity !== undefined) return "estoque";
  return "observacao";
}

export async function listCatalog(ctx: QueryCtx, businessId: Id<"businesses">, includeInactive = true): Promise<Doc<"catalogItems">[]> {
  const rows = await ctx.db
    .query("catalogItems")
    .withIndex("by_business_updated", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(MAX_ITEMS * 2);
  return includeInactive ? rows : rows.filter((item) => item.active);
}

/** Cria/atualiza item e grava o fato auditável. Usada pela tela e pela escrita confirmada do copiloto. */
export async function applyCatalogFact(
  ctx: MutationCtx,
  input: ItemInput & {
    businessId: Id<"businesses">;
    userId?: Id<"users">;
    actor: "dono" | "copilot" | "sistema";
    eventText?: string;
    itemId?: Id<"catalogItems">;
  },
): Promise<{ item: Doc<"catalogItems">; created: boolean }> {
  const items = await ctx.db
    .query("catalogItems")
    .withIndex("by_business_updated", (q) => q.eq("businessId", input.businessId))
    .take(MAX_ITEMS * 2);
  const existing = input.itemId
    ? items.find((item) => item._id === input.itemId)
    : bestCatalogMatch(items, input.name);
  if (input.itemId && !existing) throw new ConvexError("Item do catálogo não encontrado.");
  if (!existing && items.filter((item) => item.active).length >= MAX_ITEMS) throw new ConvexError(`Limite de ${MAX_ITEMS} itens ativos no catálogo.`);
  if (input.imageMediaId) {
    const media = await ctx.db.get(input.imageMediaId);
    if (!media || media.businessId !== input.businessId || media.kind !== "image" || media.status !== "pronto" || media.excluded)
      throw new ConvexError("Escolha uma foto pronta da biblioteca para este item.");
  }

  const { normalized, clearKeys } = splitClearSentinels(input);
  const clean = cleanInput(normalized, existing ?? undefined);
  const patch = patchOf(clean);
  const eventPatch: Record<string, unknown> = { ...patch };
  for (const key of clearKeys) {
    patch[key] = undefined;
    eventPatch[key] = null;
  }
  const now = Date.now();
  let item: Doc<"catalogItems">;
  if (existing) {
    if (!existing.publicId) patch.publicId = await newPublicId(ctx);
    await ctx.db.patch(existing._id, { ...patch, updatedAt: now });
    item = (await ctx.db.get(existing._id))!;
  } else {
    const id = await ctx.db.insert("catalogItems", {
      businessId: input.businessId,
      publicId: await newPublicId(ctx),
      name: clean.name,
      kind: clean.kind ?? "produto",
      description: clean.description,
      priceCents: clean.priceCents,
      currency: "BRL",
      unit: clean.unit,
      availability: clean.availability ?? "disponivel",
      stockQuantity: clean.stockQuantity,
      depositCents: clean.depositCents,
      durationMinutes: clean.durationMinutes,
      category: clean.category,
      sortOrder: clean.sortOrder,
      featured: clean.featured,
      tags: clean.tags,
      imageMediaId: clean.imageMediaId,
      active: clean.active ?? true,
      source: input.actor === "copilot" ? "copilot" : input.actor === "sistema" ? "seed" : "manual",
      createdBy: input.userId,
      createdAt: now,
      updatedAt: now,
    });
    item = (await ctx.db.get(id))!;
  }

  await ctx.db.insert("catalogEvents", {
    businessId: input.businessId,
    itemId: item._id,
    userId: input.userId,
    actor: input.actor,
    kind: factKind(clean, !existing),
    text: corta(input.eventText ?? `${existing ? "Atualizar" : "Criar"} ${item.name}`, 400),
    patch: eventPatch,
    day: brDay(now),
    createdAt: now,
  });
  return { item, created: !existing };
}

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => listCatalog(ctx, businessId),
});

export const events = tenantQuery({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { businessId, limit }) => {
    const rows = await ctx.db
      .query("catalogEvents")
      .withIndex("by_business_day", (q) => q.eq("businessId", businessId))
      .order("desc")
      .take(Math.min(100, Math.max(1, Math.round(limit ?? 30))));
    const items = await ctx.db
      .query("catalogItems")
      .withIndex("by_business_updated", (q) => q.eq("businessId", businessId))
      .take(MAX_ITEMS * 2);
    const names = new Map(items.map((item) => [item._id, item.name]));
    return rows.map((row) => ({ ...row, itemName: row.itemId ? names.get(row.itemId) : undefined }));
  },
});

export const upsert = tenantMutation({
  perm: "catalogo_editar",
  args: {
    itemId: v.optional(v.id("catalogItems")),
    name: v.string(),
    kind: v.optional(kindValidator),
    description: v.optional(v.union(v.string(), v.null())),
    priceCents: v.optional(v.union(v.number(), v.null())),
    unit: v.optional(v.union(v.string(), v.null())),
    availability: v.optional(availabilityValidator),
    stockQuantity: v.optional(v.union(v.number(), v.null())),
    depositCents: v.optional(v.union(v.number(), v.null())),
    durationMinutes: v.optional(v.union(v.number(), v.null())),
    category: v.optional(v.union(v.string(), v.null())),
    sortOrder: v.optional(v.union(v.number(), v.null())),
    featured: v.optional(v.boolean()),
    tags: v.optional(v.array(v.string())),
    imageMediaId: v.optional(v.union(v.id("media"), v.null())),
    active: v.optional(v.boolean()),
  },
  handler: async (ctx, { businessId, ...input }) => {
    requireCatalogEditor(ctx.tenant);
    const result = await applyCatalogFact(ctx, { ...input, businessId, userId: ctx.tenant.userId, actor: "dono" });
    return { itemId: result.item._id, created: result.created };
  },
});

export const setActive = docMutation(
  "catalogItems",
  "itemId",
)({
  perm: "catalogo_editar",
  args: { active: v.boolean() },
  handler: async (ctx, { itemId, active }) => {
    requireCatalogEditor(ctx.tenant);
    await ctx.db.patch(itemId, { active, updatedAt: Date.now() });
  },
});

/** Leitura compacta usada pelo copiloto e por outros agentes. */
export const forAgents = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await listCatalog(ctx, businessId, false);
    return rows.map((item) => ({
      id: item._id,
      nome: item.name,
      tipo: item.kind,
      descricao: item.description ?? null,
      preco_centavos: item.priceCents ?? null,
      unidade: item.unit ?? null,
      disponibilidade: item.availability,
      estoque: item.stockQuantity ?? null,
      sinal_centavos: item.depositCents ?? null,
      duracao_minutos: item.durationMinutes ?? null,
      categoria: item.category ?? null,
      destaque: item.featured === true,
      atualizado_em: item.updatedAt,
    }));
  },
});
