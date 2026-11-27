// Chaves das fontes: primeiro a do cliente (cofre cifrado em `integrations`), depois a do servidor (env).
// Compartilhado pela coleta (ingest/sync), pela publicação (posts) e pelo Analytics do Instagram.
import type { Doc } from "../_generated/dataModel";
import { cipherContext, ENV_FALLBACK, type Provider } from "../integrations";
import { decryptSecret } from "../lib/crypto";

export type Rows = Doc<"integrations">[];
type Business = Pick<Doc<"businesses">, "slug">;

export async function secretFor(rows: Rows, business: Business, provider: Provider): Promise<string | null> {
  const row = rows.find((r) => r.provider === provider);
  if (row?.cipherText && row.iv) {
    return decryptSecret({ cipherText: row.cipherText, iv: row.iv }, process.env.INTEGRATIONS_KEY, cipherContext(business.slug, provider));
  }
  const envName = ENV_FALLBACK[provider];
  return (envName && process.env[envName]) || null;
}

export const hasSecret = (rows: Rows, provider: Provider) => {
  const envName = ENV_FALLBACK[provider];
  return Boolean(rows.find((r) => r.provider === provider)?.cipherText || (envName && process.env[envName]));
};

export const cfg = (rows: Rows, provider: Provider) => rows.find((r) => r.provider === provider)?.config ?? {};

export const igUserIdOf = (rows: Rows) => cfg(rows, "instagram").igUserId ?? process.env.IG_USER_ID;

export type InstagramCreds = { token: string; igUserId: string; source: "cliente" | "servidor" };

/**
 * Par coerente token + conta: o token colado pelo dono vai com o ID colado pelo dono; o token do
 * servidor (IG_ACCESS_TOKEN) com IG_USER_ID (ou o ID colado). Sem par completo → null (modo simulado).
 */
export async function instagramCreds(rows: Rows, business: Business): Promise<InstagramCreds | null> {
  const row = rows.find((r) => r.provider === "instagram");
  if (row?.cipherText && row.iv) {
    const igUserId = row.config?.igUserId;
    if (!igUserId) return null;
    const token = await secretFor(rows, business, "instagram");
    return token ? { token, igUserId, source: "cliente" } : null;
  }
  const token = process.env.IG_ACCESS_TOKEN;
  const igUserId = row?.config?.igUserId ?? process.env.IG_USER_ID;
  return token && igUserId ? { token, igUserId, source: "servidor" } : null;
}

/** Só o booleano (sem decifrar): há credencial do Instagram para este negócio? */
export function hasInstagram(rows: Rows): boolean {
  const row = rows.find((r) => r.provider === "instagram");
  if (row?.cipherText) return Boolean(row.config?.igUserId);
  return Boolean(process.env.IG_ACCESS_TOKEN && (row?.config?.igUserId ?? process.env.IG_USER_ID));
}
