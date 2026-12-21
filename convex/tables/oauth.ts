// OAuth de provedores externos. Os segredos continuam no cofre `integrations` (AES-GCM);
// aqui ficam só o state efêmero e metadados não secretos do token (validade/escopos).
import { defineTable } from "convex/server";
import { v } from "convex/values";

/** Um negócio que a conta do Google administra. */
export const googleLocalValidator = v.object({
  conta: v.string(),
  local: v.string(),
  nome: v.string(),
  endereco: v.string(),
  placeId: v.optional(v.string()),
  mapsUrl: v.optional(v.string()),
});

/** Metadados da conta do Google na linha `google_business` do cofre (nunca a chave). */
export const googleContaValidator = v.object({
  connectedBy: v.id("users"),
  connectedAt: v.number(),
  local: v.optional(googleLocalValidator),
  /** Vários negócios: esperam o dono tocar no dele. */
  locais: v.optional(v.array(googleLocalValidator)),
  /** Última leitura completa. */
  lidaAt: v.optional(v.number()),
  /** O dono autorizou responder elogio do Google sozinho, e desde quando. */
  sozinhoDesde: v.optional(v.number()),
});

export const oauthTables = {
  // State de uso único: liga o callback sem identidade ao dono que iniciou o fluxo.
  oauthStates: defineTable({
    state: v.string(),
    businessId: v.id("businesses"),
    provider: v.union(v.literal("instagram"), v.literal("google_business")),
    flow: v.optional(v.union(v.literal("instagram_login"), v.literal("unified_login"))),
    userId: v.id("users"),
    expiresAt: v.number(),
    createdAt: v.number(),
    // Voltou da Meta: o código espera (cifrado) até quem iniciou confirmar, com a sessão dele, no site.
    ticket: v.optional(v.string()),
    sealedCode: v.optional(v.object({ cipherText: v.string(), iv: v.string() })),
  })
    .index("by_state", ["state"])
    .index("by_ticket", ["ticket"])
    .index("by_expiresAt", ["expiresAt"]),

  // Metadados da conexão OAuth (NUNCA o access token). Permitem renovar o token certo
  // e auditoria mínima: qual conta externa, quem conectou, escopos devolvidos pela Meta.
  oauthAccounts: defineTable({
    businessId: v.id("businesses"),
    provider: v.literal("instagram"),
    connectedByUserId: v.id("users"),
    externalUserId: v.string(),
    flow: v.optional(v.union(v.literal("instagram_login"), v.literal("unified_login"))),
    clientBusinessId: v.optional(v.string()),
    scopes: v.array(v.string()),
    tokenExpiresAt: v.optional(v.number()),
    tokenChangedAt: v.number(),
    refreshError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_business_provider", ["businessId", "provider"])
    .index("by_provider_expires", ["provider", "tokenExpiresAt"]),
};
