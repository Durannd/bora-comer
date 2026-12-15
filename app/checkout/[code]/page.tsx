import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { closeGet } from "@/lib/close-server";
import type { OrderStatus, PublicOrder } from "@/lib/close-types";
import CheckoutClient from "./checkout-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Pagamento",
  robots: { index: false, follow: false },
};

function validStatus(status: unknown): status is OrderStatus {
  return status === "cotando" || status === "pendente" || status === "pago" || status === "expirado" || status === "cancelado" || status === "erro";
}

function validOrder(order: PublicOrder | null): order is PublicOrder {
  return Boolean(
    order?.code &&
      validStatus(order.status) &&
      typeof order.title === "string" &&
      typeof order.quantity === "number" &&
      typeof order.totalCents === "number" &&
      typeof order.chargeCents === "number" &&
      (order.chargeType === "total" || order.chargeType === "sinal") &&
      order.businessName &&
      order.recipientWallet &&
      (order.paymentToken === "SOL" || order.paymentToken === "USDC") &&
      (order.paymentCluster === "mainnet" || order.paymentCluster === "devnet") &&
      typeof order.expiresAt === "number" &&
      typeof order.createdAt === "number",
  );
}

function CheckoutUnavailable() {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="bg-card w-full max-w-md rounded-3xl border p-6 text-center shadow-sm">
        <p className="text-ember text-xs font-semibold tracking-widest uppercase">Pagamento indisponível</p>
        <h1 className="font-display mt-2 text-2xl leading-tight">Não foi possível abrir este pagamento agora</h1>
        <p className="text-muted-foreground mt-3 text-[15px] leading-relaxed">
          O link pode ter expirado, sido cancelado ou estar temporariamente fora do ar. Tente novamente em instantes ou peça um novo link de pagamento à loja.
        </p>
      </div>
    </main>
  );
}

export default async function CheckoutPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  let order: PublicOrder | null = null;
  let failed = false;
  try {
    order = await closeGet<PublicOrder | null>(`/close/order?code=${encodeURIComponent(code)}`);
  } catch {
    failed = true;
  }

  if (failed) return <CheckoutUnavailable />;
  if (!order) notFound();
  if (!validOrder(order)) return <CheckoutUnavailable />;
  return <CheckoutClient initialOrder={order} />;
}
