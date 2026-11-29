// Validators do roteiro do personagem no post (posts.characterScript). Arquivo separado: o schema não
// pode importar reelCharacter (que puxa _generated/api).
import { v } from "convex/values";

export const characterLineValidator = v.object({
  slot: v.union(v.literal("gancho"), v.literal("pip"), v.literal("cta")),
  takeIndex: v.optional(v.number()),
  text: v.string(),
  expression: v.optional(v.union(v.literal("feliz"), v.literal("surpreso"), v.literal("piscadinha"), v.literal("neutro"))),
  audioStorageId: v.optional(v.string()),
  audioMs: v.optional(v.number()),
});
export const characterScriptValidator = v.object({
  characterId: v.string(),
  lines: v.array(characterLineValidator),
  reason: v.string(),
});
