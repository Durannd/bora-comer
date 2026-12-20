// Diário do dia: o dono conta (voz ou texto) o que tem, o que acabou, eventos e clima; Nina, Maya e o
// copiloto leem o "Contexto do dia". Áudio nunca fica guardado: é transcrito e apagado na mesma action.
// Convidado da demo: as anotações dele só aparecem para ele (e só entram nos posts/planos que ele pedir).
import { corta } from "./lib/text";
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
  TAGS_PROMPT,
  TAGS_SCHEMA,
  TRANSCRIBE_PROMPT,
  TRANSCRIBE_SCHEMA,
  visibleTo,
  type DiaryTags,
} from "./lib/diary";
import { geminiJson, hasGemini } from "./lib/gemini";
import { assertBudget, consumeBudget } from "./lib/protect";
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
  const text = corta(args.text.replace(/\s+/g, " ").trim(), MAX_DIARY_CHARS);
  if (!text) throw new ConvexError("Escreva ou grave o que quer anotar.");
  const now = Date.now();
  const mine = (await todayEntries(ctx, args.businessId, now)).filter((e) => e.userId === args.userId);
  if (mine.length >= MAX_ENTRIES_PER_DAY) throw new ConvexError("Limite de anotações de hoje atingido.");
  // Toda falha antes da primeira escrita (o copiloto captura o erro e a mutation segue).
  if (hasGemini()) await consumeBudget(ctx, args.businessId, 1);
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
  if (hasGemini()) await ctx.scheduler.runAfter(0, internal.diary.extractTags, { entryId: id });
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
  perm: "diario_escrever",
  args: { text: v.string(), kind: kindArg },
  handler: async (ctx, { businessId, text, kind }) => insertDiaryEntry(ctx, { businessId, userId: ctx.tenant.userId, text, kind }),
});

export const remove = docMutation(
  "diaryEntries",
  "entryId",
)({
  perm: "diario_escrever",
  args: {},
  handler: async (ctx) => {
    // Cada um apaga a própria anotação; num negócio real a equipe também apaga as dos outros.
    const own = ctx.doc.userId === ctx.tenant.userId;
    if (!own && (ctx.tenant.business.isDemo || !STAFF.includes(ctx.tenant.role))) throw new ConvexError("Item não encontrado.");
    await ctx.db.delete(ctx.doc._id);
  },
});

/** URL de upload do áudio. Sem orçamento no dia, avisa antes de enviar; quem cobra é a transcrição. */
export const generateAudioUploadUrl = tenantMutation({
  perm: "copiloto_usar",
  args: {},
  handler: async (ctx, { businessId }) => {
    await assertBudget(ctx, businessId, 1);
    return ctx.storage.generateUploadUrl();
  },
});

/** Uma unidade por transcrição, cobrada junto da chamada ao Gemini (e não da URL de envio). */
export const chargeTranscription = internalMutation({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => consumeBudget(ctx, businessId, 1),
});

/**
 * Transcreve o áudio recém-enviado e APAGA o arquivo (sempre, mesmo se o Gemini falhar).
 * O texto volta para o campo do copiloto: o dono revisa antes de enviar ou anotar no diário.
 */
export const transcribe = tenantAction({
  perm: "copiloto_usar",
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { businessId, storageId }): Promise<{ text: string }> => {
    const check = await ctx.runQuery(internal.diary.audioCheck, { storageId });
    if (!check.ok) throw new ConvexError(check.erro);
    try {
      const blob = await ctx.storage.get(storageId).catch(() => null);
      if (!blob) throw new ConvexError("Não achei o áudio. Grave de novo.");
      if (hasGemini()) await ctx.runMutation(internal.diary.chargeTranscription, { businessId });
      return { text: await transcribeAudio(await blob.arrayBuffer(), check.mime) };
    } finally {
      // Privacidade: o áudio cru nunca fica guardado.
      await ctx.storage.delete(storageId).catch(() => undefined);
    }
  },
});

/**
 * Transcrição do áudio em memória (tela do copiloto e áudio do WhatsApp, que nunca vai para o storage).
 * Erros sempre como ConvexError com texto amigável. O orçamento é consumido por quem chama.
 */
export async function transcribeAudio(bytes: ArrayBuffer, mime: string): Promise<string> {
  if (!hasGemini()) throw new ConvexError("A transcrição precisa do Gemini configurado. Digite o texto por enquanto.");
  try {
    const out = await geminiJson<{ texto: string }>({
      system: TRANSCRIBE_PROMPT,
      parts: [{ inlineData: { mimeType: mime, data: arrayBufferToBase64(bytes) } }, { text: "Transcreva o áudio acima." }],
      schema: TRANSCRIBE_SCHEMA,
      temperature: 0,
      maxOutputTokens: 1200,
      timeoutMs: 45000,
      retries: 1,
    });
    const text = cleanTranscript(out.texto);
    if (!text) throw new ConvexError("Não entendi o áudio. Tente falar mais perto do microfone.");
    return text;
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    console.error("diary.transcribe", (error as Error).message);
    throw new ConvexError("Não consegui transcrever agora. Tente de novo ou digite o texto.");
  }
}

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

/** Etiquetas pelo Gemini (barato: resposta curta). Na dúvida, "acabou". */
export const extractTags = internalAction({
  args: { entryId: v.id("diaryEntries") },
  handler: async (ctx, { entryId }): Promise<void> => {
    const entry = await ctx.runQuery(internal.diary.getEntry, { entryId });
    if (!entry || !hasGemini()) return;
    try {
      const out = await geminiJson<DiaryTags>({
        system: TAGS_PROMPT,
        parts: [{ text: JSON.stringify({ anotacao: entry.text }) }],
        schema: TAGS_SCHEMA,
        temperature: 0,
        maxOutputTokens: 400,
        timeoutMs: 20000,
        retries: 1,
      });
      // Vale a leitura do Gemini; só "acabou" soma com a determinística (errar para o lado seguro).
      const g = normalizeTags(out);
      const tags = normalizeTags({ ...g, acabou: [...g.acabou, ...entry.tags.acabou], clima: g.clima ?? entry.tags.clima });
      await ctx.runMutation(internal.diary.patchTags, { entryId, tags });
    } catch {
      // Ficam as etiquetas determinísticas.
    }
  },
});
