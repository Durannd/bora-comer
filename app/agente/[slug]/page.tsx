import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadPublicStore, lojaHrefWithQuery, previewParam, validPublicStore, type StorefrontQuery } from "@/lib/storefront-server";
import AgenteClient from "./agente-client";

export const dynamic = "force-dynamic";

// URL profunda do agente público da loja: o cliente cai direto na conversa, sem pré-selecionar
// item nem criar checkout. É a mesma loja da vitrine — mesma resolução de slug (case-insensitive
// no backend), mesmo token de prévia do dono e mesma regra de loja fechada (404 como na vitrine).

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<StorefrontQuery>;
}): Promise<Metadata> {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const { store } = await loadPublicStore(slug, previewParam(query));
  if (!validPublicStore(store)) return { title: "Assistente da loja", robots: { index: false, follow: false } };
  const sells = store.checkoutEnabled !== false;
  return {
    title: `${store.business.name} · Assistente da loja`,
    description: sells
      ? `Converse com o assistente da ${store.business.name}: tire dúvidas e monte seu pedido com confirmação antes de pagar.`
      : `Converse com o assistente da ${store.business.name} sobre cardápio, horário, endereço e contato.`,
    robots: { index: false, follow: false },
  };
}

function AgentUnavailable() {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="bg-card w-full max-w-md rounded-3xl border p-6 text-center shadow-sm">
        <p className="text-ember text-xs font-semibold tracking-widest uppercase">Assistente indisponível</p>
        <h1 className="font-display mt-2 text-2xl leading-tight">Não foi possível abrir esta conversa agora</h1>
        <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
          O link pode estar pausado ou a loja pode ter tirado a página do ar. Tente novamente em instantes ou peça um link atualizado à
          loja.
        </p>
      </div>
    </main>
  );
}

export default async function AgentePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<StorefrontQuery>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const previewToken = previewParam(query);
  const { store, failed } = await loadPublicStore(slug, previewToken);

  if (failed) return <AgentUnavailable />;
  if (!store) notFound();
  if (!validPublicStore(store)) return <AgentUnavailable />;
  // O link da vitrine carrega a atribuição e a prévia da URL atual — e nada mais
  // (token de sessão da conversa e parâmetros desconhecidos ficam de fora).
  return <AgenteClient store={store} lojaHref={lojaHrefWithQuery(store.business.slug, query)} />;
}
