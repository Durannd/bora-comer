// Arquivo cujo id veio do cliente: o id sozinho não prova nada. Só vale um envio recente que ainda não é mídia
// da biblioteca de ninguém; sem isto, um id de outro negócio viraria URL pública ou seria apagado.
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** As telas gravam logo depois do envio; uma hora cobre conexão lenta. */
export const FRESH_UPLOAD_MS = 60 * 60 * 1000;

export async function isFreshUpload(
  ctx: Pick<QueryCtx | MutationCtx, "db">,
  storageId: Id<"_storage">,
  type?: "image/" | "video/",
  now = Date.now(),
): Promise<boolean> {
  const meta = await ctx.db.system.get(storageId);
  if (!meta || now - meta._creationTime > FRESH_UPLOAD_MS) return false;
  if (type && meta.contentType && !meta.contentType.startsWith(type)) return false;
  const media = await ctx.db
    .query("media")
    .withIndex("by_storage", (q) => q.eq("storageId", storageId))
    .first();
  return media === null;
}
