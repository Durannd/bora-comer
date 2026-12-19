// Personagem/influencer digital da marca: o criador do Estúdio (aba Personagem) grava aqui o CharacterConfig
// (convex/lib/contracts/character.ts) + miniatura; vários por negócio, um ativo. A Nina e o Reel leem o ativo
// por `activeFor`; o copiloto ajusta por `patchConfig`. Selfie: só para extrair traços e apagada na hora.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { DEMO_SLUG } from "./businesses";
import { arrayBufferToBase64 } from "./lib/base64";
import {
  baseModelOf,
  DEMO_FACE_KIT,
  DEMO_PORTRAITS,
  DEMO_THUMB,
  defaultConfig,
  demoConfig,
  faceKitStorageIds,
  lookChanged,
  mergeConfigPatch,
  normalizeConfig,
  normalizeFaceKit,
  portraitStorageIds,
  resolveFaceKit,
  thumbVariant,
} from "./lib/characterCatalog";
import {
  characterUploadProblem,
  cleanTraits,
  SELFIE_PROMPT,
  SELFIE_SCHEMA,
  selfieVerdict,
  traitsToConfig,
  type SelfieTraits,
  type SelfieVerdict,
} from "./lib/characterSelfie";
import type { CharacterConfig, CharacterPortraits, FaceKit, PortraitKey, PortraitStyle } from "./lib/contracts/character";
import { geminiJson, hasGemini } from "./lib/gemini";
import { exigePersonagem } from "./lib/limites";
import { assertBudget, consumeBudget } from "./lib/protect";
import { docMutation, requireOwned, tenantAction, tenantMutation, tenantQuery } from "./lib/tenancy";

/** Personagens por negócio (a demo pública recicla os mais antigos inativos). */
export const MAX_CHARACTERS = 8;

export type CharacterRow = {
  _id: Id<"characters">;
  config: CharacterConfig;
  active: boolean;
  updatedAt: number;
  /** Miniatura: URL do storage (criador) ou, sem ela, o caminho público da miniatura pronta (relativo ao site). */
  thumbnailUrl: string | null;
  /** Versão "feliz" da miniatura pronta (caminho público), quando existe. */
  thumbnailAltUrl: string | null;
  /** URL do GLB/VRM próprio (estilo realista); null para os modelos do catálogo. */
  modelUrl: string | null;
  /** (D4) Retratos de estúdio em URL (storage) ou caminho público (demo); null sem retrato. */
  portraitUrls: Partial<Record<PortraitKey, string>> | null;
  /** (D5) Kit de rosto com os recortes em URL (storage) ou caminho público (demo); null sem kit. */
  faceKit: FaceKit | null;
};

async function storageUrl(ctx: QueryCtx | MutationCtx, id: string | undefined): Promise<string | null> {
  if (!id) return null;
  const sid = ctx.db.system.normalizeId("_storage", id);
  return sid ? ctx.storage.getUrl(sid) : null;
}

/** Miniatura do storage (salva no criador) vence a pronta de public/ (que só vale sem ela). */
async function thumbsOf(ctx: QueryCtx | MutationCtx, config: CharacterConfig): Promise<Pick<CharacterRow, "thumbnailUrl" | "thumbnailAltUrl">> {
  const stored = await storageUrl(ctx, config.thumbnailStorageId);
  if (stored) return { thumbnailUrl: stored, thumbnailAltUrl: null };
  return { thumbnailUrl: config.thumbnailUrl ?? null, thumbnailAltUrl: thumbVariant(config.thumbnailUrl) ?? null };
}

/** Retratos → URLs (storage) ou caminho público (demo). Sem o neutro resolvido, null. */
async function portraitUrlsOf(ctx: QueryCtx | MutationCtx, p: CharacterPortraits | undefined): Promise<CharacterRow["portraitUrls"]> {
  if (!p) return null;
  const out: Partial<Record<PortraitKey, string>> = {};
  for (const [k, v] of Object.entries(p) as Array<[PortraitKey, string]>) {
    const url = v.startsWith("/") ? v : await storageUrl(ctx, v);
    if (url) out[k] = url;
  }
  return out.neutro ? out : null;
}

async function toRow(ctx: QueryCtx | MutationCtx, doc: Doc<"characters">): Promise<CharacterRow> {
  const config = normalizeConfig(doc.config);
  return {
    _id: doc._id,
    config,
    active: doc.active,
    updatedAt: doc.updatedAt,
    ...(await thumbsOf(ctx, config)),
    modelUrl: baseModelOf(config.baseModel).kind === "proprio" ? await storageUrl(ctx, config.baseModel) : null,
    portraitUrls: await portraitUrlsOf(ctx, config.portraits),
    faceKit: (await resolveFaceKit(config.faceKit, async (v) => (v.startsWith("/") ? v : ((await storageUrl(ctx, v)) ?? undefined)))) ?? null,
  };
}

async function rowsOf(ctx: QueryCtx | MutationCtx, businessId: Id<"businesses">) {
  return ctx.db
    .query("characters")
    .withIndex("by_business", (q) => q.eq("businessId", businessId))
    .order("desc")
    .take(MAX_CHARACTERS * 2);
}

async function activeDoc(ctx: QueryCtx | MutationCtx, businessId: Id<"businesses">) {
  return ctx.db
    .query("characters")
    .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
    .first();
}

/** Deixa só `id` ativo no negócio. */
async function activate(ctx: MutationCtx, businessId: Id<"businesses">, id: Id<"characters">) {
  const actives = await ctx.db
    .query("characters")
    .withIndex("by_business_active", (q) => q.eq("businessId", businessId).eq("active", true))
    .take(20);
  for (const a of actives) if (a._id !== id) await ctx.db.patch(a._id, { active: false });
  await ctx.db.patch(id, { active: true });
}

/** Arquivos próprios de um config (miniatura, GLB próprio e retratos) que deixaram de ser usados. */
async function dropStorage(ctx: MutationCtx, before: CharacterConfig, after: CharacterConfig | null) {
  const old = [
    before.thumbnailStorageId,
    baseModelOf(before.baseModel).kind === "proprio" ? before.baseModel : undefined,
    ...portraitStorageIds(before.portraits),
    ...faceKitStorageIds(before.faceKit),
  ];
  const keep = new Set(
    after ? [after.thumbnailStorageId, after.baseModel, ...portraitStorageIds(after.portraits), ...faceKitStorageIds(after.faceKit)] : [],
  );
  for (const id of old) {
    if (!id || keep.has(id)) continue;
    const sid = ctx.db.system.normalizeId("_storage", id);
    if (sid) await ctx.storage.delete(sid).catch(() => undefined);
  }
}

/** Confere que o storageId existe, é recente o bastante, do tipo/tamanho esperado e fora da biblioteca. */
async function checkUpload(ctx: MutationCtx | QueryCtx, id: string, kind: "imagem" | "modelo"): Promise<Id<"_storage">> {
  const sid = ctx.db.system.normalizeId("_storage", id);
  const meta = sid ? await ctx.db.system.get(sid) : null;
  // Não deixa apontar para mídia da biblioteca de ninguém.
  const media = sid
    ? await ctx.db
        .query("media")
        .withIndex("by_storage", (q) => q.eq("storageId", sid))
        .first()
    : null;
  const problem = characterUploadProblem(meta ? { contentType: meta.contentType, size: meta.size, createdAt: meta._creationTime } : null, kind, Boolean(media), Date.now());
  if (problem || !sid) throw new ConvexError(problem ?? "Arquivo inválido.");
  return sid;
}

/**
 * Retratos continuam valendo enquanto a cara não muda (nome, voz, falas não mexem no retrato). Mudou a cara:
 * saem (o storage é apagado por dropStorage) e o Reel volta para a miniatura até gerar de novo.
 */
function keepPortraits(before: CharacterConfig, after: CharacterConfig) {
  if (!before.portraits || lookChanged(before, after)) return;
  after.portraits = before.portraits;
  if (before.portraitStyle) after.portraitStyle = before.portraitStyle;
  if (before.faceKit) after.faceKit = before.faceKit;
}

// ---------- API pública (criador do Estúdio) ----------

export const list = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }): Promise<CharacterRow[]> => {
    const rows = await rowsOf(ctx, businessId);
    return Promise.all(rows.slice(0, MAX_CHARACTERS).map((r) => toRow(ctx, r)));
  },
});

/** URL de envio: miniatura (PNG do canvas), GLB do avatar realista ou selfie (a análise cobra 1 unidade; sem orçamento, avisa antes). */
export const generateUploadUrl = tenantMutation({
  perm: "conteudo_criar",
  args: { purpose: v.union(v.literal("miniatura"), v.literal("modelo"), v.literal("selfie")) },
  handler: async (ctx, { businessId, purpose }) => {
    exigePersonagem(ctx.tenant.business);
    if (purpose === "selfie") {
      if (!hasGemini()) throw new ConvexError("A leitura da selfie precisa do Gemini configurado. Monte o personagem nos controles.");
      await assertBudget(ctx, businessId, 1);
    }
    return ctx.storage.generateUploadUrl();
  },
});

/** Grava (cria ou atualiza) um personagem. O primeiro do negócio já nasce ativo. */
export const save = tenantMutation({
  perm: "conteudo_criar",
  args: {
    characterId: v.optional(v.id("characters")),
    config: v.any(),
    thumbnailStorageId: v.optional(v.id("_storage")),
    makeActive: v.optional(v.boolean()),
  },
  handler: async (ctx, { businessId, characterId, config: raw, thumbnailStorageId, makeActive }): Promise<Id<"characters">> => {
    exigePersonagem(ctx.tenant.business);
    const config = normalizeConfig(raw);
    // A miniatura pronta (public/) só vem do servidor (seedDemo/backfill), nunca do cliente.
    delete config.thumbnailUrl;
    // A miniatura própria só entra pelo argumento `thumbnailStorageId` (conferido) ou vem do salvo; nunca do config cru.
    delete config.thumbnailStorageId;
    // Retratos só vêm do servidor (ação de gerar / demo); do salvo, enquanto a cara não muda.
    delete config.portraits;
    delete config.portraitStyle;
    delete config.faceKit;
    // Arquivos do próprio personagem que já estavam salvos passam direto; só o que é novo é conferido.
    const doc = characterId ? await requireOwned(ctx, "characters", characterId, ctx.tenant) : null;
    const before = doc ? normalizeConfig(doc.config) : null;
    if (thumbnailStorageId && thumbnailStorageId !== before?.thumbnailStorageId)
      config.thumbnailStorageId = await checkUpload(ctx, thumbnailStorageId, "imagem");
    else if (thumbnailStorageId) config.thumbnailStorageId = thumbnailStorageId;
    if (baseModelOf(config.baseModel).kind === "proprio" && config.baseModel !== before?.baseModel)
      config.baseModel = await checkUpload(ctx, config.baseModel, "modelo");
    const now = Date.now();
    let id: Id<"characters">;
    if (doc && before) {
      // Sem foto nova, a antiga só vale se a cara não mudou: com a cara nova ela mostraria OUTRO personagem
      // (e o retrato sairia dele, ex.: o boneco de antes num personagem que virou avatar Avaturn).
      if (!thumbnailStorageId && before.thumbnailStorageId && !lookChanged(before, config)) config.thumbnailStorageId = before.thumbnailStorageId;
      // Sem miniatura nova e com a mesma cara, a pronta continua valendo.
      if (!config.thumbnailStorageId && before.thumbnailUrl && !lookChanged(before, config)) config.thumbnailUrl = before.thumbnailUrl;
      keepPortraits(before, config);
      await dropStorage(ctx, before, config);
      await ctx.db.patch(doc._id, { config, updatedAt: now });
      id = doc._id;
    } else {
      const rows = await rowsOf(ctx, businessId);
      if (rows.length >= MAX_CHARACTERS) {
        // Demo pública: recicla o inativo mais antigo; negócio real: pede para apagar um.
        const oldest = [...rows].reverse().find((r) => !r.active);
        if (!ctx.tenant.business.isDemo || !oldest)
          throw new ConvexError(`Limite de ${MAX_CHARACTERS} personagens. Apague um para criar outro.`);
        await dropStorage(ctx, normalizeConfig(oldest.config), null);
        await ctx.db.delete(oldest._id);
      }
      id = await ctx.db.insert("characters", { businessId, config, active: false, createdBy: ctx.tenant.userId, updatedAt: now });
    }
    if (makeActive || !(await activeDoc(ctx, businessId))) await activate(ctx, businessId, id);
    return id;
  },
});

export const setActive = docMutation(
  "characters",
  "characterId",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx) => activate(ctx, ctx.doc.businessId, ctx.doc._id),
});

export const remove = docMutation(
  "characters",
  "characterId",
)({
  perm: "conteudo_criar",
  args: {},
  handler: async (ctx) => {
    await dropStorage(ctx, normalizeConfig(ctx.doc.config), null);
    await ctx.db.delete(ctx.doc._id);
    if (ctx.doc.active) {
      const next = (await rowsOf(ctx, ctx.doc.businessId))[0];
      if (next) await activate(ctx, ctx.doc.businessId, next._id);
    }
  },
});

/**
 * Selfie → traços (Gemini visão) → config estilizado. A selfie é APAGADA mesmo se a análise falhar (o estilo
 * realista usa a câmera dentro do Avaturn, então nunca precisamos guardá-la) — mas só quando o arquivo é mesmo
 * uma foto recém-enviada fora da biblioteca (lib/characterSelfie.selfieVerdict).
 */
export const analyzeSelfie = tenantAction({
  perm: "conteudo_criar",
  args: { storageId: v.id("_storage"), current: v.any() },
  handler: async (ctx, { businessId, storageId, current }): Promise<{ config: CharacterConfig; traits: SelfieTraits }> => {
    // Só apaga o que passou pela checagem (foto recém-enviada, fora da biblioteca): o id vem do cliente.
    let deletable = false;
    try {
      const check = await ctx.runQuery(internal.characters.selfieCheck, { storageId });
      deletable = check.ok || check.apagar;
      if (!check.ok) throw new ConvexError(check.erro);
      const blob = await ctx.storage.get(storageId).catch(() => null);
      if (!blob) throw new ConvexError("Não achei a selfie. Tire de novo.");
      if (!hasGemini()) throw new ConvexError("A leitura da selfie precisa do Gemini configurado.");
      await ctx.runMutation(internal.characters.chargePortraits, { businessId, units: 1 });
      let raw: unknown;
      try {
        raw = await geminiJson<unknown>({
          system: SELFIE_PROMPT,
          parts: [
            { inlineData: { mimeType: check.mime, data: arrayBufferToBase64(await blob.arrayBuffer()) } },
            { text: "Descreva os traços da selfie acima." },
          ],
          schema: SELFIE_SCHEMA,
          temperature: 0.1,
          maxOutputTokens: 600,
          timeoutMs: 45000,
          retries: 1,
        });
      } catch (error) {
        console.error("characters.analyzeSelfie", (error as Error).message);
        throw new ConvexError("Não consegui ler a selfie agora. Tente de novo ou monte nos controles.");
      }
      const traits = cleanTraits(raw);
      if (!traits.rostoDetectado) throw new ConvexError("Não achei um rosto nítido. Tente uma foto de frente, com boa luz.");
      return { config: traitsToConfig(traits, normalizeConfig(current)), traits };
    } finally {
      if (deletable) await ctx.storage.delete(storageId).catch(() => undefined);
    }
  },
});

// ---------- Internos (Nina, Reel, copiloto, seed) ----------

/** Só imagem recém-enviada e pequena, que não é mídia da biblioteca (e se dá para apagá-la). */
export const selfieCheck = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }): Promise<SelfieVerdict> => {
    const meta = await ctx.db.system.get(storageId);
    const media = await ctx.db
      .query("media")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first();
    return selfieVerdict(meta ? { contentType: meta.contentType, size: meta.size, createdAt: meta._creationTime } : null, Boolean(media), Date.now());
  },
});

/** Personagem ativo do negócio (config normalizado + URLs), ou null. Usado pela Nina e pelo Reel. */
export const activeFor = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<CharacterRow | null> => {
    const doc = await activeDoc(ctx, businessId);
    return doc ? toRow(ctx, doc) : null;
  },
});

/** Nomes dos personagens do negócio (a Nina tira do assunto e acha o personagem citado: "o 4", "Seu Bora"). */
export const namesFor = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }): Promise<Array<{ id: Id<"characters">; name: string; active: boolean }>> =>
    (await rowsOf(ctx, businessId)).map((d) => ({ id: d._id, name: normalizeConfig(d.config).name, active: d.active })),
});

export const get = internalQuery({
  args: { characterId: v.id("characters") },
  handler: async (ctx, { characterId }): Promise<(CharacterRow & { businessId: Id<"businesses"> }) | null> => {
    const doc = await ctx.db.get(characterId);
    return doc ? { ...(await toRow(ctx, doc)), businessId: doc.businessId } : null;
  },
});

/**
 * Ajuste parcial do personagem ATIVO (copiloto/WhatsApp: "deixa o avental verde", "desliga o PiP").
 * Sem personagem, cria um a partir do padrão. Devolve o config resultante.
 */
export const patchConfig = internalMutation({
  args: { businessId: v.id("businesses"), patch: v.any() },
  handler: async (ctx, { businessId, patch }): Promise<{ characterId: Id<"characters">; config: CharacterConfig }> => {
    const doc = await activeDoc(ctx, businessId);
    const before = doc ? normalizeConfig(doc.config) : defaultConfig();
    const config = mergeConfigPatch(before, patch);
    // O copiloto não troca o GLB próprio nem a miniatura por texto.
    config.baseModel = baseModelOf(config.baseModel).kind === "proprio" ? before.baseModel : config.baseModel;
    if (before.thumbnailStorageId) config.thumbnailStorageId = before.thumbnailStorageId;
    else delete config.thumbnailStorageId;
    // Miniatura pronta só enquanto a cara não muda ("deixa o avental verde" invalida a foto laranja).
    if (before.thumbnailUrl && !lookChanged(before, config)) config.thumbnailUrl = before.thumbnailUrl;
    else delete config.thumbnailUrl;
    delete config.portraits;
    delete config.portraitStyle;
    delete config.faceKit;
    keepPortraits(before, config);
    const now = Date.now();
    if (doc) {
      await dropStorage(ctx, before, config);
      await ctx.db.patch(doc._id, { config, updatedAt: now });
      return { characterId: doc._id, config };
    }
    const characterId = await ctx.db.insert("characters", { businessId, config, active: true, updatedAt: now });
    return { characterId, config };
  },
});

/** Demo Bora Comer: cria o "Seu Bora" se o negócio ainda não tem personagem. `npx convex run characters:seedDemo`. */
export const seedDemo = internalMutation({
  args: { businessId: v.optional(v.id("businesses")) },
  handler: async (ctx, { businessId }): Promise<Id<"characters"> | null> => {
    const business = businessId
      ? await ctx.db.get(businessId)
      : await ctx.db
          .query("businesses")
          .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
          .unique();
    if (!business) return null;
    const existing = await ctx.db
      .query("characters")
      .withIndex("by_business", (q) => q.eq("businessId", business._id))
      .first();
    if (existing) return existing._id;
    return ctx.db.insert("characters", { businessId: business._id, config: { ...demoConfig(), thumbnailUrl: DEMO_THUMB, portraits: DEMO_PORTRAITS, portraitStyle: "estilizado", faceKit: DEMO_FACE_KIT }, active: true, updatedAt: Date.now() });
  },
});

/**
 * Demo Bora Comer: volta o personagem ativo para o "Seu Bora" de exemplo (boneco, miniatura, retratos e kit
 * prontos). Só toca o negócio da demo. `npx convex run characters:restoreDemoCharacter`.
 */
export const restoreDemoCharacter = internalMutation({
  args: {},
  handler: async (ctx): Promise<Id<"characters"> | null> => {
    const business = await ctx.db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
      .unique();
    if (!business?.isDemo) return null;
    const rows = await rowsOf(ctx, business._id);
    const target = rows.find((r) => r.active) ?? rows.find((r) => normalizeConfig(r.config).name === "Seu Bora");
    const config = { ...demoConfig(), thumbnailUrl: DEMO_THUMB, portraits: DEMO_PORTRAITS, portraitStyle: "estilizado" as const, faceKit: DEMO_FACE_KIT };
    if (!target) return ctx.db.insert("characters", { businessId: business._id, config, active: true, updatedAt: Date.now() });
    await ctx.db.patch(target._id, { config, active: true, updatedAt: Date.now() });
    return target._id;
  },
});

/**
 * Migração (idempotente): põe a miniatura pronta (sem miniatura própria), os retratos de estúdio (sem
 * retrato) e o kit de rosto (D5, sobre os retratos da demo) no "Seu Bora" já semeado, se ele ainda tem a cara do exemplo.
 * `npx convex run characters:backfillDemoThumb`.
 */
export const backfillDemoThumb = internalMutation({
  args: { businessId: v.optional(v.id("businesses")) },
  handler: async (ctx, { businessId }): Promise<{ updated: number; checked: number }> => {
    const business = businessId
      ? await ctx.db.get(businessId)
      : await ctx.db
          .query("businesses")
          .withIndex("by_slug", (q) => q.eq("slug", DEMO_SLUG))
          .unique();
    if (!business) return { updated: 0, checked: 0 };
    const demo = demoConfig();
    const rows = await rowsOf(ctx, business._id);
    let updated = 0;
    for (const doc of rows) {
      const config = normalizeConfig(doc.config);
      if (lookChanged(config, demo)) continue;
      const next = { ...config };
      // Miniatura pronta: só sem miniatura própria. Retratos de estúdio (D4): só sem retrato nenhum.
      if (!config.thumbnailStorageId && config.thumbnailUrl !== DEMO_THUMB) next.thumbnailUrl = DEMO_THUMB;
      if (!config.portraits) Object.assign(next, { portraits: DEMO_PORTRAITS, portraitStyle: "estilizado" as const });
      // Kit de rosto (D5): só sobre os retratos da demo (os recortes são daquele neutro) e sem kit ainda.
      if (next.portraits?.neutro === DEMO_PORTRAITS.neutro && !config.faceKit) next.faceKit = DEMO_FACE_KIT;
      if (next.thumbnailUrl === config.thumbnailUrl && next.portraits === config.portraits && next.faceKit === config.faceKit) continue;
      await ctx.db.patch(doc._id, { config: next });
      updated++;
    }
    return { updated, checked: rows.length };
  },
});

// ---------- Retratos de estúdio (D4; a ação fica em portraitsNode.ts, runtime Node) ----------

/** Cobra o conjunto de retratos do orçamento do dia (antes de chamar o gerador). */
export const chargePortraits = internalMutation({
  args: { businessId: v.id("businesses"), units: v.number() },
  handler: async (ctx, { businessId, units }) => {
    const business = await ctx.db.get(businessId);
    if (business) exigePersonagem(business);
    await consumeBudget(ctx, businessId, units);
  },
});

/** Grava os retratos gerados no personagem (apaga os anteriores do storage). */
export const attachPortraits = internalMutation({
  args: {
    businessId: v.id("businesses"),
    characterId: v.id("characters"),
    portraits: v.object({
      neutro: v.id("_storage"),
      feliz: v.optional(v.id("_storage")),
      falando: v.optional(v.id("_storage")),
      piscando: v.optional(v.id("_storage")),
    }),
    style: v.union(v.literal("estilizado"), v.literal("realista"), v.literal("mascote")),
  },
  handler: async (ctx, { businessId, characterId, portraits, style }): Promise<boolean> => {
    const doc = await ctx.db.get(characterId);
    const ids = Object.values(portraits).filter(Boolean) as Id<"_storage">[];
    // Personagem apagado (ou de outro negócio) no meio da geração: joga fora o que foi gerado.
    if (!doc || doc.businessId !== businessId) {
      for (const id of ids) await ctx.storage.delete(id).catch(() => undefined);
      return false;
    }
    const before = normalizeConfig(doc.config);
    // Retrato novo: o kit antigo era do neutro anterior (sai; o novo é gerado em seguida).
    const { faceKit: _old, ...rest } = before;
    void _old;
    const next: CharacterConfig = { ...rest, portraits: portraits as CharacterPortraits, portraitStyle: style as PortraitStyle };
    await dropStorage(ctx, before, next);
    await ctx.db.patch(doc._id, { config: next, updatedAt: Date.now() });
    return true;
  },
});

/**
 * (D5) Grava o kit de rosto gerado. Só vale se o neutro ainda é o mesmo de quando o kit foi gerado (o dono
 * pode ter regerado o retrato no meio): senão, os recortes vão para o lixo.
 */
export const attachFaceKit = internalMutation({
  args: { businessId: v.id("businesses"), characterId: v.id("characters"), neutro: v.string(), kit: v.any() },
  handler: async (ctx, { businessId, characterId, neutro, kit }): Promise<boolean> => {
    const doc = await ctx.db.get(characterId);
    const faceKit = normalizeFaceKit(kit);
    const fresh = faceKitStorageIds(faceKit);
    const before = doc ? normalizeConfig(doc.config) : null;
    if (!doc || doc.businessId !== businessId || !before || before.portraits?.neutro !== neutro || !faceKit) {
      for (const id of fresh) {
        const sid = ctx.db.system.normalizeId("_storage", id);
        if (sid) await ctx.storage.delete(sid).catch(() => undefined);
      }
      return false;
    }
    const next: CharacterConfig = { ...before, faceKit };
    await dropStorage(ctx, before, next);
    await ctx.db.patch(doc._id, { config: next, updatedAt: Date.now() });
    return true;
  },
});

/** Apaga arquivos temporários (selfie usada no retrato, sobras de uma geração que falhou). */
export const discardFiles = internalMutation({
  args: { storageIds: v.array(v.id("_storage")) },
  handler: async (ctx, { storageIds }) => {
    for (const id of storageIds) await ctx.storage.delete(id).catch(() => undefined);
  },
});
