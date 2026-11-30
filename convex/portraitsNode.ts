"use node";
// Retrato de estúdio do personagem (frente D4): o render 3D salvo no criador (e a selfie, se vier) vai para o
// modelo de imagem do Gemini, que devolve neutro + feliz + falando + piscando no estilo escolhido; aqui o fundo
// é recortado (chroma key em código puro), os quadros são alinhados ao pixel e saem PNG transparentes 1024px.
// Runtime Node: decodificar/recortar 4 imagens 1024² passa do limite de memória do runtime padrão.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction, type ActionCtx } from "./_generated/server";
import { arrayBufferToBase64 } from "./lib/base64";
import { baseModelOf, defaultPortraitStyle } from "./lib/characterCatalog";
import type { FaceKit, KitPatch, PortraitKey, PortraitStyle } from "./lib/contracts/character";
import { faceKitKind } from "./lib/faceKit";
import { generateFaceKit, type KitPatchOut } from "./lib/faceKitGen";
import { FACE_KIT_BUDGET_UNITS } from "./lib/faceKitPrompt";
import { hasGemini } from "./lib/gemini";
import { generatePortraitSet, type RefImage } from "./lib/portraitGen";
import { processPortraitSet } from "./lib/portraitImage";
import { keyColorFor, PORTRAIT_BUDGET_UNITS } from "./lib/portraitPrompt";
import { decodeImage, encodePng } from "./lib/png";
import { tenantAction } from "./lib/tenancy";

const styleArg = v.union(v.literal("estilizado"), v.literal("realista"), v.literal("mascote"));

export const generate = tenantAction({
  perm: "conteudo_criar",
  args: { characterId: v.id("characters"), style: v.optional(styleArg), selfieStorageId: v.optional(v.id("_storage")) },
  handler: async (ctx, { businessId, characterId, style, selfieStorageId }): Promise<{ style: PortraitStyle; missing: PortraitKey[] }> => {
    const temp: Id<"_storage">[] = [];
    try {
      // A selfie só é apagada se passou pela checagem (foto recém-enviada, fora da biblioteca): o id vem do cliente.
      let selfie: RefImage | undefined;
      if (selfieStorageId) {
        const check = await ctx.runQuery(internal.characters.selfieCheck, { storageId: selfieStorageId });
        if (check.ok || check.apagar) temp.push(selfieStorageId);
        if (!check.ok) throw new ConvexError(check.erro);
        const blob = await ctx.storage.get(selfieStorageId);
        if (!blob) throw new ConvexError("Não achei a foto. Tire de novo.");
        selfie = { mimeType: check.mime, data: arrayBufferToBase64(await blob.arrayBuffer()) };
      }
      const row = await ctx.runQuery(internal.characters.get, { characterId });
      if (!row || row.businessId !== businessId) throw new ConvexError("Personagem não encontrado.");
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || !hasGemini()) throw new ConvexError("O retrato precisa do Gemini configurado.");
      // A foto 3D DESTE personagem (o criador tira na hora e salva antes de chamar) é obrigatória: só com texto o
      // modelo inventava a pessoa, e num avatar Avaturn o texto ainda carregava as peças do boneco de antes
      // (Seu Bora). Sem a foto, erro claro; nunca gerar de outro personagem nem só pela descrição.
      const blob = row.config.thumbnailStorageId
        ? await ctx.storage.get(row.config.thumbnailStorageId as Id<"_storage">).catch(() => null)
        : null;
      if (!blob)
        throw new ConvexError(`Não achei a foto de ${row.config.name} para usar de base. Espere o personagem aparecer no palco e toque em Tentar de novo.`);
      const render: RefImage = { mimeType: blob.type || "image/png", data: arrayBufferToBase64(await blob.arrayBuffer()) };
      // Avatar próprio (Avaturn) não vira bicho: o estilo mascote cai no realista.
      const own = baseModelOf(row.config.baseModel).kind === "proprio";
      const chosen = own && style === "mascote" ? "realista" : (style ?? defaultPortraitStyle(row.config));
      await ctx.runMutation(internal.characters.chargePortraits, { businessId, units: PORTRAIT_BUDGET_UNITS });
      let set: Awaited<ReturnType<typeof generatePortraitSet>>;
      try {
        set = await generatePortraitSet({ apiKey, model: process.env.GEMINI_IMAGE_MODEL, config: row.config, style: chosen, render, selfie });
      } catch (error) {
        console.error("portraits.generate", (error as Error).message);
        throw new ConvexError("Não consegui gerar o retrato agora. Tente de novo em instantes.");
      }
      const processed = processPortraitSet(set.raw.map((r) => decodeImage(r.bytes)));
      const stored: Partial<Record<PortraitKey, Id<"_storage">>> = {};
      for (const [i, img] of processed.entries()) {
        const png = encodePng(img);
        stored[set.raw[i].key] = await ctx.storage.store(new Blob([png as Uint8Array<ArrayBuffer>], { type: "image/png" }));
      }
      const ok = await ctx.runMutation(internal.characters.attachPortraits, {
        businessId,
        characterId,
        portraits: { ...stored, neutro: stored.neutro! },
        style: chosen,
      });
      if (!ok) throw new ConvexError("O personagem foi apagado enquanto o retrato era gerado.");
      // (D5) Kit de rosto (bocas, expressões, piscar) em seguida, em outra ação: se falhar, o retrato fica.
      await ctx.scheduler.runAfter(0, internal.portraitsNode.buildKit, { businessId, characterId });
      return { style: chosen, missing: set.failed };
    } finally {
      if (temp.length) await ctx.runMutation(internal.characters.discardFiles, { storageIds: temp }).catch(() => undefined);
    }
  },
});

// ---------- Kit de rosto (D5) ----------

type KitResult = { mouth: number; upper: number; blink: boolean; failed: string[] };

/**
 * Gera o kit de rosto a partir do retrato neutro salvo (e do "piscando", para o piscar): 10 edições no gerador
 * de imagem, recorte por diferença em JS puro, recortes no storage e o kit gravado no personagem.
 */
async function buildKitFor(ctx: ActionCtx, { businessId, characterId }: { businessId: Id<"businesses">; characterId: Id<"characters"> }): Promise<KitResult> {
  const row = await ctx.runQuery(internal.characters.get, { characterId });
  if (!row || row.businessId !== businessId) throw new ConvexError("Personagem não encontrado.");
  const neutroId = row.config.portraits?.neutro;
  if (!neutroId || neutroId.startsWith("/")) throw new ConvexError("Gere o retrato de estúdio antes do kit de rosto.");
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !hasGemini()) throw new ConvexError("O kit de rosto precisa do Gemini configurado.");
  const load = async (id: string | undefined) => {
    if (!id || id.startsWith("/")) return undefined;
    const blob = await ctx.storage.get(id as Id<"_storage">).catch(() => null);
    return blob ? decodeImage(new Uint8Array(await blob.arrayBuffer())) : undefined;
  };
  const neutral = await load(neutroId);
  if (!neutral) throw new ConvexError("Não achei o retrato neutro. Gere o retrato de novo.");
  const piscando = await load(row.config.portraits?.piscando);
  await ctx.runMutation(internal.characters.chargePortraits, { businessId, units: FACE_KIT_BUDGET_UNITS });
  let out: Awaited<ReturnType<typeof generateFaceKit>>;
  try {
    out = await generateFaceKit({
      apiKey,
      model: process.env.GEMINI_IMAGE_MODEL,
      neutral,
      piscando: piscando && piscando.width === neutral.width ? piscando : undefined,
      kind: faceKitKind(row.config, row.config.portraitStyle),
      key: keyColorFor(row.config).rgb,
    });
  } catch (error) {
    console.error("portraits.kit", (error as Error).message);
    throw new ConvexError("Não consegui montar as expressões do rosto agora. Tente de novo em instantes.");
  }
  const stored: string[] = [];
  const store = async (p: KitPatchOut): Promise<KitPatch> => {
    const id = await ctx.storage.store(new Blob([p.png as Uint8Array<ArrayBuffer>], { type: "image/png" }));
    stored.push(id);
    return { src: id, box: p.box };
  };
  try {
    const kit: FaceKit = { size: out.size, kind: out.kind, mouth: {}, upper: {} };
    for (const [k, p] of Object.entries(out.mouth)) kit.mouth[k as keyof FaceKit["mouth"]] = await store(p!);
    for (const [k, p] of Object.entries(out.upper)) kit.upper[k as keyof FaceKit["upper"]] = await store(p!);
    if (out.blink) kit.blink = await store(out.blink);
    const ok = await ctx.runMutation(internal.characters.attachFaceKit, { businessId, characterId, neutro: neutroId, kit });
    if (!ok) throw new ConvexError("O retrato mudou enquanto o kit era gerado. Gere de novo.");
  } catch (error) {
    // attachFaceKit já apaga os recortes quando recusa; aqui só o que sobrou de um erro no meio.
    if (!(error instanceof ConvexError)) await ctx.runMutation(internal.characters.discardFiles, { storageIds: stored as Id<"_storage">[] }).catch(() => undefined);
    throw error;
  }
  return { mouth: Object.keys(out.mouth).length, upper: Object.keys(out.upper).length, blink: Boolean(out.blink), failed: out.failed };
}

/** Agendada logo depois do retrato: erro só no log (o retrato continua valendo; o Reel usa o modo D4). */
export const buildKit = internalAction({
  args: { businessId: v.id("businesses"), characterId: v.id("characters") },
  handler: async (ctx, args): Promise<KitResult | null> => {
    try {
      return await buildKitFor(ctx, args);
    } catch (error) {
      console.warn("portraits.buildKit", (error as Error).message);
      return null;
    }
  },
});

/** "Gerar expressões" do criador (personagens com retrato antigo, sem kit, ou para refazer). */
export const generateKit = tenantAction({
  perm: "conteudo_criar",
  args: { characterId: v.id("characters") },
  handler: async (ctx, { businessId, characterId }): Promise<KitResult> => buildKitFor(ctx, { businessId, characterId }),
});
