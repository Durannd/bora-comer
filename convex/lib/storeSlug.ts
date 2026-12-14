// Slug público da vitrine é identificador de URL amigável, não segredo nem capability. Para o
// comprador, maiúsculas/minúsculas não devem decidir se a loja existe; o valor gravado segue canônico.
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel, Doc } from "../_generated/dataModel";

export function cleanStoreSlug(slug: string): string {
  return slug.trim().slice(0, 80);
}

export async function businessByStoreSlug(db: GenericDatabaseReader<DataModel>, slug: string): Promise<Doc<"businesses"> | null> {
  const raw = cleanStoreSlug(slug);
  if (!raw) return null;
  const exact = await db
    .query("businesses")
    .withIndex("by_store_slug", (q) => q.eq("storeSlug", raw))
    .first();
  if (exact) return exact;
  const normalized = raw.toLowerCase();
  if (normalized === raw) return null;
  return db
    .query("businesses")
    .withIndex("by_store_slug", (q) => q.eq("storeSlug", normalized))
    .first();
}
