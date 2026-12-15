import type { Metadata } from "next";
import { cache } from "react";
import { notFound } from "next/navigation";
import { closeGet } from "@/lib/close-server";
import type { CatalogAvailability, PublicCatalogItem, PublicStore } from "@/lib/close-types";
import StorefrontClient from "./storefront-client";

export const dynamic = "force-dynamic";

type StoreLoad = { store: PublicStore | null; failed: boolean };

// Uma leitura por request: generateMetadata e a página dividem o mesmo resultado sem chamar o Convex duas vezes.
const loadStore = cache(async (slug: string, previewToken?: string): Promise<StoreLoad> => {
  try {
    const preview = previewToken ? `&previa=${encodeURIComponent(previewToken)}` : "";
    return { store: await closeGet<PublicStore | null>(`/close/store?slug=${encodeURIComponent(slug)}${preview}`), failed: false };
  } catch {
    return { store: null, failed: true };
  }
});

type LojaSearchParams = Promise<{ previa?: string | string[] }>;

function previewParam(query: { previa?: string | string[] }): string | undefined {
  return typeof query.previa === "string" ? query.previa.slice(0, 64) : undefined;
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: LojaSearchParams }): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const { store } = await loadStore(slug, previewParam(query));
  if (!validStore(store)) return { title: "Vitrine", robots: { index: false, follow: false } };
  const sells = store.checkoutEnabled !== false;
  return {
    title: `${store.business.name} · ${sells ? "Pedido online" : "Cardápio e informações"}`,
    description: sells
      ? `Escolha um item, pague pelo link e acompanhe o pedido da ${store.business.name}.`
      : `Veja cardápio, horário, endereço e contato da ${store.business.name}.`,
    robots: { index: false, follow: false },
  };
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
    ["balcao", "editorial", "vitrine"].includes(store.theme.template) &&
    ["minimo", "suave", "expressivo"].includes(store.theme.motion)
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

function validStore(store: PublicStore | null): store is PublicStore {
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

function StoreUnavailable() {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="bg-card w-full max-w-md rounded-3xl border p-6 text-center shadow-sm">
        <p className="text-ember text-xs font-semibold tracking-widest uppercase">Vitrine indisponível</p>
        <h1 className="font-display mt-2 text-2xl leading-tight">Não foi possível abrir esta vitrine agora</h1>
        <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
          O link pode estar pausado ou a loja pode ter tirado a vitrine do ar. Tente novamente em instantes ou peça um link atualizado à loja.
        </p>
      </div>
    </main>
  );
}

export default async function LojaPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: LojaSearchParams;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const previewToken = previewParam(query);
  const { store, failed } = await loadStore(slug, previewToken);

  if (failed) return <StoreUnavailable />;
  if (!store) notFound();
  if (!validStore(store)) return <StoreUnavailable />;
  return <StorefrontClient store={store} />;
}
