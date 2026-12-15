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
  const byStoreSlug = async (value: string) =>
    db
      .query("businesses")
      .withIndex("by_store_slug", (q) => q.eq("storeSlug", value))
      .first();
  // O namespace público explícito tem precedência. O slug interno é só fallback de negócio
  // antigo/novo que ainda não abriu a loja; nunca rouba um endereço já reservado por storeSlug.
  const exact = await byStoreSlug(raw);
  if (exact) return exact;
  const normalized = raw.toLowerCase();
  if (normalized !== raw) {
    const insensitive = await byStoreSlug(normalized);
    if (insensitive) return insensitive;
  }
  const byInternalSlug = async (value: string) =>
    db
      .query("businesses")
      .withIndex("by_slug", (q) => q.eq("slug", value))
      .first();
  const internal = await byInternalSlug(raw);
  if (internal) return internal;
  return normalized === raw ? null : byInternalSlug(normalized);
}
