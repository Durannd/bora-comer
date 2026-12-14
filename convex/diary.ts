// Diário do dia: o dono conta (voz ou texto) o que tem, o que acabou, eventos e clima; Nina, Maya e o
// copiloto leem o "Contexto do dia". Áudio nunca fica guardado: é transcrito e apagado na mesma action.
// Convidado da demo: as anotações dele só aparecem para ele (e só entram nos posts/planos que ele pedir).
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalAction, internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import {
  audioMime,
  cheapTags,
  cleanTranscript,
  dayKey,
  diaryExpiry,
  diarySummary,
  isFromToday,
  MAX_AUDIO_AGE_MS,
  MAX_AUDIO_BYTES,
  MAX_DIARY_CHARS,
  mergeTags,
  normalizeTags,
  TAGS_SCHEMA,
  tagsPromptFor,
  transcribePromptFor,
  TRANSCRIBE_SCHEMA,
  visibleTo,
  type DiaryTags,
} from "./lib/diary";
import { canUseGeminiMedia, hasLlm, isLlmCapabilityError, llmJson } from "./lib/llm";
import { businessTypeOf } from "./lib/vertical";
import { consumeBudget } from "./lib/protect";
import { docMutation, membershipOf, STAFF, tenantAction, tenantMutation, tenantQuery, type Role } from "./lib/tenancy";

/** Anotações por pessoa por dia (o diário é curto; isso também segura abuso na demo). */
const MAX_ENTRIES_PER_DAY = 30;

const kindArg = v.union(v.literal("voz"), v.literal("texto"));

async function todayEntries(ctx: QueryCtx | MutationCtx, businessId: Id<"businesses">, now = Date.now()) {
  const rows = await ctx.db
    .query("diaryEntries")
    .withIndex("by_business_day", (q) => q.eq("businessId", businessId).eq("day", dayKey(now)))
    .take(200);
  return rows.filter((e) => isFromToday(e, now));
}

/** Anotações de hoje que este leitor pode ver (sem leitor na demo = nenhuma). */
export async function diaryFor(
  ctx: QueryCtx | MutationCtx,
  businessId: Id<"businesses">,
  viewer: { userId?: Id<"users"> | null; role?: Role | null },
): Promise<Doc<"diaryEntries">[]> {
  const business = await ctx.db.get(businessId);
  if (!business) return [];
  return visibleTo(await todayEntries(ctx, businessId), { ...viewer, isDemo: Boolean(business.isDemo) });
}

/** Grava a anotação (tela do copiloto e ferramenta `registrar_no_diario`). Etiquetas baratas já na hora. */
export async function insertDiaryEntry(
  ctx: MutationCtx,
  args: { businessId: Id<"businesses">; userId: Id<"users">; text: string; kind: "voz" | "texto" },
): Promise<Id<"diaryEntries">> {
  const text = args.text.replace(/\s+/g, " ").trim().slice(0, MAX_DIARY_CHARS);
  if (!text) throw new ConvexError("Escreva ou grave o que quer anotar.");
  const now = Date.now();
  const mine = (await todayEntries(ctx, args.businessId, now)).filter((e) => e.userId === args.userId);
  if (mine.length >= MAX_ENTRIES_PER_DAY) throw new ConvexError("Limite de anotações de hoje atingido.");
  // Toda falha antes da primeira escrita (o copiloto captura o erro e a mutation segue).
  if (hasLlm()) await consumeBudget(ctx, args.businessId, 1);
  // Limpeza barata: as vencidas deste negócio saem a cada nova anotação.
  const expired = await ctx.db
    .query("diaryEntries")
    .withIndex("by_business_expires", (q) => q.eq("businessId", args.businessId).lt("expiresAt", now))
    .take(20);
  for (const e of expired) await ctx.db.delete(e._id);
  const id = await ctx.db.insert("diaryEntries", {
    businessId: args.businessId,
    userId: args.userId,
    text,
    kind: args.kind,
    tags: cheapTags(text),
    day: dayKey(now),
    createdAt: now,
    expiresAt: diaryExpiry(now),
  });
  if (hasLlm()) await ctx.scheduler.runAfter(0, internal.diary.extractTags, { entryId: id });
  return id;
}

// ---------- API pública ----------

export const today = tenantQuery({
  args: {},
  handler: async (ctx, { businessId }) => {
    const rows = await diaryFor(ctx, businessId, ctx.tenant);
    return {
      entries: rows
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((e) => ({ _id: e._id, text: e.text, kind: e.kind, tags: e.tags, createdAt: e.createdAt, mine: e.userId === ctx.tenant.userId })),
      tags: mergeTags(rows),
    };
  },
});

export const add = tenantMutation({
  args: { text: v.string(), kind: kindArg },
  handler: async (ctx, { businessId, text, kind }) => insertDiaryEntry(ctx, { businessId, userId: ctx.tenant.userId, text, kind }),
});

export const remove = docMutation(
  "diaryEntries",
  "entryId",
)({
  args: {},
  handler: async (ctx) => {
    // Cada um apaga a própria anotação; num negócio real a equipe também apaga as dos outros.
    const own = ctx.doc.userId === ctx.tenant.userId;
    if (!own && (ctx.tenant.business.isDemo || !STAFF.includes(ctx.tenant.role))) throw new ConvexError("Item não encontrado.");
    await ctx.db.delete(ctx.doc._id);
  },
});

/** URL de upload do áudio (uma unidade do orçamento: a transcrição chama o LLM). */
export const generateAudioUploadUrl = tenantMutation({
  args: {},
  handler: async (ctx, { businessId }) => {
    if (!canUseGeminiMedia()) throw new ConvexError("A transcrição de voz precisa do Gemini disponível para mídia. Digite o texto por enquanto.");
    await consumeBudget(ctx, businessId, 1);
    return ctx.storage.generateUploadUrl();
  },
});

/**
 * Transcreve o áudio recém-enviado e APAGA o arquivo (sempre, mesmo se o LLM falhar).
 * O texto volta para o campo do copiloto: o dono revisa antes de enviar ou anotar no diário.
 */
export const transcribe = tenantAction({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }): Promise<{ text: string }> => {
    const check = await ctx.runQuery(internal.diary.audioCheck, { storageId });
    if (!check.ok) throw new ConvexError(check.erro);
    try {
      if (!canUseGeminiMedia()) throw new ConvexError("A transcrição de voz precisa do Gemini disponível para mídia. Digite o texto por enquanto.");
      const blob = await ctx.storage.get(storageId);
      if (!blob) throw new ConvexError("Não achei o áudio. Grave de novo.");
      const data = arrayBufferToBase64(await blob.arrayBuffer());
      const out = await llmJson<{ texto: string }>({
        system: transcribePromptFor(businessTypeOf(ctx.tenant.business)),
        parts: [{ inlineData: { mimeType: check.mime, data } }, { text: "Transcreva o áudio acima." }],
        schema: TRANSCRIBE_SCHEMA,
        temperature: 0,
        maxOutputTokens: 1200,
        timeoutMs: 45000,
        retries: 1,
      });
      const text = cleanTranscript(out.texto);
      if (!text) throw new ConvexError("Não entendi o áudio. Tente falar mais perto do microfone.");
      return { text };
    } catch (error) {
      if (error instanceof ConvexError) throw error;
      if (isLlmCapabilityError(error)) {
        throw new ConvexError("A transcrição de áudio ainda não é suportada pelo Anthropic. Configure o Gemini ou digite o texto.");
      }
      console.error("diary.transcribe", (error as Error).message);
      throw new ConvexError("Não consegui transcrever agora. Tente de novo ou digite o texto.");
    } finally {
      // Privacidade: o áudio cru nunca fica guardado.
      await ctx.storage.delete(storageId).catch(() => undefined);
    }
  },
});

// ---------- Internos ----------

/**
 * Só áudio recém-enviado e pequeno, que não é mídia de nenhum negócio: impede usar `transcribe` para ler
 * (e apagar) um arquivo que não é um áudio do diário.
 */
export const audioCheck = internalQuery({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }): Promise<{ ok: true; mime: string } | { ok: false; erro: string }> => {
    const meta = await ctx.db.system.get(storageId);
    if (!meta) return { ok: false, erro: "Não achei o áudio. Grave de novo." };
    const mime = audioMime(meta.contentType);
    if (!mime) return { ok: false, erro: "Arquivo não é um áudio." };
    if (meta.size > MAX_AUDIO_BYTES) return { ok: false, erro: "Áudio longo demais (até 60 segundos)." };
    if (Date.now() - meta._creationTime > MAX_AUDIO_AGE_MS) return { ok: false, erro: "Esse áudio expirou. Grave de novo." };
    const media = await ctx.db
      .query("media")
      .withIndex("by_storage", (q) => q.eq("storageId", storageId))
      .first();
    if (media) return { ok: false, erro: "Arquivo não é um áudio." };
    return { ok: true, mime };
  },
});

/**
 * Contexto do dia para os motores (Nina, Maya, copiloto). `userId` = quem pediu; sem ele, na demo, nada
 * (o ciclo agendado não mistura a anotação de um visitante no plano de todos).
 */
export const forEngine = internalQuery({
  args: { businessId: v.id("businesses"), userId: v.optional(v.id("users")) },
  handler: async (
    ctx,
    { businessId, userId },
  ): Promise<{ count: number; tags: DiaryTags; summary: string; guestUserId: Id<"users"> | null }> => {
    const member = userId ? await membershipOf(ctx, userId, businessId) : null;
    const rows = await diaryFor(ctx, businessId, { userId: member ? userId : null, role: member?.role ?? null });
    const tags = mergeTags(rows);
    // Quem pediu é convidado da demo? (o post dele fica privado, igual à biblioteca por visitante)
    return { count: rows.length, tags, summary: diarySummary(tags), guestUserId: member?.role === "convidado" ? member.userId : null };
  },
});

export const getEntry = internalQuery({
  args: { entryId: v.id("diaryEntries") },
  handler: async (ctx, { entryId }) => ctx.db.get(entryId),
});

export const patchTags = internalMutation({
  args: {
    entryId: v.id("diaryEntries"),
    tags: v.object({
      disponivel: v.array(v.string()),
      acabou: v.array(v.string()),
      eventos: v.array(v.string()),
      clima: v.optional(v.string()),
    }),
  },
  handler: async (ctx, { entryId, tags }) => {
    if (await ctx.db.get(entryId)) await ctx.db.patch(entryId, { tags });
  },
});

/** Etiquetas pelo LLM (barato: resposta curta). Na dúvida, "acabou". */
export const extractTags = internalAction({
  args: { entryId: v.id("diaryEntries") },
  handler: async (ctx, { entryId }): Promise<void> => {
    const entry = await ctx.runQuery(internal.diary.getEntry, { entryId });
    if (!entry || !hasLlm()) return;
    const business = await ctx.runQuery(internal.businesses.get, { businessId: entry.businessId });
    try {
      const out = await llmJson<DiaryTags>({
        system: tagsPromptFor(businessTypeOf(business)),
        parts: [{ text: JSON.stringify({ anotacao: entry.text }) }],
        schema: TAGS_SCHEMA,
        temperature: 0,
        maxOutputTokens: 400,
        timeoutMs: 20000,
        retries: 1,
      });
      // Vale a leitura do LLM; só "acabou" soma com a determinística (errar para o lado seguro).
      const g = normalizeTags(out);
      const tags = normalizeTags({ ...g, acabou: [...g.acabou, ...entry.tags.acabou], clima: g.clima ?? entry.tags.clima });
      await ctx.runMutation(internal.diary.patchTags, { entryId, tags });
    } catch {
      // Ficam as etiquetas determinísticas.
    }
  },
});
