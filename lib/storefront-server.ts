// Carga e validação da vitrine pública do Ravi Close, compartilhada pelas rotas server-side
// /loja/[slug] (vitrine com checkout) e /agente/[slug] (conversa direta com o assistente).
// Só roda no servidor do Next: closeGet usa LINKS_SECRET, que nunca vai para o navegador.
import { cache } from "react";
import { closeGet } from "@/lib/close-server";
import type { CatalogAvailability, PublicCatalogItem, PublicStore } from "@/lib/close-types";

export type PublicStoreLoad = { store: PublicStore | null; failed: boolean };

/** Query string crua que chega nas páginas públicas; valores repetidos viram array. */
export type StorefrontQuery = { [key: string]: string | string[] | undefined };

// Uma leitura por request: generateMetadata e a página dividem o mesmo resultado sem chamar o Convex duas vezes.
export const loadPublicStore = cache(async (slug: string, previewToken?: string): Promise<PublicStoreLoad> => {
  try {
    const preview = previewToken ? `&previa=${encodeURIComponent(previewToken)}` : "";
    return { store: await closeGet<PublicStore | null>(`/close/store?slug=${encodeURIComponent(slug)}${preview}`), failed: false };
  } catch {
    return { store: null, failed: true };
  }
});

/** Token de prévia do dono: só string única, truncada no mesmo limite validado no backend. */
export function previewParam(query: StorefrontQuery): string | undefined {
  return typeof query.previa === "string" ? query.previa.slice(0, 64) : undefined;
}

function firstString(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Parâmetros que valem a pena carregar entre as páginas públicas da loja (loja ↔ agente):
 * atribuição de campanha (os utm e o ref, lidos pelo checkout) e a prévia do dono. O resto —
 * tokens de sessão da conversa, códigos de pedido ou qualquer parâmetro desconhecido —
 * fica para trás: não são úteis na outra página e vazar identificador de sessão num link
 * copiável seria uma porta de retomada da conversa alheia.
 */
export function safeStoreQuery(query: StorefrontQuery): URLSearchParams {
  const params = new URLSearchParams();
  const utm: Array<["utm_source" | "utm_medium" | "utm_campaign", number]> = [
    ["utm_source", 160],
    ["utm_medium", 160],
    ["utm_campaign", 160],
  ];
  for (const [key, max] of utm) {
    const value = firstString(query[key])?.trim();
    if (value) params.set(key, value.slice(0, max));
  }
  const ref = firstString(query.ref)?.trim();
  if (ref) params.set("ref", ref.slice(0, 24));
  const previa = firstString(query.previa)?.trim();
  if (previa) params.set("previa", previa.slice(0, 64));
  return params;
}

/** Endereço da vitrine carregando só os parâmetros seguros da página atual (utm/ref/previa). */
export function lojaHrefWithQuery(slug: string, query: StorefrontQuery): string {
  const params = safeStoreQuery(query).toString();
  return `/loja/${encodeURIComponent(slug)}${params ? `?${params}` : ""}`;
}

function validAvailability(value: unknown): value is CatalogAvailability {
  return value === "disponivel" || value === "acabou" || value === "pausado";
}

function validCatalogItem(item: PublicCatalogItem): boolean {
  const optionalNumber = (value: unknown) => value === undefined || typeof value === "number";
  const optionalString = (value: unknown) => value === undefined || typeof value === "string";
  return Boolean(
    item &&
    typeof item.id === "string" &&
    typeof item.name === "string" &&
    (item.kind === "produto" || item.kind === "servico") &&
    item.currency === "BRL" &&
    validAvailability(item.availability) &&
    optionalNumber(item.priceCents) &&
    optionalNumber(item.stockQuantity) &&
    optionalNumber(item.depositCents) &&
    optionalNumber(item.durationMinutes) &&
    optionalString(item.description) &&
    optionalString(item.unit) &&
    optionalString(item.category) &&
    optionalString(item.imageUrl) &&
    optionalNumber(item.sortOrder) &&
    (item.featured === undefined || typeof item.featured === "boolean") &&
    (item.tags === undefined || (Array.isArray(item.tags) && item.tags.every((tag) => typeof tag === "string"))),
  );
}

function validHex(value: unknown): boolean {
  return typeof value === "string" && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value);
}

function validBrand(store: PublicStore): boolean {
  if (!store.brand) return true;
  const colors = store.brand.colors;
  return Boolean(
    colors &&
    validHex(colors.primary) &&
    (!colors.secondary || validHex(colors.secondary)) &&
    (!colors.accent || validHex(colors.accent)) &&
    (!colors.background || validHex(colors.background)) &&
    (!colors.text || validHex(colors.text)) &&
    (!store.brand.logoUrl || typeof store.brand.logoUrl === "string") &&
    (!store.brand.fonts || (typeof store.brand.fonts.heading === "string" && typeof store.brand.fonts.body === "string")),
  );
}

function validTheme(store: PublicStore): boolean {
  if (!store.theme) return true;
  return (
    ["balcao", "editorial", "vitrine"].includes(store.theme.template) && ["minimo", "suave", "expressivo"].includes(store.theme.motion)
  );
}

function validOperations(store: PublicStore): boolean {
  const operations = store.operations;
  if (!operations) return true;
  const stringArray = (value: unknown) => Array.isArray(value) && value.every((item) => typeof item === "string");
  const optionalString = (value: unknown) => value === undefined || typeof value === "string";
  return Boolean(
    stringArray(operations.hours) &&
    stringArray(operations.offers) &&
    stringArray(operations.menuHighlights) &&
    stringArray(operations.differentials) &&
    stringArray(operations.policies) &&
    optionalString(operations.about) &&
    optionalString(operations.address) &&
    optionalString(operations.phone) &&
    optionalString(operations.site) &&
    optionalString(operations.neighborhood) &&
    optionalString(operations.city) &&
    optionalString(operations.whatsapp),
  );
}

/**
 * Contrato mínimo da vitrine pública, idêntico para as duas rotas: se o backend responder
 * fora desse formato, a página mostra o aviso de indisponível em vez de renderizar meio quebrado.
 */
export function validPublicStore(store: PublicStore | null): store is PublicStore {
  return Boolean(
    store?.business?.name &&
    typeof store.business.niche === "string" &&
    typeof store.business.neighborhood === "string" &&
    typeof store.business.city === "string" &&
    store.business.slug &&
    Array.isArray(store.items) &&
    store.items.every(validCatalogItem) &&
    validBrand(store) &&
    validTheme(store) &&
    validOperations(store) &&
    (!store.mode || store.mode === "venda" || store.mode === "vitrine") &&
    (store.checkoutEnabled === undefined || typeof store.checkoutEnabled === "boolean") &&
    (store.preview === undefined || typeof store.preview === "boolean") &&
    (store.payment?.token === "SOL" || store.payment?.token === "USDC") &&
    (store.payment?.cluster === "mainnet" || store.payment?.cluster === "devnet"),
  );
}
