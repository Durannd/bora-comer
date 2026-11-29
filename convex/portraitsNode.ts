"use node";
// Retrato de estúdio do personagem (frente D4): o render 3D salvo no criador (e a selfie, se vier) vai para o
// modelo de imagem do Gemini, que devolve neutro + feliz + falando + piscando no estilo escolhido; aqui o fundo
// é recortado (chroma key em código puro), os quadros são alinhados ao pixel e saem PNG transparentes 1024px.
// Runtime Node: decodificar/recortar 4 imagens 1024² passa do limite de memória do runtime padrão.
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { arrayBufferToBase64 } from "./lib/base64";
import { defaultPortraitStyle } from "./lib/characterCatalog";
import type { PortraitKey, PortraitStyle } from "./lib/contracts/character";
import { hasGemini } from "./lib/gemini";
import { generatePortraitSet, type RefImage } from "./lib/portraitGen";
import { processPortraitSet } from "./lib/portraitImage";
import { PORTRAIT_BUDGET_UNITS } from "./lib/portraitPrompt";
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
      // Guia de identidade: a miniatura 3D salva no criador (storage). Sem ela, só a descrição (e a selfie).
      let render: RefImage | undefined;
      if (row.config.thumbnailStorageId) {
        const blob = await ctx.storage.get(row.config.thumbnailStorageId as Id<"_storage">).catch(() => null);
        if (blob) render = { mimeType: blob.type || "image/png", data: arrayBufferToBase64(await blob.arrayBuffer()) };
      }
      const chosen = style ?? defaultPortraitStyle(row.config);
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
      return { style: chosen, missing: set.failed };
    } finally {
      if (temp.length) await ctx.runMutation(internal.characters.discardFiles, { storageIds: temp }).catch(() => undefined);
    }
  },
});
