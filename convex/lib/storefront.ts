// Configuração pública da vitrine/cardápio do Ravi Close.
// Os ids são pequenos e estáveis porque viram literais no schema e contrato público.
import { v } from "convex/values";

export const STOREFRONT_TEMPLATES = ["balcao", "editorial", "vitrine"] as const;
export type StorefrontTemplate = (typeof STOREFRONT_TEMPLATES)[number];

export const STOREFRONT_MOTIONS = ["minimo", "suave", "expressivo"] as const;
export type StorefrontMotion = (typeof STOREFRONT_MOTIONS)[number];

export const STORE_MODES = ["venda", "vitrine"] as const;
export type StoreMode = (typeof STORE_MODES)[number];

export const storefrontTemplateValidator = v.union(v.literal("balcao"), v.literal("editorial"), v.literal("vitrine"));
export const storefrontMotionValidator = v.union(v.literal("minimo"), v.literal("suave"), v.literal("expressivo"));
export const storeModeValidator = v.union(v.literal("venda"), v.literal("vitrine"));

export const storeThemeValidator = v.object({
  template: storefrontTemplateValidator,
  motion: storefrontMotionValidator,
});

export type StoreTheme = {
  template: StorefrontTemplate;
  motion: StorefrontMotion;
};

export const DEFAULT_STORE_THEME: StoreTheme = { template: "balcao", motion: "suave" };

export function isStorefrontTemplate(value: unknown): value is StorefrontTemplate {
  return typeof value === "string" && (STOREFRONT_TEMPLATES as readonly string[]).includes(value);
}

export function isStorefrontMotion(value: unknown): value is StorefrontMotion {
  return typeof value === "string" && (STOREFRONT_MOTIONS as readonly string[]).includes(value);
}

export function isStoreMode(value: unknown): value is StoreMode {
  return typeof value === "string" && (STORE_MODES as readonly string[]).includes(value);
}

/** Lojas antigas não têm tema salvo: entram no template de conversão com movimento suave. */
export function storeThemeOf(business: { storeTheme?: StoreTheme | null } | null | undefined): StoreTheme {
  const theme = business?.storeTheme;
  return {
    template: isStorefrontTemplate(theme?.template) ? theme.template : DEFAULT_STORE_THEME.template,
    motion: isStorefrontMotion(theme?.motion) ? theme.motion : DEFAULT_STORE_THEME.motion,
  };
}

/** Compatibilidade: negócio antigo é loja de venda; o modo vitrine passa a existir só por escolha explícita. */
export function storeModeOf(business: { storeMode?: StoreMode | null } | null | undefined): StoreMode {
  return isStoreMode(business?.storeMode) ? business.storeMode : "venda";
}

export function checkoutEnabledFor(business: { storeMode?: StoreMode | null; salesWallet?: unknown } | null | undefined): boolean {
  return storeModeOf(business) === "venda" && Boolean(business?.salesWallet);
}
