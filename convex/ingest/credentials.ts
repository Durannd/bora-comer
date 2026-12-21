// Chaves das fontes: primeiro a do cliente (cofre cifrado em `integrations`), depois a do servidor (env).
// Compartilhado pela coleta (ingest/sync), pela publicação (posts) e pelo Analytics do Instagram.
//
// Multi-tenant: a chave do servidor do Instagram (IG_ACCESS_TOKEN + IG_USER_ID) é UMA conta real —
// só o tenant da demo pode usá-la. Places/Apify/Firecrawl do servidor só consultam dados públicos
// (custam, mas não misturam dados entre clientes), então continuam valendo para todos.
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { cipherContext, envFallback, legacyCipherContext, type Provider } from "../integrations";
import { decryptSecret } from "../lib/crypto";
import { pickFbCreds, type FbCreds } from "../lib/music";

export type Rows = Doc<"integrations">[];
type Business = Pick<Doc<"businesses">, "_id" | "slug" | "isDemo">;

export { envFallback };

export async function secretFor(rows: Rows, business: Business, provider: Provider): Promise<string | null> {
  const row = rows.find((r) => r.provider === provider);
  if (row?.cipherText && row.iv) {
    const payload = { cipherText: row.cipherText, iv: row.iv };
    try {
      return await decryptSecret(payload, process.env.INTEGRATIONS_KEY, cipherContext(business._id, provider));
    } catch (error) {
      // Linhas gravadas antes do multi-tenant usavam o slug como dado autenticado.
      try {
        return await decryptSecret(payload, process.env.INTEGRATIONS_KEY, legacyCipherContext(business.slug, provider));
      } catch {
        throw error;
      }
    }
  }
  const envName = envFallback(provider, business);
  return (envName && process.env[envName]) || null;
}

export const hasSecret = (rows: Rows, provider: Provider, business: Pick<Doc<"businesses">, "isDemo">) => {
  const envName = envFallback(provider, business);
  return Boolean(rows.find((r) => r.provider === provider)?.cipherText || (envName && process.env[envName]));
};

export const cfg = (rows: Rows, provider: Provider) => rows.find((r) => r.provider === provider)?.config ?? {};

export const igUserIdOf = (rows: Rows, business: Pick<Doc<"businesses">, "isDemo">) =>
  cfg(rows, "instagram").igUserId ?? (business.isDemo ? process.env.IG_USER_ID : undefined);

export type InstagramCreds = { token: string; igUserId: string; source: "cliente" | "servidor" };

/**
 * Par coerente token + conta: o token colado pelo dono vai com o ID colado pelo dono; o token do
 * servidor (IG_ACCESS_TOKEN) com IG_USER_ID (ou o ID colado) — e só na demo. Sem par completo → null (modo simulado).
 */
export async function instagramCreds(rows: Rows, business: Business): Promise<InstagramCreds | null> {
  const row = rows.find((r) => r.provider === "instagram");
  if (row?.cipherText && row.iv) {
    const igUserId = row.config?.igUserId;
    if (!igUserId) return null;
    const token = await secretFor(rows, business, "instagram");
    return token ? { token, igUserId, source: "cliente" } : null;
  }
  if (!business.isDemo) return null;
  const token = process.env.IG_ACCESS_TOKEN;
  const igUserId = row?.config?.igUserId ?? process.env.IG_USER_ID;
  return token && igUserId ? { token, igUserId, source: "servidor" } : null;
}

/** Só o booleano (sem decifrar): há credencial do Instagram para este negócio? */
export function hasInstagram(rows: Rows, business: Pick<Doc<"businesses">, "isDemo">): boolean {
  const row = rows.find((r) => r.provider === "instagram");
  if (row?.cipherText) return Boolean(row.config?.igUserId);
  if (!business.isDemo) return false;
  return Boolean(process.env.IG_ACCESS_TOKEN && (row?.config?.igUserId ?? process.env.IG_USER_ID));
}

/** Token do Instagram Login antigo (IG…): publica, mas não alcança as músicas. */
const semMusica = (token: string) => /^IG/.test(token.trim());

/**
 * Par que alcança a Audio API (músicas do Instagram no Reel). Vale a conexão que o dono já fez pelo Login
 * Unificado; o par próprio (instagram_fb, ou IG_FB_* na demo) vem antes quando existe. O Instagram Login antigo
 * não serve: a Meta não abre as músicas para ele.
 */
export async function instagramFbCreds(rows: Rows, business: Business): Promise<FbCreds | null> {
  const row = rows.find((r) => r.provider === "instagram_fb");
  const hasClientRow = Boolean(row?.cipherText && row.iv);
  const clientToken = hasClientRow ? await secretFor(rows, business, "instagram_fb").catch(() => null) : null;
  const proprio = pickFbCreds(
    { clientToken, clientIgUserId: row?.config?.igUserId, hasClientRow, isDemo: Boolean(business.isDemo) },
    { IG_FB_ACCESS_TOKEN: process.env.IG_FB_ACCESS_TOKEN, IG_FB_USER_ID: process.env.IG_FB_USER_ID },
  );
  if (proprio || hasClientRow) return proprio;
  const ig = await instagramCreds(rows, business).catch(() => null);
  return ig && !semMusica(ig.token) ? ig : null;
}

/** Só o booleano (sem decifrar): as músicas do Instagram estão ao alcance deste negócio? */
export async function temMusica(db: QueryCtx["db"], rows: Rows, business: Pick<Doc<"businesses">, "_id" | "isDemo">): Promise<boolean> {
  const row = rows.find((r) => r.provider === "instagram_fb");
  if (row?.cipherText) return Boolean(row.config?.igUserId);
  if (business.isDemo && process.env.IG_FB_ACCESS_TOKEN && process.env.IG_FB_USER_ID) return true;
  if (!hasInstagram(rows, business)) return false;
  if (!rows.some((r) => r.provider === "instagram" && r.cipherText)) return !semMusica(process.env.IG_ACCESS_TOKEN ?? "IG");
  const conta = await db
    .query("oauthAccounts")
    .withIndex("by_business_provider", (q) => q.eq("businessId", business._id).eq("provider", "instagram"))
    .unique();
  return conta?.flow === "unified_login";
}
