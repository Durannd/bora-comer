import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { closeGet } from "@/lib/close-server";
import type { CatalogAvailability, PublicCatalogItem, PublicStore } from "@/lib/close-types";
import StorefrontClient from "./storefront-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vitrine",
  robots: { index: false, follow: false },
};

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
      optionalString(item.unit),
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

export default async function LojaPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  let store: PublicStore | null = null;
  let failed = false;
  try {
    store = await closeGet<PublicStore | null>(`/close/store?slug=${encodeURIComponent(slug)}`);
  } catch {
    failed = true;
  }

  if (failed) return <StoreUnavailable />;
  if (!store) notFound();
  if (!validStore(store)) return <StoreUnavailable />;
  return <StorefrontClient store={store} />;
}
