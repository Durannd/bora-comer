import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicStore, previewParam, validPublicStore, type StorefrontQuery } from "@/lib/storefront-server";
import StorefrontClient from "./storefront-client";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<StorefrontQuery> }): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const { store } = await loadPublicStore(slug, previewParam(query));
  if (!validPublicStore(store)) return { title: "Vitrine", robots: { index: false, follow: false } };
  const sells = store.checkoutEnabled !== false;
  return {
    title: `${store.business.name} · ${sells ? "Pedido online" : "Cardápio e informações"}`,
    description: sells
      ? `Escolha um item, pague pelo link e acompanhe o pedido da ${store.business.name}.`
      : `Veja cardápio, horário, endereço e contato da ${store.business.name}.`,
    robots: { index: false, follow: false },
  };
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
  searchParams: Promise<StorefrontQuery>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const previewToken = previewParam(query);
  const { store, failed } = await loadPublicStore(slug, previewToken);

  if (failed) return <StoreUnavailable />;
  if (!store) notFound();
  if (!validPublicStore(store)) return <StoreUnavailable />;
  return <StorefrontClient store={store} />;
}
