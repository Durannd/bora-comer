"use node";
// "Melhorar foto" fiel (QA-C2 G1): luz, cor e nitidez ajustadas nos pixels da foto real, sem IA generativa.
// Runtime Node: decodificar/codificar uma foto de celular passa do limite de memória do runtime padrão, e o
// codificador do jpeg-js devolve Buffer.
import { ConvexError, v } from "convex/values";
import jpeg from "jpeg-js";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";
import { applyOrientation, autoFix, jpegOrientation } from "./lib/photoFix";
import { decodeImage } from "./lib/png";

/** Lê a foto do storage, ajusta e grava a versão nova (JPEG). Mesmo enquadramento garantido. */
export const enhance = internalAction({
  args: { storageId: v.id("_storage"), issues: v.array(v.string()) },
  handler: async (ctx, { storageId, issues }): Promise<{ storageId: Id<"_storage">; contentType: string; width: number; height: number }> => {
    const blob = await ctx.storage.get(storageId);
    if (!blob) throw new ConvexError("Não achei o arquivo dessa foto. Envie de novo.");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let decoded;
    try {
      decoded = applyOrientation(decodeImage(bytes), jpegOrientation(bytes));
    } catch {
      throw new ConvexError("Não consegui abrir essa foto para ajustar (o formato não é JPEG nem PNG). Mande a foto de novo em JPEG.");
    }
    const { image } = autoFix(decoded, issues);
    const out = jpeg.encode({ data: image.data, width: image.width, height: image.height }, 90);
    const id = await ctx.storage.store(new Blob([new Uint8Array(out.data)], { type: "image/jpeg" }));
    return { storageId: id, contentType: "image/jpeg", width: image.width, height: image.height };
  },
});
