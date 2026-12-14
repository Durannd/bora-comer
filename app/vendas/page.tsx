"use client";

import { AppShell } from "@/components/app/app-shell";
import { OwnerCatalog } from "@/components/close/owner-catalog";
import { OwnerPayments } from "@/components/close/owner-payments";
import { OwnerSales } from "@/components/close/owner-sales";

export default function VendasPage() {
  return (
    <AppShell
      title="Vendas"
      subtitle="Ravi Close: catálogo confirmado pelo dono, link de checkout e pagamento em SOL/USDC direto para a carteira do negócio."
    >
      {(business) => (
        <div key={business._id} className="space-y-6">
          <OwnerPayments businessId={business._id} />
          <OwnerCatalog businessId={business._id} />
          <OwnerSales businessId={business._id} />
        </div>
      )}
    </AppShell>
  );
}
